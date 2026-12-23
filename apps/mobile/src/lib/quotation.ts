import {
  composeLine,
  computeQuotationTotals,
  type CreateProposalBodyDto,
  type CubicleLineFields,
  type CubicleOptions,
  type ProposalDto,
  type QuoteUnit,
} from '@vastu/contracts';

/** The quotation builder's form state, same shape and rules as the web builder. */
export interface QuoteRow extends CubicleLineFields {
  key: string;
  title: string;
  quantity: string;
  unit: QuoteUnit;
  rate: string;
}
export interface QuoteForm {
  rows: QuoteRow[];
  discount: string;
  gst: number;
}

let seq = 0;
export const newRow = (
  { key, ...over }: Partial<Omit<QuoteRow, 'key'>> & { key?: string | undefined } = {},
): QuoteRow => ({
  title: '',
  quantity: '1',
  unit: 'nos',
  rate: '',
  ...over,
  key: key ?? `q${++seq}`,
});
export const emptyQuote = (): QuoteForm => ({ rows: [newRow()], discount: '', gst: 0 });

export const quoteFromProposal = (p: ProposalDto): QuoteForm => ({
  rows: p.items.length
    ? p.items.map((i) =>
        newRow({
          title: i.title,
          quantity: String(i.quantity),
          unit: i.unit,
          rate: String(i.unitPrice),
          // Kept, so saving a draft again does not lose what is printed under the line.
          ...(i.description ? { description: i.description } : {}),
        }),
      )
    : [newRow()],
  discount: p.discount ? String(p.discount) : '',
  gst: p.gstPercent,
});

const n = (s: string) => {
  const v = Number(s.replace(/,/g, ''));
  return s.trim() !== '' && Number.isFinite(v) ? v : 0;
};

export const lineOf = (r: QuoteRow) => Math.round(n(r.quantity) * Math.round(n(r.rate)));

export function quoteTotals(f: QuoteForm) {
  const rows = f.rows.filter((r) => r.title.trim());
  return computeQuotationTotals(
    rows.map((r) => ({ quantity: n(r.quantity), unitPrice: Math.max(0, Math.round(n(r.rate))) })),
    Math.max(0, Math.round(n(f.discount))),
    f.gst,
  );
}

/** Form → API fields, or an error message to show. */
export function quoteToBody(
  f: QuoteForm,
  /** Set for a cubicle quotation: each line's choices become part of its wording. */
  cubicle?: CubicleOptions | null,
):
  | {
      ok: true;
      items: CreateProposalBodyDto['items'];
      discount: number;
      gstPercent: CreateProposalBodyDto['gstPercent'];
    }
  | { ok: false; error: string } {
  const rows = f.rows.filter((r) => r.title.trim());
  if (rows.length === 0) return { ok: false, error: 'Add at least one item.' };
  for (const r of rows) {
    if (!(n(r.quantity) > 0))
      return { ok: false, error: `Enter a quantity for “${r.title.trim()}”.` };
    if (r.rate.trim() === '' || n(r.rate) < 0)
      return { ok: false, error: `Enter a rate for “${r.title.trim()}”.` };
  }
  const t = quoteTotals(f);
  const discount = Math.max(0, Math.round(n(f.discount)));
  if (discount > t.subtotal)
    return { ok: false, error: 'The discount cannot be more than the subtotal.' };
  return {
    ok: true,
    items: rows.map((r) => {
      const { title, description } = composeLine(r, cubicle);
      return {
      title,
      ...(description ? { description } : {}),
      quantity: n(r.quantity),
      unit: r.unit,
      unitPrice: Math.round(n(r.rate)),
      };
    }),
    discount,
    gstPercent: f.gst as CreateProposalBodyDto['gstPercent'],
  };
}

/** A whole-rupee amount typed by hand ("4,50,000"), or a message to show. Empty is `null`. */
export function parseRupees(
  input: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const clean = input.replace(/[,\s]/g, '');
  if (clean === '') return { ok: true, value: null };
  if (!/^\d+$/.test(clean) || Number(clean) > 1_000_000_000)
    return { ok: false, error: 'Enter the amount in whole rupees.' };
  return { ok: true, value: Number(clean) };
}
