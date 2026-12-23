/** Which leftovers and how many full bars give `count` pieces of `length` feet. */
export interface CutPlan {
  holds: { pieceId: string; cuts: number }[];
  /** Full bars needed for what the leftovers do not cover. */
  bars: number;
  /** Pieces that come out of leftovers. */
  fromPieces: number;
}

/** How many pieces of `length` one bar or leftover gives. The small margin forgives rounding. */
export const cutsFrom = (from: number, length: number): number => Math.floor(from / length + 1e-9);

/** Leftovers first, the shortest that fits, so long ones stay whole for long jobs; then full bars. */
export function planCuts(
  pieces: { id: string; length: number }[],
  count: number,
  length: number,
  barLength: number,
): CutPlan {
  const holds: CutPlan['holds'] = [];
  let left = count;
  for (const p of [...pieces].sort((a, b) => a.length - b.length)) {
    if (left <= 0) break;
    const cuts = Math.min(left, cutsFrom(p.length, length));
    if (cuts <= 0) continue;
    holds.push({ pieceId: p.id, cuts });
    left -= cuts;
  }
  const perBar = cutsFrom(barLength, length);
  return { holds, bars: left > 0 && perBar > 0 ? Math.ceil(left / perBar) : 0, fromPieces: count - left };
}
