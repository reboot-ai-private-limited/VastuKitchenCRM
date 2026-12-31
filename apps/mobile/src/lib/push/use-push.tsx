import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import type * as NotificationsModule from 'expo-notifications';
import type { NotificationRefDto } from '@vastu/contracts';
import { routeFor } from '@/features/alerts/route-for';
import { useUnreadCount } from '@/features/alerts/use-notifications';
import { markRead } from '@/lib/api/endpoints/notifications';
import { session, useSession } from '@/lib/auth/session';
import {
  askForPermission,
  configurePushHandling,
  ensureChannel,
  registerForPush,
  setBadge,
  unregisterPush,
} from './push';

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

const useNoopNotificationResponse = (): NotificationsModule.NotificationResponse | null => null;

const inExpoGo = isRunningInExpoGo() || Constants.executionEnvironment === 'storeClient';
/** Remote push does not exist in Expo Go (removed in SDK 53) or builds missing ExpoApplication. */
// No push in the browser (used only for testing there).
export const pushSupported = Platform.OS !== 'web' && !inExpoGo && getNotifications() !== null;

if (pushSupported) configurePushHandling();

// Logout lives in two screens outside this feature; wrap session.clear once so the phone is
// unregistered (while the access token still works) before the session is wiped.
let wrapped = false;
function wrapLogout() {
  if (wrapped) return;
  wrapped = true;
  const original = session.clear.bind(session);
  session.clear = async (expected?: number, expired = false) => {
    const current = expected ?? session.generation();
    // Skip when the access token is stale (forced logout): unregistering would wait on a refresh
    // that is itself waiting on this clear.
    if (!expired && current === session.generation() && !session.needsRefresh()) await unregisterPush();
    await original(current, expired);
  };
}

/** Renders nothing; mount once in the signed-in layout. Skipped in Expo Go. */
export function PushBoot() {
  if (!pushSupported) return null;
  return <PushRunner />;
}

function PushRunner() {
  usePush();
  return null;
}

type PushData = {
  notificationId?: string;
  refKind?: NotificationRefDto['kind'];
  refId?: string;
  postId?: string;
  projectId?: string;
};

/**
 * Our keys sit at the top level of the push payload. Android hands them over as `content.data`, but
 * on iOS a remote push's `content.data` is only the payload's `body` object, so it comes back empty
 * (null) and reading it crashed the app on tap. iOS keeps the full payload in `trigger.payload`.
 */
function pushData(n: NotificationsModule.Notification): PushData {
  const fromContent = n.request.content.data as PushData | null | undefined;
  if (fromContent && typeof fromContent === 'object' && (fromContent.notificationId || fromContent.refId)) {
    return fromContent;
  }
  const trigger = n.request.trigger as { type?: string; payload?: unknown } | null;
  if (trigger?.payload && typeof trigger.payload === 'object') return trigger.payload as PushData;
  return fromContent && typeof fromContent === 'object' ? fromContent : {};
}

/** Hook form; only call where push is supported. */
export function usePush() {
  const Notifications = getNotifications();
  const { user } = useSession();
  const qc = useQueryClient();
  const unread = useUnreadCount().data;
  const handled = useRef<string | null>(null);
  const userId = user?.id;

  useEffect(wrapLogout, []);

  // Channel first (the Android 13 prompt needs one); register silently if already allowed.
  // Re-register when the user changes or the token rotates.
  useEffect(() => {
    if (!Notifications || !userId) return;
    void ensureChannel();
    void registerForPush(userId);
    const sub = Notifications.addPushTokenListener((token) => void registerForPush(userId, String(token.data)));
    // The server deletes a phone whose token Apple/Google rejected, and this phone would never
    // know. Registering again when the app comes back to the foreground brings it back (the call
    // just refreshes the existing record).
    let last = Date.now();
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active' && Date.now() - last > 10 * 60_000) {
        last = Date.now();
        void registerForPush(userId);
      }
    });
    return () => {
      sub.remove();
      app.remove();
    };
  }, [Notifications, userId]);

  // Ask for notification permission right after sign-in (the OS only shows it while undetermined).
  useEffect(() => {
    if (!Notifications || !userId) return;
    void (async () => {
      const perm = await Notifications.getPermissionsAsync().catch(() => null);
      if (!perm || session.getState().user?.id !== userId) return;
      // Android 13+ can report 'denied' before the first ask, so test canAskAgain, not 'undetermined'.
      if (!perm.granted && perm.canAskAgain) await askForPermission(userId).catch(() => undefined);
    })();
  }, [Notifications, userId]);

  // The app icon badge follows the unread count.
  useEffect(() => {
    if (typeof unread === 'number') void setBadge(unread);
  }, [unread]);

  // A push arriving while the app is open refreshes the inbox and the count.
  useEffect(() => {
    if (!Notifications) return;
    const sub = Notifications.addNotificationReceivedListener((notification) => {
      if (pushData(notification).refKind === 'LEAD') {
        void qc.invalidateQueries({ queryKey: ['leads'] });
      }
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    });
    return () => sub.remove();
  }, [Notifications, qc]);

  // A tap, from cold start, background or foreground. This layout only mounts when signed in, so
  // a tap while signed out is replayed (the last response is kept) once the person logs in.
  const useLastResponse =
    Notifications?.useLastNotificationResponse ?? useNoopNotificationResponse;
  const response = useLastResponse();
  useEffect(() => {
    if (!Notifications || !response || !user) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    // The backend sends flat string keys (FCM data is string-only). Read defensively: a bad payload
    // must never take the app down.
    const data = pushData(response.notification);
    if (data.refKind === 'LEAD') void qc.invalidateQueries({ queryKey: ['leads'] });
    const ref: NotificationRefDto | null =
      data.refKind && data.refId
        ? {
            kind: data.refKind,
            id: data.refId,
            ...(data.postId ? { postId: data.postId } : {}),
            ...(data.projectId ? { projectId: data.projectId } : {}),
          }
        : null;
    if (data.notificationId) {
      void markRead(data.notificationId)
        .then(() => qc.invalidateQueries({ queryKey: ['notifications'] }))
        .catch(() => undefined);
    }
    // A role that cannot open the target, or a summary push, lands in the inbox.
    const href = routeFor(ref, user.role) ?? '/notifications';
    // From a cold start the navigator is still mounting; navigating at once can throw outside any
    // try/catch (a release-build crash), so give it a moment first.
    setTimeout(() => {
      try {
        router.push(href);
      } catch {
        // navigator not ready; the inbox still has it
      }
    }, 400);
  }, [Notifications, response, user, qc]);
}
