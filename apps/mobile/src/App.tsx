import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AccountScreen from './AccountScreen';
import { api, loadSession, saveSession, setExpiredHandler, WEB_URL, type Me, type Offer, type Session, type Shipment, type Trip } from './api';
import AuthScreen from './AuthScreen';
import DriverScreen from './DriverScreen';
import { registerPush } from './push';
import SenderScreen from './SenderScreen';
import { Button, Card, Chip, styles, T, useColors } from './ui';

interface Data {
  trips: Trip[];
  shipments: Shipment[];
  offers: Offer[];
  realShipments: boolean;
  me: Me;
}
type Tab = 'sender' | 'driver' | 'account';
const TAB_LABEL: Record<Tab, string> = { sender: 'Gönderici', driver: 'Sürücü', account: 'Hesabım' };

const verificationText = (me: Me) =>
  me.verification === 'pending'
    ? 'Hesabınız yönetici onayı bekliyor. Onaylanana kadar ilan ekleyemez, teklif gönderemez veya kabul edemezsiniz.'
    : me.verification === 'rejected'
      ? `Kimlik başvurunuz reddedildi: ${me.verificationNote}`
      : me.verification === 'approved'
        ? 'Sürücü belgenizin süresi dolmuş.'
        : 'İlan ekleyebilmek için kimlik doğrulaması gerekiyor.';

export default function App() {
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  );
}

function Root() {
  const colors = useColors();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('sender');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const pushToken = useRef<string | null>(null);

  const apply = useCallback((s: Session | null) => {
    setData(null);
    setError('');
    setSession(s);
    if (s) setTab(s.user.roles.includes('sender') ? 'sender' : 'driver');
  }, []);

  const signOut = useCallback(async () => {
    await saveSession(null);
    pushToken.current = null;
    apply(null);
  }, [apply]);

  useEffect(() => {
    setExpiredHandler(signOut);
    loadSession().then(apply);
  }, [apply, signOut]);

  const reload = useCallback(async () => {
    if (!session) return;
    const { token, user } = session;
    try {
      const [health, trips, shipments, offers, me] = await Promise.all([
        api<{ realShipments: boolean }>('/health'),
        user.roles.includes('driver') ? api<Trip[]>('/trips/mine', undefined, token) : [],
        user.roles.includes('sender') ? api<Shipment[]>('/shipments/mine', undefined, token) : [],
        api<Offer[]>('/offers', undefined, token),
        api<Me>('/me', undefined, token),
      ]);
      setData({ trips, shipments, offers, realShipments: health.realShipments, me });
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    reload();
    registerPush(session.token).then((t) => {
      pushToken.current = t;
    });
  }, [session, reload]);

  const logout = async () => {
    await api('/auth/logout', { pushToken: pushToken.current }, session!.token).catch(() => {});
    await signOut();
  };

  if (session === undefined) return null;
  const tabs: Tab[] = session ? [...(['sender', 'driver'] as const).filter((r) => session.user.roles.includes(r)), 'account'] : [];
  const shared = data && session ? { token: session.token, offers: data.offers, realShipments: data.realShipments, reload } : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.page}
          refreshControl={
            session ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  reload().finally(() => setRefreshing(false));
                }}
              />
            ) : undefined
          }
        >
          <View style={styles.brandRow} accessibilityRole="header">
            <View style={styles.brandMark} />
            <Text style={styles.brand}>Yolla</Text>
          </View>
          {!session ? (
            <AuthScreen
              onSignedIn={async (s) => {
                await saveSession(s);
                apply(s);
              }}
            />
          ) : (
            <>
              <View style={styles.row}>
                {tabs.map((t) => (
                  <Chip key={t} solid label={TAB_LABEL[t]} on={tab === t} onPress={() => setTab(t)} />
                ))}
              </View>
              {data && !data.realShipments && (
                <Card warn>
                  <T>Eşleşme denemesi: gerçek gönderi taşınmaz, iletişim bilgisi paylaşılmaz.</T>
                </Card>
              )}
              {data && (data.me.verification !== 'approved' || (data.me.licenseExpired && session.user.roles.includes('driver'))) && (
                <Card warn>
                  <T>{verificationText(data.me)}</T>
                  {data.me.verification !== 'pending' && (
                    <Button secondary label="Web sitesinde belge gönder" onPress={() => Linking.openURL(`${WEB_URL}/panel`)} />
                  )}
                </Card>
              )}
              {error ? (
                <>
                  <T error>{error}</T>
                  <Button secondary label="Yeniden dene" onPress={reload} />
                </>
              ) : null}
              {tab === 'account' ? (
                <AccountScreen session={session} onLogout={logout} onDeleted={signOut} />
              ) : !shared || !data ? (
                !error && <T muted>Yükleniyor…</T>
              ) : tab === 'sender' ? (
                <SenderScreen {...shared} shipments={data.shipments} />
              ) : (
                <DriverScreen {...shared} trips={data.trips} />
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
