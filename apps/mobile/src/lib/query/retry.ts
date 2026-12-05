/**
 * Whether a failed read is tried once more. Kept free of React Native imports so it can be unit tested.
 *
 * - A server answer below 500 (bad input, not allowed, not found) will not change: no retry.
 * - A timeout is retried once: on a slow cellular link the first attempt often pays for the TLS
 *   handshake, and the second one reuses the now warm connection.
 * - Network drops and 5xx are retried once, as before.
 */
export function shouldRetryRead(failureCount: number, err: unknown): boolean {
  if (failureCount >= 1) return false;
  const status = (err as { status?: unknown } | null)?.status;
  return !(typeof status === 'number' && status < 500);
}
