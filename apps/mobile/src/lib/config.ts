import { normalizeApiUrl } from './api-url';

export const API_URL = normalizeApiUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__);
