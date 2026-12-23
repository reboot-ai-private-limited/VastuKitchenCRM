/** Pure rules for cut pieces on the phone. No React Native imports, so they can be tested. */
import type { DeliveryDto, PermissionRow, RecutPieceBodyDto } from '@vastu/contracts';

/** Who sees the pieces, who may change them, and who may only save what a delivery left over. */
export function cutAccess(perms: PermissionRow) {
  const edit = perms.stocks.level === 'EDIT' || perms.warehouse.level === 'EDIT';
  return {
    view: [perms.stocks, perms.warehouse, perms.deliveries].some((p) => p.level !== 'NONE'),
    edit,
    leftover: edit || perms.deliveries.level === 'EDIT',
  };
}

/** `12,5` → 12.5; empty, zero and junk → null. */
export const parseFeet = (text: string): number | null => {
  const n = Number(text.replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 && n <= 1000 ? Math.round(n * 100) / 100 : null;
};

/** Every filled box as a length; null when one of them is not a length, or none is filled. */
export function lengthsOf(texts: string[]): number[] | null {
  const filled = texts.filter((t) => t.trim() !== '').map(parseFeet);
  return filled.length > 0 && filled.every((n) => n !== null) ? (filled as number[]) : null;
}

/** What is left of a bar after these pieces; below zero when they add up to more than it. */
export const restOfBar = (bar: number, lengths: number[]): number =>
  Math.round((bar - lengths.reduce((n, l) => n + l, 0)) * 100) / 100;

export type Recut = { ok: true; body: Pick<RecutPieceBodyDto, 'used' | 'split' | 'note'> } | { ok: false; problem: string };

export function parseRecut(length: number, usedText: string, splitTexts: string[]): Recut {
  const used = usedText.trim() === '' ? null : parseFeet(usedText);
  if (usedText.trim() !== '' && used === null) return { ok: false, problem: 'Enter lengths above 0.' };
  const filled = splitTexts.filter((t) => t.trim() !== '');
  const split = filled.length ? lengthsOf(filled) : [];
  if (split === null) return { ok: false, problem: 'Enter lengths above 0.' };
  if (used === null && split.length === 0) return { ok: false, problem: 'Enter the length used, or a new piece.' };
  if (restOfBar(length, [...split, used ?? 0]) < 0) return { ok: false, problem: `This piece is only ${length} ft long.` };
  return { ok: true, body: { used, split, note: null } };
}

type Line = DeliveryDto['lines'][number];

/** "Take CP-0006 (11 ft, Rack B)" for each piece set aside for a line; null when none is. */
export const pickNote = (line: Line): string | null =>
  line.pieces?.length ? line.pieces.map((p) => `Take ${p.code} (${p.length} ft, ${p.location})`).join(', ') : null;

/** Lines of a finished delivery that a leftover can still be saved from. */
export const leftoverLines = (d: DeliveryDto): Line[] =>
  d.status === 'DONE' ? d.lines.filter((l) => l.barLength && l.delivered > 0) : [];
