const fs = require('fs');
const path = require('path');

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const migration = read('supabase/professional_core_v1.sql');
const bookingChanges = read('supabase/professional_booking_changes_v2.sql');
const privacyChanges = read('supabase/professional_privacy_v3.sql');
const calendar = read('src/screens/barbers/BarberCalendarScreen.tsx');
const summary = read('src/screens/barbers/BookingSummaryScreen.tsx');
const auth = read('src/context/AuthContext.tsx');
const edgePush = read('supabase/functions/send-booking-push/index.ts');
const worker = read('public/service-worker.js');
const staffBookings = read('src/screens/staff/StaffBookingsScreen.tsx');
const profileScreen = read('src/screens/profile/ProfileScreen.tsx');
const qrPayment = read('src/screens/profile/QrPaymentScreen.tsx');
const bookingSuccess = read('src/screens/barbers/BookingSuccessScreen.tsx');
const staffMedia = read('src/screens/staff/StaffMediaScreen.tsx');
const pushRegistration = read('src/notifications/registration.ts');

[
  'get_barber_availability',
  'get_public_barber_directory',
  'create_appointment',
  'update_appointment_status',
  'guard_profile_privileged_columns',
  'web_push_subscriptions',
].forEach((name) => assert(migration.includes(name), `Falta ${name} en la migración profesional.`));

assert(calendar.includes('getBarberAvailability'), 'El calendario debe usar disponibilidad segura.');
assert(!calendar.includes(".from('appointments')"), 'El cliente no debe leer appointments para calcular disponibilidad.');
assert(summary.includes('createAppointment({'), 'La reserva debe crearse mediante RPC atómica.');
assert(!summary.includes(".from('appointments').insert"), 'El cliente no debe insertar appointments directamente.');
assert(!auth.includes('syncPushTokenToProfile'), 'El inicio no debe solicitar permisos push automáticamente.');
assert(edgePush.includes('appointmentId'), 'Push debe validarse contra una reserva real.');
assert(edgePush.includes('web_push_subscriptions'), 'La función push debe incluir Web Push.');
[
  'cancel_my_appointment',
  'reschedule_my_appointment',
  'get_client_history_v2',
  'appointment_change_min_hours',
].forEach((name) => assert(bookingChanges.includes(name), `Falta ${name} en la migración v2.`));

[
  'get_staff_booking_details_v2',
  'archived_at',
  'payment_qr_client_admin_read',
  'profiles_select_own',
].forEach((name) => assert(privacyChanges.includes(name), `Falta ${name} en la migración de privacidad.`));
assert(!staffBookings.includes('client_phone'), 'El panel del barbero no debe recibir teléfonos de clientes.');
assert(!staffBookings.includes('wa.me'), 'El panel del barbero no debe abrir WhatsApp de clientes.');
assert(!profileScreen.includes('BARBER_WHATSAPP_URL'), 'El perfil no debe ofrecer contacto por WhatsApp.');
assert(qrPayment.includes('createSignedUrl'), 'El QR de pago debe servirse mediante URL firmada.');
assert(!qrPayment.includes('getPublicUrl'), 'El QR de pago no debe usar una URL pública.');
assert(bookingSuccess.includes('createSignedUrl'), 'La reserva completada debe cargar el QR mediante URL firmada.');
assert(!bookingSuccess.includes('getPublicUrl'), 'La reserva completada no debe usar un QR público.');
assert(!bookingSuccess.includes('WhatsApp'), 'La reserva debe permanecer dentro de la app.');
assert(bookingSuccess.includes('AccessibilityInfo.isReduceMotionEnabled'), 'La animación final debe respetar movimiento reducido.');
assert(bookingSuccess.includes('Animated.spring'), 'La confirmación debe incluir una animación ligera.');
assert(summary.indexOf("kind: 'reservation_created'") < summary.lastIndexOf("navigation.replace('BookingSuccess'"), 'El push al personal debe iniciarse antes de cambiar de pantalla.');
assert(staffMedia.includes('void loadMedia();'), 'La recarga de imágenes debe ejecutarse en segundo plano.');
assert(!pushRegistration.includes('Falta configurar EXPO_PUBLIC_VAPID_PUBLIC_KEY'), 'No se debe mostrar configuración técnica VAPID al usuario.');

assert(worker.includes("el-patron-pwa-v15"), 'Service worker sin versión profesional esperada.');
assert(worker.includes("fetch(event.request, { cache: 'no-store' })"), 'La navegación PWA debe priorizar la versión publicada más reciente.');
assert(!worker.includes('self.skipWaiting()'), 'El Service Worker no debe borrar la caché activa mientras una versión anterior sigue abierta.');

console.log('Núcleo profesional: OK');
