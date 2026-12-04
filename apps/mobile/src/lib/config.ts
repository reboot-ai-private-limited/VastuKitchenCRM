const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
if (!configuredApiUrl) throw new Error('EXPO_PUBLIC_API_URL must be set when building or starting the app.');
export const API_URL = configuredApiUrl.replace(/\/+$/, '');
