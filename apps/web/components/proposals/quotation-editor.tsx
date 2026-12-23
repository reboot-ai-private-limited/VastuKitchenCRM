'use client';

import {
  GST_RATES,
  QUOTE_UNITS,
  computeQuotationTotals,
  type CreateProposalBodyDto,
  type PriceListDto,
  type QuoteChoiceDto,
  COMMON_MM,
  STANDARD_MM,
  unitLabel,
  type ProposalDto,
  type QuoteUnit,
} from '@vastu/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  /* Cubicle lines only. Each line has its own thickness, extras and colours. */
  /** The price list item it was picked from. */
  itemId?: string;
  /** Board thickness in mm, as typed. */
  mm?: string;
  extras?: string[];
  /** Value typed for each of the Admin's choices, by choice id. */
  choices?: Record<string, string>;
  /** Choices taken off this line. */
  hidden?: string[];
  /** Fields added to this line only. */
  fields?: Array<{ id: string; name: string; value: string }>;
  /** Whether thickness and choices belong to this line (not to a spare part or a charge). */
  panel?: boolean;
}
/** What the cubicle builder adds to the editor. */
export interface CubicleOptions {
  list: PriceListDto | null;
  choices: QuoteChoiceDto[];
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
/** What picking a price list item puts on a line. */
export const rowFromItem = (item: PriceListDto['items'][number]): Partial<QuoteRow> => ({
  title: item.title,
  itemId: item.id,
  unit: item.unit,
  rate: String(item.rate),
  description: item.description ?? '',
  panel: item.group === 'CUBICLE',
  extras: [],
  mm: '',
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

/** The line as it is saved and printed: its choices become part of its name and description. */
export function composeLine(r: QuoteRow, options?: CubicleOptions | null) {
  const extras = (options?.list?.adjustments ?? []).filter((a) => r.extras?.includes(a.id));
  const mm = r.panel && r.mm && Number(r.mm) !== STANDARD_MM ? `${r.mm} mm board` : null;
  const title = [r.title.trim(), mm, ...extras.map((a) => a.label)].filter(Boolean).join(', ');
  let description = r.description?.trim() ?? '';
  if (r.panel) {
    if (mm) description = description.replace(`${STANDARD_MM} mm panel`, `${r.mm} mm panel`);
  }
  const chosen = (r.panel ? (options?.choices ?? []) : [])
    .filter((c) => !r.hidden?.includes(c.id))
    .map((c) => {
      const value = r.choices?.[c.id]?.trim() || (c.always ? 'Not selected' : '');
      return value && `${c.name}: ${value}.`;
    });
  const added = (r.fields ?? [])
    .filter((f) => f.name.trim() && f.value.trim())
    .map((f) => `${f.name.trim()}: ${f.value.trim()}.`);
  const details = [...chosen, ...added].filter(Boolean).join(' ');
  description = [description, details].filter(Boolean).join('\n');
  return { title: title.slice(0, 200), description: description.slice(0, 1000) };
}

/** Form → API fields, or an error message to show. */
export function quoteToBody(f: QuoteForm, options?: CubicleOptions | null):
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
      title: composeLine(r, options).title,
      ...(composeLine(r, options).description
        ? { description: composeLine(r, options).description }
        : {}),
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
  cubicle,
}: {
  value: QuoteForm;
  onChange: (f: QuoteForm) => void;
  disabled?: boolean;
  /** Set for a cubicle quotation: suggestions from the price list, and choices on each line. */
  cubicle?: CubicleOptions | null;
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
          onClick={() => {
            // A new cubicle line starts with the same choices as the one above.
            const above = value.rows.at(-1);
            const same = cubicle
              ? { choices: above?.choices ?? {}, hidden: above?.hidden ?? [], panel: true }
              : {};
            onChange({ ...value, rows: [...value.rows, newRow(same)] });
          }}
        >
          <Plus /> Add item
        </Button>
      </div>
      <div className="space-y-2">
        {cubicle?.list && (
          // Names only: the price fills in once one is picked.
          <datalist id="cq-items">
            {cubicle.list.items.map((it) => (
              <option key={it.id} value={it.title} />
            ))}
          </datalist>
        )}
        {value.rows.map((r, i) => (
          <div key={r.key} className="space-y-1">
          <div
            className="grid grid-cols-[minmax(0,1fr)_72px_84px_96px_auto] items-center gap-2 max-sm:grid-cols-2"
          >
            <div className="max-sm:col-span-2">
              {cubicle ? (
                <Input
                  aria-label={`Item ${i + 1} name`}
                  list="cq-items"
                  placeholder="Type or pick an item"
                  maxLength={200}
                  value={r.title}
                  disabled={disabled}
                  onChange={(e) => {
                    const title = e.target.value;
                    const item = cubicle.list?.items.find((it) => it.title === title);
                    if (item) set(r.key, rowFromItem(item));
                    else if (!title) set(r.key, { title, itemId: undefined, extras: [], mm: '' });
                    else set(r.key, { title });
                  }}
                />
              ) : (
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
              )}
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
                  {unitLabel(u)}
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
                disabled={disabled}
                onClick={() => {
                  const rows = value.rows.filter((x) => x.key !== r.key);
                  // Removing the last line leaves a fresh empty one to type into.
                  onChange({
                    ...value,
                    rows: rows.length > 0 ? rows : [newRow(cubicle ? { panel: true } : {})],
                  });
                }}
              >
                <Trash2 />
              </Button>
            </div>
          </div>
          {cubicle && r.title.trim() && (
            <LineChoices
              row={r}
              number={i + 1}
              options={cubicle}
              disabled={disabled}
              onChange={(patch) => set(r.key, patch)}
              onCopy={() =>
                onChange({
                  ...value,
                  rows: [
                    ...value.rows.slice(0, i + 1),
                    newRow({ ...r, key: undefined }),
                    ...value.rows.slice(i + 1),
                  ],
                })
              }
            />
          )}
          {cubicle && r.description !== undefined && r.description !== '' && (
            <details className="pl-1">
              <summary className="text-muted-foreground cursor-pointer text-xs">
                Specification
              </summary>
              <Textarea
                aria-label={`Item ${i + 1} specification`}
                className="mt-1 text-xs"
                rows={3}
                maxLength={1000}
                value={r.description}
                disabled={disabled}
                onChange={(e) => set(r.key, { description: e.target.value })}
              />
            </details>
          )}
          {!cubicle && r.description !== undefined && r.description !== '' && (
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

/** Thickness, extras and choices of one cubicle line. Ticking moves the price; it stays editable. */
function LineChoices({
  row,
  number,
  options,
  onChange,
  onCopy,
  disabled,
}: {
  row: QuoteRow;
  number: number;
  options: CubicleOptions;
  onChange: (patch: Partial<QuoteRow>) => void;
  onCopy: () => void;
  disabled?: boolean | undefined;
}) {
  const mine = (options.list?.adjustments ?? []).filter(
    (a) => !!row.itemId && a.itemIds.includes(row.itemId),
  );
  const forThickness = (mm: string) =>
    mine.find((a) => a.mm === Number(mm || STANDARD_MM))?.amount ?? 0;
  const priced = (by: number) =>
    row.rate.trim() === '' && by === 0 ? row.rate : String(Math.max(0, n(row.rate) + by));
  const sizes = [...new Set([...COMMON_MM, ...mine.flatMap((a) => (a.mm ? [a.mm] : []))])].sort(
    (a, b) => a - b,
  );
  const shown = row.panel ? options.choices.filter((c) => !row.hidden?.includes(c.id)) : [];
  const removed = row.panel ? options.choices.filter((c) => row.hidden?.includes(c.id)) : [];
  const fields = row.fields ?? [];
  const setField = (id: string, patch: Partial<(typeof fields)[number]>) =>
    onChange({ fields: fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const off = (label: string, onClick: () => void) => (
    <button
      type="button"
      aria-label={label}
      className="hover:text-danger px-1"
      disabled={disabled}
      onClick={onClick}
    >
      ✕
    </button>
  );
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-1 text-xs">
      {row.panel && (
        <label className="flex items-center gap-1.5">
          Thickness
          <Input
            aria-label={`Item ${number} thickness in mm`}
            list="cq-mm"
            inputMode="numeric"
            className="h-8 w-20"
            placeholder={`${STANDARD_MM}`}
            value={row.mm ?? ''}
            disabled={disabled}
            onChange={(e) => {
              const mm = e.target.value.replace(/\D/g, '').slice(0, 3);
              onChange({ mm, rate: priced(forThickness(mm) - forThickness(row.mm ?? '')) });
            }}
          />
          mm
          <datalist id="cq-mm">
            {sizes.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
      )}
      {mine
        .filter((a) => a.mm === null)
        .map((a) => (
          <label key={a.id} className="flex items-center gap-1.5">
            <Checkbox
              checked={row.extras?.includes(a.id) ?? false}
              disabled={disabled}
              onCheckedChange={(c) =>
                onChange({
                  extras:
                    c === true
                      ? [...(row.extras ?? []), a.id]
                      : (row.extras ?? []).filter((x) => x !== a.id),
                  rate: priced(c === true ? a.amount : -a.amount),
                })
              }
            />
            {a.label} ({a.amount > 0 ? '+' : '−'}
            {Math.abs(a.amount).toLocaleString('en-IN')})
          </label>
        ))}
      {shown.map((c) => (
        <span key={c.id} className="flex items-center gap-1.5">
          {c.name}
          <Input
            aria-label={`Item ${number} ${c.name}`}
            list={`cq-${c.id}`}
            className="h-8 w-28"
            maxLength={60}
            value={row.choices?.[c.id] ?? ''}
            disabled={disabled}
            onChange={(e) => onChange({ choices: { ...row.choices, [c.id]: e.target.value } })}
          />
          <datalist id={`cq-${c.id}`}>
            {c.options.map((o) => (
              <option key={o.id} value={o.code}>
                {o.name}
              </option>
            ))}
          </datalist>
          {off(`Remove ${c.name} from item ${number}`, () =>
            onChange({ hidden: [...(row.hidden ?? []), c.id] }),
          )}
        </span>
      ))}
      {fields.map((f) => (
        <span key={f.id} className="flex items-center gap-1.5">
          <Input
            aria-label={`Item ${number} field name`}
            placeholder="Name, e.g. Door size"
            className="h-8 w-36"
            maxLength={40}
            value={f.name}
            disabled={disabled}
            onChange={(e) => setField(f.id, { name: e.target.value })}
          />
          <Input
            aria-label={`Item ${number} ${f.name || 'field'} value`}
            placeholder="Value"
            className="h-8 w-28"
            maxLength={60}
            value={f.value}
            disabled={disabled}
            onChange={(e) => setField(f.id, { value: e.target.value })}
          />
          {off(`Remove ${f.name || 'field'} from item ${number}`, () =>
            onChange({ fields: fields.filter((x) => x.id !== f.id) }),
          )}
        </span>
      ))}
      {removed.map((c) => (
        <button
          key={c.id}
          type="button"
          className="hover:underline"
          disabled={disabled}
          onClick={() => onChange({ hidden: (row.hidden ?? []).filter((x) => x !== c.id) })}
        >
          + {c.name}
        </button>
      ))}
      <button
        type="button"
        className="text-primary hover:underline"
        disabled={disabled}
        onClick={() =>
          onChange({
            fields: [...fields, { id: Math.random().toString(36).slice(2), name: '', value: '' }],
          })
        }
      >
        + Add field
      </button>
      <button type="button" className="text-primary hover:underline" disabled={disabled} onClick={onCopy}>
        Copy line
      </button>
    </div>
  );
}
