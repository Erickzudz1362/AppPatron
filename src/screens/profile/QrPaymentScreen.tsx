import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  Platform,
  Alert,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Feather from '@expo/vector-icons/Feather';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { useAppTheme } from '../../theme/ThemeProvider';
import { supabase } from '../../config/supabase';
import { downloadImageFileOnWeb } from '../../utils/webDownloads';
import { useAuth } from '../../context/AuthContext';

const QR_STORAGE_BUCKET =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QR_BUCKET?.trim()) || 'payment-assets';
const QR_STORAGE_PATH =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QR_PATH?.trim()) || 'qr/current.png';

export default function QrPaymentScreen({ navigation }: { navigation: { goBack: () => void } }) {
  const { colors } = useAppTheme();
  const { role } = useAuth();
  const [saving, setSaving] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [loadingQr, setLoadingQr] = useState(true);
  const [qrUrl, setQrUrl] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    if (role !== 'client') {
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
  }, [role]);

  const downloadQr = useCallback(async () => {
    if (!qrUrl) {
      Alert.alert('QR no disponible', 'No pudimos cargar el QR de pago. Intenta nuevamente más tarde.');
      return;
    }
    if (Platform.OS === 'web') {
      setSaving(true);
      try {
        await downloadImageFileOnWeb(qrUrl, `qr-el-patron-${Date.now()}.png`);
        Alert.alert('QR descargado', 'Se inició la descarga del QR de pago.');
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'No se pudo descargar el QR.';
        Alert.alert('Error', msg);
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      let uri: string | null = null;
      const target = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}qr-payment-${Date.now()}.png`;
      const dl = await FileSystem.downloadAsync(qrUrl, target);
      uri = dl.uri;

      if (!uri) {
        Alert.alert('Error', 'No se pudo cargar la imagen.');
        return;
      }

      const perm = await MediaLibrary.requestPermissionsAsync(
        false,
        Platform.OS === 'android' ? ['photo'] : undefined
      );

      if (!perm.granted) {
        Alert.alert(
          'Permisos',
          'Para guardar el QR en la galería necesitamos permiso de fotos. Actívalo en Ajustes de la app.',
          [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Abrir ajustes', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }

      await MediaLibrary.saveToLibraryAsync(uri);
      Alert.alert('Listo', 'El código QR se guardó en tu galería.');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'No se pudo guardar en la galería.';
      Alert.alert('Error', msg);
    } finally {
      setSaving(false);
    }
  }, [qrUrl]);

  if (role !== 'client') {
    return (
      <SafeAreaView style={[styles.safe, styles.restricted, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
        <Feather name="lock" size={28} color={colors.primary} />
        <Text style={[styles.topTitle, { color: colors.text }]}>Pago disponible solo para clientes</Text>
        <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.downloadBtn, { backgroundColor: colors.primary }]}>
          <Text style={[styles.downloadLabel, { color: colors.onPrimary }]}>Volver</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={12}>
          <Feather name="arrow-left" size={22} color={colors.primary} />
        </TouchableOpacity>
        <Text style={[styles.topTitle, { color: colors.text }]}>Pago con QR</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={[styles.qrCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {loadingQr ? <ActivityIndicator color={colors.primary} /> : qrUrl && !imageError ? (
            <Image source={{ uri: qrUrl }} style={styles.qrImage} resizeMode="contain" onError={() => setImageError(true)} />
          ) : (
            <View style={styles.qrError}>
              <Feather name="alert-circle" size={28} color={colors.subtext} />
              <Text style={[styles.qrErrorText, { color: colors.subtext }]}>QR no disponible. Intenta nuevamente más tarde.</Text>
            </View>
          )}
        </View>

        <TouchableOpacity
          style={[
            styles.downloadBtn,
            { backgroundColor: colors.primary },
            saving && styles.downloadBtnDisabled,
          ]}
          onPress={downloadQr}
          disabled={saving || !qrUrl || imageError}
          activeOpacity={0.88}
        >
          {saving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <>
              <Feather name="download" size={20} color={colors.onPrimary} />
              <Text style={[styles.downloadLabel, { color: colors.onPrimary }]}>Descargar QR</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  restricted: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  backBtn: { padding: 8 },
  topTitle: { fontSize: 17, fontWeight: '700' },
  scroll: {
    paddingHorizontal: 20,
    paddingBottom: 32,
    paddingTop: 8,
    alignItems: 'center',
  },
  qrCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 320,
    ...Platform.select({
      ios: { shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
      android: { elevation: 2 },
    }),
  },
  qrImage: { width: 240, height: 240 },
  qrError: { width: 240, height: 240, alignItems: 'center', justifyContent: 'center', gap: 12 },
  qrErrorText: { textAlign: 'center', lineHeight: 20 },
  downloadBtn: {
    marginTop: 24,
    width: '100%',
    maxWidth: 320,
    minHeight: 52,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  downloadBtnDisabled: { opacity: 0.85 },
  downloadLabel: { fontSize: 15, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
});
