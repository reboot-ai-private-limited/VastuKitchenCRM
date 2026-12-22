import type { MeasurementDto, TodoDto } from '@vastu/contracts';
import { MAX_MEASUREMENTS } from '@vastu/contracts';

/** Photos in one measurement. */
export const MAX_MEASUREMENT_FILES = 20;
/** How many photos upload at the same time: enough to be quick, few enough for a weak signal. */
export const UPLOAD_PARALLEL = 4;

/** What the Measurement panel may offer this person right now. */
export function measurementAccess(todo: TodoDto) {
  const list = todo.measurements ?? [];
  const open = !todo.completed && !todo.system?.locked && !todo.system?.skippedReason;
  return {
    canAdd: open && !!todo.system?.canAddMeasurement && list.length < MAX_MEASUREMENTS,
    // Changing the Final one needs the to-do open: reopen it first.
    canFinal: open && !!todo.system?.canMarkFinal,
    hint: todo.completed
      ? 'Reopen this to-do to change the final measurement.'
      : 'Mark one measurement Final, then mark the to-do done.',
  };
}

export const finalOf = (list: MeasurementDto[] | undefined) => list?.find((m) => m.final) ?? null;

/**
 * Runs `work` over the items, `parallel` at a time, and reports each finished one. One that fails
 * does not stop the rest: its error comes back with it.
 */
export async function runLimited<T, R>(
  items: readonly T[],
  parallel: number,
  work: (item: T, index: number) => Promise<R>,
  onEach?: (done: number, total: number) => void,
): Promise<({ item: T; ok: true; value: R } | { item: T; ok: false; error: unknown })[]> {
  const out: ({ item: T; ok: true; value: R } | { item: T; ok: false; error: unknown } | undefined)[] =
    new Array(items.length).fill(undefined);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const item = items[i] as T;
      try {
        out[i] = { item, ok: true, value: await work(item, i) };
      } catch (error) {
        out[i] = { item, ok: false, error };
      }
      onEach?.(++done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, worker));
  return out as ({ item: T; ok: true; value: R } | { item: T; ok: false; error: unknown })[];
}
