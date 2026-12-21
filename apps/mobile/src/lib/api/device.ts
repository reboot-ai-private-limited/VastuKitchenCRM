import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { newRequestId } from '@/lib/request-id';

const KEY = 'device.installId';

async function installId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(KEY);
  if (saved) return saved;
  const id = newRequestId();
  await SecureStore.setItemAsync(KEY, id);
  return id;
}

async function read(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (Device.modelName) headers['X-Device-Name'] = encodeURIComponent(Device.modelName);
  if (Device.osVersion) headers['X-OS-Version'] = Device.osVersion;
  try {
    headers['X-Device-Id'] = await installId();
  } catch {
    cached = null; // storage not ready: try again next time
  }
  return headers;
}

let cached: Promise<Record<string, string>> | null = null;

/** Which handset this is, for the sign-in records. */
export function deviceHeaders(): Promise<Record<string, string>> {
  return (cached ??= read());
}
