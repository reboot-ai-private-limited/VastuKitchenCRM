/** Pure rules for cut pieces on the phone. No React Native imports, so they can be tested. */
import { boxText, oneNumberUnit, type BoxSize, type Cut, type DeliveryDto, type PermissionRow } from '@vastu/contracts';

/** Who sees the pieces, who may change them, and who may only save what a delivery left over. */
export function cutAccess(perms: PermissionRow) {
  const edit = perms.stocks.level === 'EDIT' || perms.warehouse.level === 'EDIT';
  return {
    view: [perms.stocks, perms.warehouse, perms.deliveries].some((p) => p.level !== 'NONE'),
    edit,
    leftover: edit || perms.deliveries.level === 'EDIT',
  };
}

/** A size as typed. `unit` is the product's own unit for anything counted by one number. */
export interface Draft {
  length: string;
  width: string;
  height: string;
  unit: string;
}

export const SIDE_UNITS = ['ft', 'in', 'mm'] as const;
/** The last side unit picked, offered first next time. */
let lastUnit = 'ft';
export const rememberUnit = (unit: string) => {
  lastUnit = unit;
};
export const blankDraft = (productUnit: string | null | undefined): Draft => ({ length: '', width: '', height: '', unit: oneNumberUnit(productUnit) ? productUnit! : lastUnit });
export const draftOf = (b: BoxSize): Draft => ({ length: String(b.length), width: b.width ? String(b.width) : '', height: b.height ? String(b.height) : '', unit: b.unit });
export const isTyped = (d: Draft) => [d.length, d.width, d.height].some((t) => t.trim() !== '');

/** The size as typed; null without a length, or when a box holds something that is not a size. */
export function boxOf(d: Draft): BoxSize | null {
  const [length, width, height] = [d.length, d.width, d.height].map((t) => (t.trim() === '' ? null : Number(t.replace(',', '.').trim()))) as [number | null, number | null, number | null];
  if (!length || [length, width, height].some((n) => n !== null && !(n > 0))) return null;
  return { length, width, height, unit: d.unit };
}

/** What to cut, as typed: a size and how many of it. */
export type CutDraft = Draft & { count: string };
export const cutDraft = (productUnit: string | null | undefined): CutDraft => ({ ...blankDraft(productUnit), count: '1' });
export const cutDrafts = (cuts: readonly Cut[]): CutDraft[] => cuts.map((c) => ({ ...draftOf(c.size), count: String(c.count) }));

/** The rows as sent, empty ones left out; null when one is only half typed. */
export function cutsOf(rows: readonly CutDraft[]): Cut[] | null {
  const out: Cut[] = [];
  for (const r of rows.filter(isTyped)) {
    const size = boxOf(r);
    const count = Number(r.count.trim());
    if (!size || !Number.isInteger(count) || count < 1) return null;
    out.push({ size, count });
  }
  return out;
}

/** Every filled row as a size; a message when one of them is not one. */
export function sizesOf(drafts: Draft[]): BoxSize[] | string {
  const sizes = drafts.filter(isTyped).map(boxOf);
  return sizes.every((x): x is BoxSize => !!x) ? sizes : 'Each piece needs a length.';
}

/** A leftover as typed, with where it is kept. */
export type Leftover = Draft & { locationId: string | null };

/** What staff say about one cut line at delivery. Nothing is filled in for them. */
export interface CutState {
  pieceIds: string[];
  leftovers: Leftover[];
  nothingLeft: boolean;
}
export const cutState = (productUnit: string | null | undefined, pieceIds: string[] = []): CutState => ({ pieceIds, leftovers: [{ ...blankDraft(productUnit), locationId: null }], nothingLeft: false });

type CutBody = { pieceIds: string[]; leftovers?: (BoxSize & { locationId: string })[]; nothingLeft?: boolean };

/** The fields to send for a cut line, or what is still missing. */
export function cutBody(s: CutState): { error: string } | { body: CutBody } {
  const base = { pieceIds: s.pieceIds };
  if (s.nothingLeft) return { body: { ...base, nothingLeft: true } };
  const typed = s.leftovers.filter(isTyped);
  if (typed.length === 0) return { error: 'Type each left-over piece, or tick "Nothing left".' };
  const leftovers = [];
  for (const d of typed) {
    const size = boxOf(d);
    if (!size) return { error: 'Each left-over piece needs its size.' };
    if (!d.locationId) return { error: 'Pick where each left-over is kept.' };
    leftovers.push({ ...size, locationId: d.locationId });
  }
  return { body: { ...base, leftovers } };
}

type Line = DeliveryDto['lines'][number];

/** "Take CP-0006 (11 ft, Rack B)" for each piece set aside for a line; null when none is. */
export const pickNote = (line: Line): string | null =>
  line.pieces?.length ? line.pieces.map((p) => `Take ${p.code} (${boxText(p.size)}, ${p.location})`).join(', ') : null;

/** Lines of a finished delivery that a leftover can still be saved from. */
export const leftoverLines = (d: DeliveryDto): Line[] =>
  d.status === 'DONE' ? d.lines.filter((l) => l.cuts.length === 0 && l.delivered > 0) : [];
