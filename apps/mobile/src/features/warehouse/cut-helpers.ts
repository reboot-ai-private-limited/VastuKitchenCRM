/** Pure rules for cut pieces on the phone. No React Native imports, so they can be tested. */
import {
  fitsIn,
  formatSize,
  joinFeet,
  roundFeet,
  sizeAmount,
  type CutSize,
  type DeliveryDto,
  type PermissionRow,
  type RecutPieceBodyDto,
} from '@vastu/contracts';

/** Who sees the pieces, who may change them, and who may only save what a delivery left over. */
export function cutAccess(perms: PermissionRow) {
  const edit = perms.stocks.level === 'EDIT' || perms.warehouse.level === 'EDIT';
  return {
    view: [perms.stocks, perms.warehouse, perms.deliveries].some((p) => p.level !== 'NONE'),
    edit,
    leftover: edit || perms.deliveries.level === 'EDIT',
  };
}

/** One measurement as typed, and a piece's two sides (a bar uses the length only). */
export interface Dim {
  ft: string;
  inch: string;
}
export interface Draft {
  length: Dim;
  width: Dim;
}
export const blankDraft = (): Draft => ({ length: { ft: '', inch: '' }, width: { ft: '', inch: '' } });

/** `12,5` → 12.5; empty, zero and junk → null. */
export const parseFeet = (text: string): number | null => dimFeet({ ft: text, inch: '' });

const num = (text: string) => (text.trim() === '' ? 0 : Number(text.replace(',', '.').trim()));

/** Feet and inches → feet; null when empty, zero or junk. */
export const dimFeet = (d: Dim): number | null => {
  const ft = num(d.ft);
  const inch = num(d.inch);
  if (!(ft >= 0) || !(inch >= 0)) return null;
  const feet = joinFeet(ft, inch);
  return feet > 0 && feet <= 1000 ? feet : null;
};

const isBlank = (d: Draft) => [d.length.ft, d.length.inch, d.width.ft, d.width.inch].every((t) => t.trim() === '');

export interface Sizes {
  lengths: number[];
  widths?: number[];
}

/** Every filled row as a size; null when one of them is incomplete. No row filled gives empty lists. */
export function sizesOf(drafts: Draft[], sheet: boolean): Sizes | null {
  const lengths: number[] = [];
  const widths: number[] = [];
  for (const d of drafts.filter((x) => !isBlank(x))) {
    const length = dimFeet(d.length);
    const width = sheet ? dimFeet(d.width) : null;
    if (length === null || (sheet && width === null)) return null;
    lengths.push(length);
    if (width !== null) widths.push(width);
  }
  return { lengths, ...(sheet ? { widths } : {}) };
}

/** What is left of a bar after these pieces; below zero when they add up to more than it. */
export const restOfBar = (bar: number, lengths: number[]): number => roundFeet(bar - lengths.reduce((n, l) => n + l, 0));

export type Recut = { ok: true; body: Pick<RecutPieceBodyDto, 'used' | 'split' | 'usedWidth' | 'splitWidths' | 'note'> } | { ok: false; problem: string };

export function parseRecut(piece: CutSize, usedDraft: Draft, splitDrafts: Draft[]): Recut {
  const sheet = !!piece.width;
  const used = sizesOf([usedDraft], sheet);
  const split = sizesOf(splitDrafts, sheet);
  if (!used || !split) return { ok: false, problem: sheet ? 'Enter both sides of each piece.' : 'Enter lengths above 0.' };
  if (used.lengths.length === 0 && split.lengths.length === 0) return { ok: false, problem: 'Enter what was used, or a new piece.' };
  const all = [...used.lengths.map((length, i) => ({ length, width: used.widths?.[i] })), ...split.lengths.map((length, i) => ({ length, width: split.widths?.[i] }))];
  const over = all.some((x) => !fitsIn(x, piece)) || all.reduce((n, x) => n + sizeAmount(x), 0) > sizeAmount(piece) + 0.001;
  if (over) return { ok: false, problem: `This piece is only ${formatSize(piece)}.` };
  return {
    ok: true,
    body: {
      used: used.lengths[0] ?? null,
      split: split.lengths,
      ...(sheet ? { usedWidth: used.widths?.[0] ?? null, splitWidths: split.widths ?? [] } : {}),
      note: null,
    },
  };
}

type Line = DeliveryDto['lines'][number];

/** "Take CP-0006 (11 ft, Rack B)" for each piece set aside for a line; null when none is. */
export const pickNote = (line: Line): string | null =>
  line.pieces?.length ? line.pieces.map((p) => `Take ${p.code} (${formatSize(p)}, ${p.location})`).join(', ') : null;

/** Lines of a finished delivery that a leftover can still be saved from. */
export const leftoverLines = (d: DeliveryDto): Line[] =>
  d.status === 'DONE' ? d.lines.filter((l) => l.barLength && l.delivered > 0) : [];
