const KEY = 'vk.deviceId';

/** A random id for this browser, so sign-ins from it count as one device. Not a secret. */
export function deviceHeaders(): Record<string, string> {
  try {
    let id = window.localStorage.getItem(KEY);
    if (!id) {
      id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(KEY, id);
    }
    return { 'X-Device-Id': id };
  } catch {
    return {}; // storage blocked, or running on the server
  }
}
