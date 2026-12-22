import { BOQ_GROUP_LABEL, BOQ_GROUPS, type BoqGroup, type BoqLineDto } from '@vastu/contracts';

export type BoqRow = Pick<
  BoqLineDto,
  'variantId' | 'code' | 'label' | 'unit' | 'group' | 'quantity' | 'discountPercent' | 'freeQuantity' | 'note'
> &
  Partial<Pick<BoqLineDto, 'free' | 'incoming' | 'status' | 'shortfall'>>;

export const nextGroup = (g: BoqGroup): BoqGroup => BOQ_GROUPS[(BOQ_GROUPS.indexOf(g) + 1) % BOQ_GROUPS.length]!;

/** The part of a row that gets saved, so "changed?" ignores stock numbers that only the server knows. */
export const saved = (r: BoqRow) => ({
  v: r.variantId,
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
      `${i + 1}. ${l.label} (${l.code}) · ${BOQ_GROUP_LABEL[l.group]} · ${l.quantity}${l.unit ? ` ${l.unit}` : ''} · ${STOCK[l.status]}${
        l.shortfall > 0 ? ` · to buy ${l.shortfall}` : ''
      }${l.note ? ` · ${l.note}` : ''}`,
  );
  return [`BOQ · ${projectName}`, '', ...rows].join('\n');
}
