/**
 * The API address baked into a build. Kept separate from `config.ts` (which throws when the value is
 * missing) so it can be unit tested.
 */
export function normalizeApiUrl(raw: string | undefined, isDev: boolean): string {
  const value = raw?.trim();
  if (!value) throw new Error('EXPO_PUBLIC_API_URL must be set when building or starting the app.');
  const url = value.replace(/\/+$/, '');
  // A release build on a phone must reach a real https server; http/localhost only makes sense in dev.
  if (!isDev && !/^https:\/\//i.test(url)) {
    throw new Error(`EXPO_PUBLIC_API_URL must be an https:// address in a release build (got ${url}).`);
  }
  return url;
}

/** `api.vaastukitchen.com` from `https://api.vaastukitchen.com/api`, for showing in the app. */
export function apiHostOf(url: string): string {
  return url.replace(/^[a-z]+:\/\//i, '').split('/')[0] ?? url;
}
