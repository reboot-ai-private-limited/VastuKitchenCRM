import { BOQ_GROUP_LABEL, BOQ_GROUPS, type BoqGroup, type BoqLineDto, boxKey, boxText } from '@vastu/contracts';
import { boxOf, draftOf, type Draft } from '../warehouse/cut-helpers';

export type BoqRow = Pick<
  BoqLineDto,
  'variantId' | 'code' | 'label' | 'unit' | 'group' | 'quantity' | 'discountPercent' | 'freeQuantity' | 'note'
> &
  Partial<Pick<BoqLineDto, 'free' | 'incoming' | 'status' | 'shortfall'>> & {
    /** Set when the line is cut; the quantity then counts pieces. */
    cut?: Draft | null;
    /** Whole units to set aside, as typed. */
    units?: string;
    /** Tells apart two lengths of one product while editing. */
    key?: string;
  };

export const fromLine = ({ cutTo, cutUnits, ...l }: BoqLineDto): BoqRow => ({
  ...l,
  key: `${l.variantId}:${boxKey(cutTo)}`,
  cut: cutTo ? draftOf(cutTo) : null,
  units: cutUnits != null ? String(cutUnits) : '',
});

export const unitsOf = (r: BoqRow): number | null => (r.units?.trim() ? Number(r.units.trim()) : null);

/** Cut lines are whole pieces of a typed size, and every line needs a quantity. */
export const badRow = (r: BoqRow) => {
  const units = unitsOf(r);
  return !(r.quantity > 0) || (!!r.cut && (!Number.isInteger(r.quantity) || !boxOf(r.cut) || !(units === null || (Number.isInteger(units) && units >= 0))));
};

export const nextGroup = (g: BoqGroup): BoqGroup => BOQ_GROUPS[(BOQ_GROUPS.indexOf(g) + 1) % BOQ_GROUPS.length]!;

/** The part of a row that gets saved, so "changed?" ignores stock numbers that only the server knows. */
export const saved = (r: BoqRow) => ({
  v: r.variantId,
  c: r.cut ?? null,
  u: r.units ?? '',
  g: r.group,
  q: r.quantity,
  d: r.discountPercent,
  f: Math.min(r.freeQuantity, r.quantity),
  n: r.note,
});

export const isDirty = (rows: BoqRow[], original: BoqRow[]) =>
  JSON.stringify(rows.map(saved)) !== JSON.stringify(original.map(saved));

/** `2.5` → 2.5, `abc` or `0` → null (a line needs a quantity above zero). */
export const parseQty = (text: string): number | null => {
  const n = Number(text.replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 && n <= 1_000_000 ? n : null;
};

const STOCK = { AVAILABLE: 'In stock', PARTIAL: 'Part in stock', NONE: 'Not in stock' } as const;

/** The BOQ as plain text to send to Back office: no prices. */
export function boqText(projectName: string, lines: BoqLineDto[]): string {
  const rows = lines.map(
    (l, i) =>
      `${i + 1}. ${l.label} (${l.code}) · ${BOQ_GROUP_LABEL[l.group]} · ${
        l.cutTo ? `${l.quantity} × ${boxText(l.cutTo)}` : `${l.quantity}${l.unit ? ` ${l.unit}` : ''}`
      } · ${STOCK[l.status]}${
        l.shortfall > 0 ? ` · to buy ${l.shortfall}` : ''
      }${l.note ? ` · ${l.note}` : ''}`,
  );
  return [`BOQ · ${projectName}`, '', ...rows].join('\n');
}
