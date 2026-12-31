import { Platform } from 'react-native';
import { APP_VERSION } from '@/lib/app-config/installed-version';
import * as Device from 'expo-device';
import type * as NotificationsModule from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { registerDevice, removeDevice } from '@/lib/api/endpoints/notifications';

// SecureStore keys allow only letters, digits, '.', '-', '_'.
const DEVICE_KEY = 'push.device'; // JSON { id, token, userId }
// Channel ids must match the backend (channelFor in pushFanout.ts); a push whose channel does not
// exist on the phone falls back to the default one.
const CHANNELS = [
  { id: 'general', name: 'General' },
  { id: 'sales', name: 'Leads & proposals' },
  { id: 'projects', name: 'Projects & files' },
] as const;

type Registered = { id: string; token: string; userId: string };

let notificationsMod: typeof NotificationsModule | null | undefined;
function getNotifications(): typeof NotificationsModule | null {
  if (notificationsMod !== undefined) return notificationsMod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    notificationsMod = require('expo-notifications') as typeof NotificationsModule;
  } catch {
    notificationsMod = null;
  }
  return notificationsMod;
}

/** Show foreground pushes as a banner; the unread badge is refreshed by the hook. */
export function configurePushHandling() {
  const Notifications = getNotifications();
  if (!Notifications) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** Android 13+ shows the permission prompt only once a channel exists, so this runs first. */
export async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  const Notifications = getNotifications();
  if (!Notifications) return;
  await Promise.all(
    CHANNELS.map((c) =>
      Notifications.setNotificationChannelAsync(c.id, {
        name: c.name,
        importance: Notifications.AndroidImportance.HIGH,
      }),
    ),
  );
}

const read = async (): Promise<Registered | null> => {
  try {
    const raw = await SecureStore.getItemAsync(DEVICE_KEY);
    return raw ? (JSON.parse(raw) as Registered) : null;
  } catch {
    return null;
  }
};

/**
 * Asks for permission (once only; a refusal is respected and the in-app inbox still works), then
 * registers. Call it after a first meaningful event, never at launch.
 */
export async function askForPermission(userId: string): Promise<void> {
  if (!Device.isDevice) return;
  const Notifications = getNotifications();
  if (!Notifications) return;
  await ensureChannel();
  // iOS shows this system prompt only once; ask for everything the pushes use.
  const res = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  if (res.granted) await registerForPush(userId);
}

/** Registers this phone if permission is already granted. Never throws; never prompts. */
export async function registerForPush(userId: string, pushToken?: string): Promise<void> {
  try {
    if (!Device.isDevice) return; // simulators and emulators cannot receive remote push
    const Notifications = getNotifications();
    if (!Notifications) return;
    await ensureChannel();
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    // Native token: on Android an FCM token (google-services.json); on iOS the APNs device token,
    // which the API sends to Apple directly.
    const ios = Platform.OS === 'ios';
    // iOS can fail to hand out the APNs token right after install or on a weak connection, and the
    // first API call can fail the same way; try a few times before giving up until the next launch.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const token = pushToken ?? String((await Notifications.getDevicePushTokenAsync()).data);
        const device = await registerDevice({
          platform: ios ? 'ios' : 'android',
          provider: ios ? 'apns' : 'fcm',
          pushToken: token,
          appVersion: APP_VERSION,
          deviceName: Device.deviceName ?? undefined,
        });
        const saved: Registered = { id: device.id, token, userId };
        await SecureStore.setItemAsync(DEVICE_KEY, JSON.stringify(saved));
        return;
      } catch (err) {
        if (__DEV__) console.warn('[push] register attempt failed', attempt + 1, String(err));
        if (attempt < 2) await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  } catch {
    // Push is best effort; the inbox is the source of truth.
  }
}

let unregistering = false;
/** Forgets this phone on the server so the next person on it gets nothing. Best effort, short. */
export async function unregisterPush(): Promise<void> {
  if (unregistering) return;
  unregistering = true;
  try {
    const d = await read();
    if (!d) return;
    await Promise.race([
      removeDevice(d.id).catch(() => undefined),
      new Promise((r) => setTimeout(r, 3000)),
    ]);
    await SecureStore.deleteItemAsync(DEVICE_KEY).catch(() => undefined);
  } finally {
    unregistering = false;
  }
}

export const setBadge = (n: number) => {
  const Notifications = getNotifications();
  if (!Notifications) return Promise.resolve(undefined);
  return Notifications.setBadgeCountAsync(n).catch(() => undefined);
};
