import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queueUpload } from './upload-queue';

test('overlapping photo batches share three slots and failures release their slot', async () => {
  let active = 0;
  let peak = 0;
  const attempts = new Map<number, number>();
  const send = (id: number) => queueUpload(async () => {
    const attempt = (attempts.get(id) ?? 0) + 1;
    attempts.set(id, attempt);
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    if (id % 5 === 0 && attempt === 1) throw new Error('upload failed');
    return id;
  });
  const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => send(i)));
  const failed = results.flatMap((result, i) => result.status === 'rejected' ? [i] : []);
  assert.deepEqual(await Promise.all(failed.map(send)), [0, 5, 10, 15]);
  assert.equal(peak, 3);
  assert.equal(active, 0);
  assert.equal(attempts.size, 20);
  for (const [id, count] of attempts) assert.equal(count, id % 5 === 0 ? 2 : 1);
});
