import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Feather from '@expo/vector-icons/Feather';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../theme/ThemeProvider';
import AppDialog from '../../components/AppDialog';
import { downloadImageFileOnWeb } from '../../utils/webDownloads';

const QR_STORAGE_BUCKET = (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QR_BUCKET?.trim()) || 'payment-assets';
const QR_STORAGE_PATH = (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QR_PATH?.trim()) || 'qr/current.png';

export default function BookingSuccessScreen({ navigation, route }: any) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [savingQr, setSavingQr] = useState(false);
  const [loadingQr, setLoadingQr] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [shopWhatsapp, setShopWhatsapp] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ title: string; message: string } | null>(null);
  const heroScale = useRef(new Animated.Value(0.82)).current;
  const heroOpacity = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const contentTranslate = useRef(new Animated.Value(12)).current;

  const selectedServices = (route?.params?.selectedServices ?? []) as Array<{ name: string }>;
  const selectedDay = route?.params?.selectedDay as { label: string } | undefined;
  const selectedSlot = route?.params?.selectedSlot as { label: string } | undefined;
  const finalTotal = Number(route?.params?.finalTotal ?? 0);
  const barber = route?.params?.barber as { name: string } | undefined;
  const isRescheduled = route?.params?.mode === 'rescheduled';
  const appointmentId = typeof route?.params?.appointmentId === 'string' ? route.params.appointmentId : '';

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (!mounted || reduceMotion) {
        heroScale.setValue(1);
        heroOpacity.setValue(1);
        contentOpacity.setValue(1);
        contentTranslate.setValue(0);
        return;
      }
      const useNativeDriver = Platform.OS !== 'web';
      Animated.sequence([
        Animated.parallel([
          Animated.timing(heroOpacity, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver }),
          Animated.spring(heroScale, { toValue: 1, speed: 16, bounciness: 7, useNativeDriver }),
        ]),
        Animated.parallel([
          Animated.timing(contentOpacity, { toValue: 1, duration: 240, useNativeDriver }),
          Animated.timing(contentTranslate, { toValue: 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver }),
        ]),
      ]).start();
    });
    return () => { mounted = false; };
  }, [contentOpacity, contentTranslate, heroOpacity, heroScale]);

  useEffect(() => {
    let mounted = true;
    if (isRescheduled) {
      setLoadingQr(false);
      return () => { mounted = false; };
    }
    void supabase.storage.from(QR_STORAGE_BUCKET).createSignedUrl(QR_STORAGE_PATH, 10 * 60)
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error || !data?.signedUrl) setImageError(true);
        else setQrUrl(data.signedUrl);
      })
      .finally(() => { if (mounted) setLoadingQr(false); });
    return () => { mounted = false; };
  }, [isRescheduled]);

  useEffect(() => {
    let mounted = true;
    void supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'whatsapp_contact')
      .maybeSingle()
      .then(({ data }) => {
        if (mounted) setShopWhatsapp(typeof data?.value === 'string' ? data.value.trim() || null : null);
      });
    return () => { mounted = false; };
  }, []);

  const sendPaymentReceipt = useCallback(async () => {
    if (!shopWhatsapp) {
      setDialog({ title: 'Contacto no disponible', message: 'El administrador todavía no configuró el WhatsApp oficial de la barbería.' });
      return;
    }
    const digits = shopWhatsapp.replace(/\D/g, '');
    if (!digits) {
      setDialog({ title: 'Contacto no disponible', message: 'El WhatsApp oficial tiene un formato inválido.' });
      return;
    }
    const message = [
      'Hola, Barbería El Patrón. Quiero enviar el comprobante de pago de mi reserva.',
      appointmentId ? `Reserva: ${appointmentId.slice(0, 8).toUpperCase()}` : null,
      `Servicio: ${selectedServices.map((service) => service.name).join(' + ')}`,
      `Fecha: ${selectedDay?.label ?? '-'} · ${selectedSlot?.label ?? '-'}`,
      `Total: ${finalTotal} Bs`,
      'Adjuntaré la imagen del comprobante en este chat.',
    ].filter(Boolean).join('\n');
    const url = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
    try {
      await Linking.openURL(url);
    } catch {
      setDialog({ title: 'No se pudo abrir WhatsApp', message: 'Descarga el QR e inténtalo nuevamente desde un dispositivo con WhatsApp.' });
    }
  }, [appointmentId, finalTotal, selectedDay?.label, selectedServices, selectedSlot?.label, shopWhatsapp]);

  const downloadQr = useCallback(async () => {
    if (!qrUrl) {
      setDialog({ title: 'QR no disponible', message: 'No pudimos cargar el QR de pago. Intenta nuevamente más tarde.' });
      return;
    }
    if (Platform.OS === 'web') {
      setSavingQr(true);
      try {
        await downloadImageFileOnWeb(qrUrl, `qr-el-patron-${Date.now()}.png`);
        setDialog({ title: 'QR descargado', message: 'Se inició la descarga del QR de pago.' });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'No se pudo descargar el QR.';
        setDialog({ title: 'No se pudo descargar', message });
      } finally {
        setSavingQr(false);
      }
      return;
    }
    setSavingQr(true);
    try {
      const target = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}booking-qr-${Date.now()}.png`;
      const dl = await FileSystem.downloadAsync(qrUrl, target);
      const uri = dl.uri;
      if (!uri) {
        setDialog({ title: 'Error', message: 'No se pudo cargar la imagen del QR.' });
        return;
      }

      const perm = await MediaLibrary.requestPermissionsAsync(false, Platform.OS === 'android' ? ['photo'] : undefined);
      if (!perm.granted) {
        setDialog({ title: 'Permisos', message: 'Activa el permiso de fotos para guardar el QR.' });
        return;
      }

      await MediaLibrary.saveToLibraryAsync(uri);
      setDialog({ title: 'QR descargado', message: 'El codigo QR se guardo correctamente en tu galeria.' });
    } finally {
      setSavingQr(false);
    }
  }, [qrUrl]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Animated.View style={[styles.hero, { opacity: heroOpacity, transform: [{ scale: heroScale }] }]}>
          <Feather name="check-circle" size={68} color="#fff" />
          <Text style={styles.heroTitle}>{isRescheduled ? 'Reserva reprogramada' : 'Reserva creada'}</Text>
          <Text style={styles.heroSub}>
            {isRescheduled
              ? 'Guardamos el nuevo horario. El equipo revisará nuevamente la reserva.'
              : 'Tu reserva quedó registrada. Puedes consultar cualquier cambio desde el historial.'}
          </Text>
        </Animated.View>

        <Animated.View style={{ opacity: contentOpacity, transform: [{ translateY: contentTranslate }] }}>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Detalle</Text>
          <Text style={styles.infoText}>Barbero: {barber?.name ?? '-'}</Text>
          <Text style={styles.infoText}>Servicios: {selectedServices.map((service) => service.name).join(' + ')}</Text>
          <Text style={styles.infoText}>Fecha: {selectedDay?.label} · {selectedSlot?.label}</Text>
          <Text style={styles.totalText}>Total: {finalTotal} Bs</Text>
        </View>

        {!isRescheduled ? <View style={[styles.card, { alignItems: 'center' }]}>
          {loadingQr ? <ActivityIndicator color={colors.primary} /> : qrUrl && !imageError ? (
            <Image source={{ uri: qrUrl }} style={styles.qrImage} onError={() => setImageError(true)} />
          ) : (
            <View style={styles.qrError}>
              <Feather name="alert-circle" size={26} color={colors.subtext} />
              <Text style={styles.qrErrorText}>QR no disponible. Intenta nuevamente más tarde.</Text>
            </View>
          )}
        </View> : null}

        {!isRescheduled ? <TouchableOpacity style={[styles.primaryBtn, (!qrUrl || imageError) && styles.primaryBtnDisabled]} onPress={() => void downloadQr()} disabled={savingQr || !qrUrl || imageError}>
          {savingQr ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Descargar QR</Text>}
        </TouchableOpacity> : null}

        {!isRescheduled ? <TouchableOpacity style={styles.receiptBtn} onPress={() => void sendPaymentReceipt()}>
          <Feather name="send" size={18} color={colors.primary} />
          <View style={styles.receiptCopy}>
            <Text style={styles.receiptTitle}>Enviar comprobante de pago</Text>
            <Text style={styles.receiptSub}>Se abrirá el WhatsApp oficial de la barbería. Adjunta allí la foto del comprobante.</Text>
          </View>
        </TouchableOpacity> : null}

        <TouchableOpacity
          style={styles.linkBtn}
          onPress={() => navigation.getParent?.()?.navigate('History')}
        >
          <Text style={styles.linkText}>Ver estado en Historial</Text>
        </TouchableOpacity>
        </Animated.View>
      </ScrollView>

      <AppDialog visible={!!dialog} title={dialog?.title ?? ''} message={dialog?.message ?? ''} onClose={() => setDialog(null)} />
    </SafeAreaView>
  );
}

function createStyles(colors: {
  primary: string;
  background: string;
  card: string;
  text: string;
  subtext: string;
  border: string;
}) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background, padding: 16 },
    hero: {
      backgroundColor: '#2f2b63',
      borderRadius: 18,
      alignItems: 'center',
      paddingVertical: 22,
      paddingHorizontal: 16,
      marginBottom: 12,
    },
    heroTitle: { color: '#fff', fontSize: 24, fontWeight: '800', marginTop: 8 },
    heroSub: { color: '#E9E8FF', textAlign: 'center', marginTop: 4 },
    card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, marginBottom: 10 },
    sectionTitle: { color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: 8 },
    infoText: { color: colors.subtext, fontSize: 15, marginBottom: 4 },
    totalText: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 6 },
    qrImage: { width: 190, height: 190 },
    primaryBtn: { height: 52, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    primaryBtnDisabled: { opacity: 0.55 },
    primaryText: { color: '#fff', fontWeight: '800', fontSize: 16 },
    receiptBtn: { minHeight: 64, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, marginTop: 10 },
    receiptCopy: { flex: 1 },
    receiptTitle: { color: colors.primary, fontWeight: '800', fontSize: 15 },
    receiptSub: { color: colors.subtext, fontSize: 12, lineHeight: 17, marginTop: 2 },
    linkBtn: { marginTop: 10, alignItems: 'center' },
    linkText: { color: colors.subtext, textDecorationLine: 'underline' },
    qrError: { minHeight: 190, alignItems: 'center', justifyContent: 'center', gap: 8 },
    qrErrorText: { color: colors.subtext, textAlign: 'center' },
  });
}
