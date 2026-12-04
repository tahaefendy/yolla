import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * Bildirim anahtarını API'ye kaydeder. Gerçek cihaz ve EAS proje kimliği gerekir;
 * yoksa veya izin verilmezse sessizce atlanır (e-posta bildirimi yine gider).
 */
export async function registerPush(sessionToken: string): Promise<string | null> {
  const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
  if (!Device.isDevice || !projectId) return null;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Teklifler',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted) ({ granted } = await Notifications.requestPermissionsAsync());
    if (!granted) return null;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api('/push-tokens', { token: data }, sessionToken);
    return data;
  } catch (e) {
    console.warn('Bildirim kaydı yapılamadı', e);
    return null;
  }
}
