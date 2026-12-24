import type { Move } from './product.entity.js';

/** One line of the monthly register: a product variant. `less` and `add` hold days 1 to 31. */
export interface RegisterRow {
  item: string;
  brand: string;
  article: string;
  color: string;
  size: string;
  unit: string;
  location: string;
  opening: number;
  less: number[];
  add: number[];
}

/** A moment's day of the month in India. */
const istDate = (d: Date): number => new Date(d.getTime() + 330 * 60_000).getUTCDate();

/**
 * One variant's month, worked back from what is on hand now. `moves` are its movements from the start
 * of the month until now; `end` is the first moment after the month. Moves between racks are neither
 * added nor less, and opening stock recorded during the month counts as opening.
 */
export function monthOf(onHand: number, moves: Move[], end: Date): Pick<RegisterRow, 'opening' | 'less' | 'add'> {
  const less = Array<number>(31).fill(0);
  const add = Array<number>(31).fill(0);
  let closing = onHand;
  let change = 0;
  for (const m of moves) {
    const came = !m.fromLocationId && Boolean(m.toLocationId);
    const went = Boolean(m.fromLocationId) && !m.toLocationId;
    if (!came && !went) continue;
    const n = came ? m.qty : -m.qty;
    if (m.at >= end) {
      closing -= n;
      continue;
    }
    if (m.type === 'OPENING') continue;
    const day = istDate(m.at) - 1;
    if (came) add[day]! += m.qty;
    else less[day]! += m.qty;
    change += n;
  }
  return { opening: closing - change, less, add };
}
