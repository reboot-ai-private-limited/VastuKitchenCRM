// Share slots across overlapping picks and retries. Sign only when a slot is available.
const waiting: Array<() => void> = [];
let active = 0;

export async function queueUpload<T>(send: () => Promise<T>): Promise<T> {
  if (active < 3) active++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await send();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
