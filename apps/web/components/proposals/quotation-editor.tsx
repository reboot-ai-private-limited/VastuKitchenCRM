'use client';

import {
  GST_RATES,
  QUOTE_UNITS,
  computeQuotationTotals,
  type CreateProposalBodyDto,
  type ProposalDto,
  type QuoteUnit,
} from '@vastu/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProductPicker } from './product-picker';
import { useMasters } from '@/lib/api/inventory';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { formatINR } from '@/lib/format';

export interface QuoteRow {
  key: string;
  title: string;
  quantity: string;
  unit: QuoteUnit;
  rate: string;
  /** Printed under the line (cubicle specifications). */
  description?: string;
}
export interface QuoteForm {
  rows: QuoteRow[];
  discount: string;
  gst: number;
}

let seq = 0;
export const newRow = (over: Partial<QuoteRow> = {}): QuoteRow => ({
  key: `q${++seq}`,
  title: '',
  quantity: '1',
  unit: 'nos',
  rate: '',
  ...over,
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

export function quoteTotals(f: QuoteForm) {
  const rows = f.rows.filter((r) => r.title.trim());
  return computeQuotationTotals(
    rows.map((r) => ({ quantity: n(r.quantity), unitPrice: Math.max(0, Math.round(n(r.rate))) })),
    Math.max(0, Math.round(n(f.discount))),
    f.gst,
  );
}

/** Form → API fields, or an error message to show. */
export function quoteToBody(f: QuoteForm):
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
    items: rows.map((r) => ({
      title: r.title.trim(),
      ...(r.description?.trim() ? { description: r.description.trim() } : {}),
      quantity: n(r.quantity),
      unit: r.unit,
      unitPrice: Math.round(n(r.rate)),
    })),
    discount,
    gstPercent: f.gst as CreateProposalBodyDto['gstPercent'],
  };
}

const sel =
  'border-input bg-background h-9 rounded-md border px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Line items with unit, rate, discount and GST; the grand total is what the customer pays. */
export function QuotationEditor({
  value,
  onChange,
  disabled,
}: {
  value: QuoteForm;
  onChange: (f: QuoteForm) => void;
  disabled?: boolean;
}) {
  const t = quoteTotals(value);
  const gstMaster = useMasters('gst');
  // The GST master decides the choices; the saved rate stays selectable even if it was archived since.
  const gstOptions = Array.from(
    new Set([
      ...(gstMaster.data?.items.map((m) => m.percent ?? 0) ?? [...GST_RATES]),
      value.gst,
    ]),
  ).sort((a, b) => a - b);
  const set = (key: string, patch: Partial<QuoteRow>) =>
    onChange({ ...value, rows: value.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  const lineOf = (r: QuoteRow) => Math.round(n(r.quantity) * Math.round(n(r.rate)));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>Quotation items</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => onChange({ ...value, rows: [...value.rows, newRow()] })}
        >
          <Plus /> Add item
        </Button>
      </div>
      <div className="space-y-2">
        {value.rows.map((r, i) => (
          <div key={r.key} className="space-y-1">
          <div
            className="grid grid-cols-[minmax(0,1fr)_72px_84px_96px_auto] items-center gap-2 max-sm:grid-cols-2"
          >
            <div className="max-sm:col-span-2">
              <ProductPicker
                label={`Item ${i + 1} product`}
                value={r.title}
                disabled={disabled}
                onPick={(p) =>
                  set(r.key, {
                    title: p.name,
                    unit: p.unit,
                    rate: p.rate !== null ? String(p.rate) : '',
                  })
                }
                onCustom={(text) => set(r.key, { title: text.slice(0, 200) })}
              />
            </div>
            <Input
              aria-label={`Item ${i + 1} quantity`}
              inputMode="decimal"
              value={r.quantity}
              disabled={disabled}
              onChange={(e) => set(r.key, { quantity: e.target.value })}
            />
            <select
              aria-label={`Item ${i + 1} unit`}
              className={sel}
              value={r.unit}
              disabled={disabled}
              onChange={(e) => set(r.key, { unit: e.target.value as QuoteUnit })}
            >
              {QUOTE_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <Input
              aria-label={`Item ${i + 1} rate`}
              inputMode="numeric"
              placeholder="Rate ₹"
              value={r.rate}
              disabled={disabled}
              onChange={(e) => set(r.key, { rate: e.target.value })}
            />
            <div className="flex items-center justify-end gap-1">
              <span className="tabular text-muted-foreground w-24 text-right text-xs">
                {formatINR(lineOf(r))}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove item ${i + 1}`}
                disabled={disabled || value.rows.length === 1}
                onClick={() =>
                  onChange({ ...value, rows: value.rows.filter((x) => x.key !== r.key) })
                }
              >
                <Trash2 />
              </Button>
            </div>
          </div>
          {r.description !== undefined && r.description !== '' && (
            <Textarea
              aria-label={`Item ${i + 1} details`}
              className="text-muted-foreground text-xs"
              rows={2}
              maxLength={1000}
              value={r.description}
              disabled={disabled}
              onChange={(e) => set(r.key, { description: e.target.value })}
            />
          )}
          </div>
        ))}
      </div>

      <dl className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="tabular">{formatINR(t.subtotal)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">Discount (₹)</dt>
          <dd>
            <Input
              aria-label="Discount"
              inputMode="numeric"
              className="h-8 w-28 text-right"
              value={value.discount}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, discount: e.target.value })}
            />
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">GST</dt>
          <dd>
            <select
              aria-label="GST"
              className={sel}
              value={value.gst}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, gst: Number(e.target.value) })}
            >
              {gstOptions.map((g) => (
                <option key={g} value={g}>
                  {g === 0 ? '0% (none)' : `${g}%`}
                </option>
              ))}
            </select>
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Tax amount</dt>
          <dd className="tabular">{formatINR(t.taxAmount)}</dd>
        </div>
        <div className="flex justify-between border-t pt-2 text-base font-semibold">
          <dt>Grand total</dt>
          <dd className="tabular text-primary">{formatINR(t.total)}</dd>
        </div>
      </dl>
    </div>
  );
}
