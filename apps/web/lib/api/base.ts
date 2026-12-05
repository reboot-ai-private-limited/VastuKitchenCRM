/**
 * Where the browser calls the API. Empty (the default): the page's own origin, `/api/...`, which the
 * reverse proxy forwards. Set `NEXT_PUBLIC_API_BASE=https://api.example.com` (no trailing slash,
 * at build time) to call the API host directly; the API must then allow this origin in
 * `CORS_ORIGINS` and share its refresh cookie across subdomains.
 */
export const API_BASE = (process.env['NEXT_PUBLIC_API_BASE'] ?? '').replace(/\/+$/, '');

/** Cookies must be sent explicitly when the API is on another origin. */
export const API_CREDENTIALS: RequestCredentials = API_BASE ? 'include' : 'same-origin';
