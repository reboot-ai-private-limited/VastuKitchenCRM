/** Pure rules for cut pieces on the phone. No React Native imports, so they can be tested. */
import { boxText, type BoxSize, type DeliveryDto, type PermissionRow, type SizeUnit } from '@vastu/contracts';

/** Who sees the pieces, who may change them, and who may only save what a delivery left over. */
export function cutAccess(perms: PermissionRow) {
  const edit = perms.stocks.level === 'EDIT' || perms.warehouse.level === 'EDIT';
  return {
    view: [perms.stocks, perms.warehouse, perms.deliveries].some((p) => p.level !== 'NONE'),
    edit,
    leftover: edit || perms.deliveries.level === 'EDIT',
  };
}

/** A size as typed. */
export interface Draft {
  length: string;
  width: string;
  height: string;
  unit: SizeUnit;
}
export const blankDraft = (unit: SizeUnit = 'mm'): Draft => ({ length: '', width: '', height: '', unit });
export const draftOf = (b: BoxSize): Draft => ({ length: String(b.length), width: b.width ? String(b.width) : '', height: b.height ? String(b.height) : '', unit: b.unit });
export const isTyped = (d: Draft) => [d.length, d.width, d.height].some((t) => t.trim() !== '');

/** The size as typed; null without a length, or when a box holds something that is not a size. */
export function boxOf(d: Draft): BoxSize | null {
  const [length, width, height] = [d.length, d.width, d.height].map((t) => (t.trim() === '' ? null : Number(t.replace(',', '.').trim()))) as [number | null, number | null, number | null];
  if (!length || [length, width, height].some((n) => n !== null && !(n > 0))) return null;
  return { length, width, height, unit: d.unit };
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
  used: string;
  pieceIds: string[];
  leftovers: Leftover[];
  nothingLeft: boolean;
}
export const cutState = (unit?: SizeUnit): CutState => ({ used: '', pieceIds: [], leftovers: [{ ...blankDraft(unit), locationId: null }], nothingLeft: false });

export const cutSomething = (s: CutState) => Number(s.used) > 0 || s.pieceIds.length > 0;

type CutBody = { used: number; pieceIds: string[]; leftovers?: (BoxSize & { locationId: string })[]; nothingLeft?: boolean };

/** The fields to send for a cut line, or what is still missing. */
export function cutBody(s: CutState): { error: string } | { body: CutBody } {
  const used = Number(s.used);
  if (s.used.trim() === '' || !Number.isInteger(used) || used < 0) return { error: 'Say how many whole units were cut (0 if only leftover pieces).' };
  const base = { used, pieceIds: s.pieceIds };
  if (!cutSomething(s)) return { body: base };
  if (s.nothingLeft) return { body: { ...base, nothingLeft: true } };
  const typed = s.leftovers.filter(isTyped);
  if (typed.length === 0) return { error: 'Type every piece that is left, or tick "Nothing left".' };
  const leftovers = [];
  for (const d of typed) {
    const size = boxOf(d);
    if (!size) return { error: 'Each leftover piece needs a length.' };
    if (!d.locationId) return { error: 'Pick where each leftover is kept.' };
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
  d.status === 'DONE' ? d.lines.filter((l) => !l.cutTo && l.delivered > 0) : [];
