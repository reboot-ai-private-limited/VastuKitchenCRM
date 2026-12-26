import { BOQ_GROUP_LABEL, BOQ_GROUPS, type BoqGroup, type BoqLineDto, formatSize} from '@vastu/contracts';

export type BoqRow = Pick<
  BoqLineDto,
  'variantId' | 'code' | 'label' | 'unit' | 'group' | 'quantity' | 'discountPercent' | 'freeQuantity' | 'note'
> &
  Partial<Pick<BoqLineDto, 'free' | 'incoming' | 'status' | 'shortfall' | 'cutLength' | 'cutWidth' | 'barLength' | 'barWidth' | 'bars' | 'fromPieces'>> & {
    /** Tells apart two lengths of one product while editing. */
    key?: string;
  };

export const keyed = (l: BoqRow): BoqRow => ({ ...l, key: l.key ?? `${l.variantId}:${l.cutLength ?? ''}:${l.cutWidth ?? ''}` });

/** "1 from cut pieces, 3 full bars (20 ft)" for a saved line sold in cut lengths. */
export function cutPlanText(l: BoqRow): string | null {
  if (!l.cutLength || l.bars == null) return null;
  const pieces = l.fromPieces ? `${l.fromPieces} from cut pieces` : 'No cut piece fits';
  const unit = l.barWidth ? 'sheet' : 'bar';
  const full = l.barLength ? ` (${formatSize({ length: l.barLength, width: l.barWidth })})` : '';
  return `${pieces}, ${l.bars ? `${l.bars} full ${unit}${l.bars > 1 ? 's' : ''}${full}` : `no full ${unit} needed`}`;
}

/** Cut lengths are whole pieces, and every line needs a quantity. */
export const badRow = (r: BoqRow) =>
  !(r.quantity > 0) || (!!r.cutLength && !Number.isInteger(r.quantity)) || (!!r.barWidth && !r.cutLength !== !r.cutWidth);

export const nextGroup = (g: BoqGroup): BoqGroup => BOQ_GROUPS[(BOQ_GROUPS.indexOf(g) + 1) % BOQ_GROUPS.length]!;

/** The part of a row that gets saved, so "changed?" ignores stock numbers that only the server knows. */
export const saved = (r: BoqRow) => ({
  v: r.variantId,
  c: r.cutLength ?? null,
  w: r.cutWidth ?? null,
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
        l.cutLength ? `${l.quantity} × ${formatSize({ length: l.cutLength, width: l.cutWidth })}` : `${l.quantity}${l.unit ? ` ${l.unit}` : ''}`
      } · ${STOCK[l.status]}${
        l.shortfall > 0 ? ` · to buy ${l.shortfall}` : ''
      }${l.note ? ` · ${l.note}` : ''}`,
  );
  return [`BOQ · ${projectName}`, '', ...rows].join('\n');
}
