import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

test('registers a received push token without requesting another token', async () => {
  const registrations: Array<{ pushToken: string }> = [];
  let tokenRequests = 0;
  const modules: Record<string, unknown> = {
    'react-native': { Platform: { OS: 'android' } },
    'expo-constants': { __esModule: true, default: { expoConfig: { version: '1' } } },
    'expo-device': { isDevice: true },
    'expo-notifications': {
      AndroidImportance: { HIGH: 4 },
      setNotificationChannelAsync: async () => undefined,
      getPermissionsAsync: async () => ({ granted: true }),
      getDevicePushTokenAsync: async () => {
        tokenRequests++;
        return { data: 'native-token' };
      },
    },
    'expo-secure-store': { setItemAsync: async () => undefined },
    '@/lib/api/endpoints/notifications': {
      registerDevice: async (body: { pushToken: string }) => {
        registrations.push(body);
        return { id: 'device' };
      },
    },
  };
  const source = readFileSync(join(__dirname, 'push.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const exports: { registerForPush?: (userId: string, token?: string) => Promise<void> } = {};
  runInNewContext(compiled, {
    exports,
    require: (name: string) => modules[name],
    __DEV__: false,
    setTimeout,
  });

  await exports.registerForPush!('user', 'rotated-token');
  assert.equal(tokenRequests, 0);
  assert.equal(registrations[0]?.pushToken, 'rotated-token');

  await exports.registerForPush!('user');
  assert.equal(tokenRequests, 1);
  assert.equal(registrations[1]?.pushToken, 'native-token');
});

test('passes the rotated token from the listener to registration', () => {
  const registrations: unknown[][] = [];
  let listener: ((token: { data: string }) => void) | undefined;
  const modules: Record<string, unknown> = {
    react: { useEffect: (effect: () => unknown) => effect(), useRef: () => ({ current: null }) },
    'react/jsx-runtime': {},
    'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    '@tanstack/react-query': { useQueryClient: () => ({}) },
    'expo-router': { router: {} },
    expo: { isRunningInExpoGo: () => true },
    'expo-constants': { __esModule: true, default: {} },
    'expo-notifications': {
      addPushTokenListener: (fn: typeof listener) => { listener = fn; return { remove() {} }; },
      addNotificationReceivedListener: () => ({ remove() {} }),
      getPermissionsAsync: async () => ({ granted: true }),
      useLastNotificationResponse: () => null,
    },
    '@/features/alerts/route-for': {},
    '@/features/alerts/use-notifications': { useUnreadCount: () => ({}) },
    '@/lib/api/endpoints/notifications': {},
    '@/lib/auth/session': { session: { clear: async () => undefined }, useSession: () => ({ user: { id: 'user' } }) },
    './push': {
      ensureChannel: async () => undefined,
      registerForPush: (...args: unknown[]) => { registrations.push(args); },
    },
  };
  const source = readFileSync(join(__dirname, 'use-push.tsx'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: { usePush?: () => void } = {};
  runInNewContext(compiled, { exports, require: (name: string) => modules[name], setTimeout });

  exports.usePush!();
  listener!({ data: 'rotated-token' });
  assert.deepEqual(registrations, [['user'], ['user', 'rotated-token']]);
});
