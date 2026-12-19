-- AppPatron privacy and staff lifecycle hardening.
-- Keeps historical appointments while removing personal contact channels from staff workflows.

begin;

alter table public.barbers
  add column if not exists archived_at timestamptz;

create index if not exists idx_barbers_active_unarchived
  on public.barbers(active, archived_at);

-- A barber profile never needs a personal phone number. Existing values are removed.
update public.profiles p
set phone = null
where exists (
  select 1 from public.barbers b
  where b.user_id = p.id and b.archived_at is null
);

-- Profiles are private rows. Staff receive only the safe fields exposed by RPCs.
drop policy if exists "profiles_select_booking_context" on public.profiles;
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select to authenticated
  using (id = auth.uid());

create or replace function public.deactivate_barber(p_barber_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
begin
  if not public.is_admin() then raise exception 'Solo administradores'; end if;

  update public.barbers
  set active = false, archived_at = now()
  where id = p_barber_id and archived_at is null
  returning user_id into v_user_id;

  if v_user_id is null then raise exception 'Barbero no encontrado o ya eliminado'; end if;
  update public.profiles set role = 'client', phone = null where id = v_user_id;
end;
$$;

revoke all on function public.deactivate_barber(uuid) from public;
grant execute on function public.deactivate_barber(uuid) to authenticated;

create or replace function public.get_public_barber_directory()
returns table (
  id uuid, name text, photo_url text, specialties text[], active boolean,
  rating numeric, rating_count bigint, base_schedule jsonb
)
language sql
security definer
set search_path = public
stable
as $$
  select b.id,
    coalesce(nullif(trim(p.name), ''), 'Barbero'),
    coalesce(nullif(trim(p.photo_url), ''), nullif(trim(b.photo_url), '')),
    coalesce(b.specialties, array[]::text[]), coalesce(b.active, true),
    coalesce(round(avg(r.rating)::numeric, 1), 0), count(r.id),
    coalesce(b.base_schedule, '{}'::jsonb)
  from public.barbers b
  left join public.profiles p on p.id = b.user_id
  left join public.barber_reviews r on r.barber_id = b.id
  where b.active = true and b.archived_at is null
  group by b.id, p.name, p.photo_url, b.photo_url, b.specialties, b.active, b.base_schedule
  order by coalesce(nullif(trim(p.name), ''), 'Barbero');
$$;

revoke all on function public.get_public_barber_directory() from public;
grant execute on function public.get_public_barber_directory() to authenticated;

create or replace function public.get_admin_barber_management()
returns table (
  id uuid, user_id uuid, profile_name text, profile_photo_url text,
  specialties text[], active boolean, base_schedule jsonb
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not public.is_admin() then raise exception 'Solo administradores'; end if;
  return query
  select b.id, b.user_id, p.name, coalesce(p.photo_url, b.photo_url),
         coalesce(b.specialties, array[]::text[]), coalesce(b.active, true),
         coalesce(b.base_schedule, '{}'::jsonb)
  from public.barbers b
  left join public.profiles p on p.id = b.user_id
  where b.archived_at is null
  order by p.name nulls last, b.id;
end;
$$;

revoke all on function public.get_admin_barber_management() from public;
grant execute on function public.get_admin_barber_management() to authenticated;

create or replace function public.get_admin_barber_directory()
returns table (
  id uuid, user_id uuid, name text, active boolean,
  specialties text[], created_at timestamptz
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not public.is_admin() then raise exception 'Solo administradores'; end if;
  return query
  select b.id, b.user_id,
    coalesce(nullif(trim(p.name), ''), nullif(trim(u.raw_user_meta_data->>'name'), ''), 'Barbero'),
    coalesce(b.active, true), coalesce(b.specialties, array[]::text[]), b.created_at
  from public.barbers b
  left join public.profiles p on p.id = b.user_id
  left join auth.users u on u.id = b.user_id
  where b.archived_at is null
  order by b.created_at desc nulls last, b.id desc;
end;
$$;

revoke all on function public.get_admin_barber_directory() from public;
grant execute on function public.get_admin_barber_directory() to authenticated;
grant execute on function public.get_admin_barber_directory() to service_role;

-- Staff can see booking identity and history, but never a client's phone or email.
create or replace function public.get_staff_booking_details_v2(
  p_date text default null,
  p_status text default null,
  p_barber_id uuid default null
)
returns table (
  id uuid, client_id uuid, barber_id uuid, "date" date, "time" time without time zone,
  status text, notes text, total_price_snapshot numeric, client_name text,
  client_visit_count integer, barber_name text
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := public.is_admin();
  v_barber_id uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión'; end if;
  select b.id into v_barber_id
  from public.barbers b
  where b.user_id = v_uid and b.active = true and b.archived_at is null
  limit 1;
  if not v_is_admin and v_barber_id is null then raise exception 'Sin permisos'; end if;

  return query
  select a.id, a.client_id, a.barber_id, a.date, a.time, a.status, a.notes,
    a.total_price_snapshot,
    coalesce(nullif(trim(cp.name), ''), 'Cliente'),
    coalesce(cp.visit_count, 0),
    coalesce(nullif(trim(bp.name), ''), 'Barbero')
  from public.appointments a
  left join public.profiles cp on cp.id = a.client_id
  left join public.barbers b on b.id = a.barber_id
  left join public.profiles bp on bp.id = b.user_id
  where (v_is_admin or a.barber_id = v_barber_id)
    and (p_date is null or a.date = p_date::date)
    and (p_status is null or a.status = p_status)
    and (p_barber_id is null or a.barber_id = p_barber_id)
  order by a.date asc, a.time asc
  limit 200;
end;
$$;

revoke all on function public.get_staff_booking_details_v2(text, text, uuid) from public;
grant execute on function public.get_staff_booking_details_v2(text, text, uuid) to authenticated;

-- Retire the legacy RPC because it returned client_phone.
revoke all on function public.get_staff_booking_details(text, text, uuid) from public;
revoke execute on function public.get_staff_booking_details(text, text, uuid) from authenticated;

-- The payment QR is not a public asset. Only clients may view it; admins retain
-- read access to manage the asset, while barbers have no access.
update storage.buckets set public = false where id = 'payment-assets';

drop policy if exists "app_assets_public_read" on storage.objects;
create policy "app_assets_public_read"
  on storage.objects for select to public
  using (bucket_id in ('home-carousel', 'barber-photos'));

drop policy if exists "payment_qr_client_admin_read" on storage.objects;
create policy "payment_qr_client_admin_read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'payment-assets'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('client', 'admin')
    )
  );

commit;
