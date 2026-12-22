-- Private client-to-staff messages for confirmed appointments.
-- The barber's personal contact details are never exposed.

begin;

create or replace function public.send_appointment_message(
  p_appointment_id uuid,
  p_message text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message text := trim(coalesce(p_message, ''));
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if char_length(v_message) < 2 or char_length(v_message) > 240 then
    raise exception 'El mensaje debe tener entre 2 y 240 caracteres';
  end if;

  update public.appointments
  set notes = concat_ws(E'\n', nullif(notes, ''), '[Mensaje del cliente] ' || v_message),
      updated_at = now()
  where id = p_appointment_id
    and client_id = auth.uid()
    and status = 'confirmed';

  if not found then
    raise exception 'Solo puedes escribir en una reserva confirmada';
  end if;
end;
$$;

revoke all on function public.send_appointment_message(uuid, text) from public;
grant execute on function public.send_appointment_message(uuid, text) to authenticated;

commit;
