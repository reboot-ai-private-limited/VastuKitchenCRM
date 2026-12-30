import { bearerAuthentication } from './authenticate.middleware.js';

/** Public endpoints treat missing or blocked credentials as anonymous. */
export const optionalAuthenticate = bearerAuthentication(true);
