import type { UploadTicketDto } from '@vastu/contracts';

/** Each signed POST targets one fixed storage key. Never share it across files. */
export async function uploadBatch<T>(
  items: readonly T[],
  sign: () => Promise<UploadTicketDto>,
  send: (item: T, ticket: UploadTicketDto) => Promise<void>,
  failed: (item: T, message: string) => void,
): Promise<void> {
  const queue = items.values();
  async function worker() {
    for (const item of queue) {
      try {
        const ticket = await sign();
        await send(item, ticket);
      } catch (error) {
        failed(item, error instanceof Error && error.message ? error.message : 'Upload failed.');
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker));
}
