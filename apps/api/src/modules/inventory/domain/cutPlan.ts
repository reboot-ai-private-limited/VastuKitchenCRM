import { cutsFrom, sizeAmount, type CutSize } from '@vastu/contracts';

/** Which leftovers and how many full bars or sheets give `count` pieces. */
export interface CutPlan {
  holds: { pieceId: string; cuts: number }[];
  /** Full bars needed for what the leftovers do not cover. */
  bars: number;
  /** Pieces that come out of leftovers. */
  fromPieces: number;
}

/** Leftovers first, the smallest that fits, so big ones stay whole for big jobs; then full bars. */
export function planCuts(
  pieces: (CutSize & { id: string })[],
  count: number,
  cut: CutSize,
  bar: CutSize,
): CutPlan {
  const holds: CutPlan['holds'] = [];
  let left = count;
  for (const p of [...pieces].sort((a, b) => sizeAmount(a) - sizeAmount(b))) {
    if (left <= 0) break;
    const cuts = Math.min(left, cutsFrom(p, cut));
    if (cuts <= 0) continue;
    holds.push({ pieceId: p.id, cuts });
    left -= cuts;
  }
  const perBar = cutsFrom(bar, cut);
  return { holds, bars: left > 0 && perBar > 0 ? Math.ceil(left / perBar) : 0, fromPieces: count - left };
}
