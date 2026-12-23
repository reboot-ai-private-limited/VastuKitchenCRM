'use client';

import {
  PRICE_GROUPS,
  PRICE_GROUP_LABEL,
  priceWith,
  type CubicleQuoteDto,
  type PriceListDto,
  type QuoteColourDto,
} from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCountries } from '@/lib/api/countries';
import { usePriceLists } from '@/lib/api/price-lists';
import { emptyQuote, newRow, type QuoteForm } from './quotation-editor';

const OTHER = 'OTHER';
const select =
  'border-input bg-background h-9 w-full rounded-md border px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

export interface CubicleState {
  /** A country code, or `OTHER` for one that is only typed. */
  country: string;
  otherCountry: string;
  /** The price list the lines came from; null until one is applied. */
  listId: string | null;
  board: string;
  hardware: string;
  terms: string;
  /** The lines as a list filled them, to tell whether someone has changed them since. */
  pristine: string | null;
}

export const newCubicleState = (country: string): CubicleState => ({
  country,
  otherCountry: '',
  listId: null,
  board: '',
  hardware: '',
  terms: '',
  pristine: null,
});

/** A new quotation filled from a price list: its starting lines, GST and terms. */
export const quoteFromList = (list: PriceListDto): QuoteForm => {
  const rows = list.items
    .filter((i) => i.preset)
    .map((i) =>
      newRow({
        title: i.title,
        unit: i.unit,
        rate: String(i.rate),
        description: i.description ?? '',
      }),
    );
  return { rows: rows.length > 0 ? rows : [newRow()], discount: '', gst: list.gstPercent };
};

/**
 * Where the cubicle quotation is for. The country's price list fills the lines in (with B2B/B2C
 * asked when it has both); a country without one can start from any other list or from blank.
 */
export function CubicleMarket({
  value,
  onChange,
  quote,
  onQuote,
  disabled,
}: {
  value: CubicleState;
  onChange: (v: CubicleState) => void;
  quote: QuoteForm;
  onQuote: (q: QuoteForm) => void;
  disabled?: boolean;
}) {
  const countries = useCountries();
  const prices = usePriceLists();
  const lists = (prices.data?.lists ?? []).filter((l) => !l.archived);
  const own = lists.filter((l) => l.country === value.country);
  const current = lists.find((l) => l.id === value.listId);
  // Lines someone typed or changed: ask before a list replaces them.
  const snapshot = (q: QuoteForm) =>
    JSON.stringify(q.rows.map((r) => [r.title, r.quantity, r.unit, r.rate, r.description]));
  const touched = quote.rows.some((r) => r.title.trim()) && snapshot(quote) !== value.pristine;

  function apply(list: PriceListDto | null, next: CubicleState) {
    if (touched && !window.confirm('Replace the lines you have entered?')) return;
    const filled = list ? quoteFromList(list) : emptyQuote();
    onQuote(filled);
    onChange({
      ...next,
      listId: list?.id ?? null,
      terms: list?.terms ?? '',
      pristine: snapshot(filled),
    });
  }

  function chooseCountry(code: string) {
    const theirs = lists.filter((l) => l.country === code);
    const next = { ...value, country: code };
    if (theirs.length === 1) return apply(theirs[0]!, next);
    onChange({ ...next, listId: null });
  }

  // The lead's country has one list: fill it in without being asked.
  const only = own.length === 1 ? own[0] : undefined;
  useEffect(() => {
    if (only && !value.listId && !touched) apply(only, value);
    // Only when the list to use first becomes known, never on later edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only?.id]);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cq-country">Country</Label>
          <select
            id="cq-country"
            className={select}
            value={value.country}
            disabled={disabled}
            onChange={(e) => chooseCountry(e.target.value)}
          >
            {(countries.data ?? [])
              .filter((c) => !c.archived || c.code === value.country)
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            <option value={OTHER}>Other…</option>
          </select>
        </div>
        {value.country === OTHER && (
          <div className="space-y-1.5">
            <Label htmlFor="cq-other">Country name</Label>
            <Input
              id="cq-other"
              maxLength={60}
              value={value.otherCountry}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, otherCountry: e.target.value })}
            />
          </div>
        )}
        {own.length > 0 ? (
          <div className="space-y-1.5">
            <Label htmlFor="cq-list">Price for</Label>
            <select
              id="cq-list"
              className={select}
              value={value.listId ?? ''}
              disabled={disabled}
              onChange={(e) =>
                apply(lists.find((l) => l.id === e.target.value) ?? null, value)
              }
            >
              <option value="" disabled>
                Choose{own.some((l) => l.segment) ? ' B2B or B2C' : ''}
              </option>
              {own.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.segment ?? l.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="cq-from">No price list here. Start from</Label>
            <select
              id="cq-from"
              className={select}
              value={value.listId ?? ''}
              disabled={disabled}
              onChange={(e) =>
                apply(lists.find((l) => l.id === e.target.value) ?? null, value)
              }
            >
              <option value="">A blank quotation</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {current && (
        <AddFromList list={current} disabled={disabled} quote={quote} onQuote={onQuote} />
      )}
    </div>
  );
}

/** One line from the price list, with its add or less options. */
function AddFromList({
  list,
  quote,
  onQuote,
  disabled,
}: {
  list: PriceListDto;
  quote: QuoteForm;
  onQuote: (q: QuoteForm) => void;
  disabled?: boolean;
}) {
  const [itemId, setItemId] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const item = list.items.find((i) => i.id === itemId);
  const options = list.adjustments.filter((a) => a.itemIds.includes(itemId));
  const chosen = options.filter((a) => picked.includes(a.id));

  function add() {
    if (!item) return;
    const row = newRow({
      title: [item.title, ...chosen.map((c) => c.label)].join(', ').slice(0, 200),
      unit: item.unit,
      rate: String(priceWith(item, chosen)),
      description: item.description ?? '',
    });
    // The empty starting line makes way for the first real one.
    onQuote({ ...quote, rows: [...quote.rows.filter((r) => r.title.trim()), row] });
    setItemId('');
    setPicked([]);
  }

  return (
    <div className="bg-secondary/50 space-y-2 rounded-lg border p-3">
      <Label htmlFor="cq-item">Add from the price list</Label>
      <div className="flex gap-2">
        <select
          id="cq-item"
          className={select}
          value={itemId}
          disabled={disabled}
          onChange={(e) => {
            setItemId(e.target.value);
            setPicked([]);
          }}
        >
          <option value="">Choose an item</option>
          {PRICE_GROUPS.map((g) => (
            <optgroup key={g} label={PRICE_GROUP_LABEL[g]}>
              {list.items
                .filter((i) => i.group === g)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title} · ₹{priceWith(i, []).toLocaleString('en-IN')}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <Button type="button" variant="outline" disabled={!item || disabled} onClick={add}>
          <Plus /> Add
        </Button>
      </div>
      {options.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {options.map((o) => (
            <label key={o.id} className="flex items-center gap-1.5 text-xs">
              <Checkbox
                checked={picked.includes(o.id)}
                onCheckedChange={(c) =>
                  setPicked((p) => (c === true ? [...p, o.id] : p.filter((x) => x !== o.id)))
                }
              />
              {o.label} ({o.amount > 0 ? '+' : '−'}₹{Math.abs(o.amount).toLocaleString('en-IN')})
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Colours and terms, shown under the lines. */
export function CubicleDetails({
  value,
  onChange,
  disabled,
}: {
  value: CubicleState;
  onChange: (v: CubicleState) => void;
  disabled?: boolean;
}) {
  const colours = usePriceLists().data?.colours ?? [];
  const picker = (part: QuoteColourDto['part'], key: 'board' | 'hardware', label: string) => {
    const mine = colours.filter((c) => c.part === part);
    const chosen = mine.find((c) => c.id === value[key]);
    return (
      <div className="space-y-1.5">
        <Label htmlFor={`cq-${key}`}>{label}</Label>
        <div className="flex items-center gap-2">
          <select
            id={`cq-${key}`}
            className={select}
            value={value[key]}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, [key]: e.target.value })}
          >
            <option value="">Not selected</option>
            {mine.map((c) => (
              <option key={c.id} value={c.id}>
                {[c.code, c.name].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
          {chosen?.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={chosen.imageUrl} alt="" className="size-9 rounded border object-cover" />
          )}
        </div>
      </div>
    );
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {picker('BOARD', 'board', 'Board colour')}
        {picker('HARDWARE', 'hardware', 'Hardware colour')}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cq-terms">Terms</Label>
        <Textarea
          id="cq-terms"
          rows={6}
          maxLength={5000}
          value={value.terms}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, terms: e.target.value })}
        />
      </div>
    </div>
  );
}

/** What is saved on the proposal, or why it cannot be yet. */
export function useCubicleBody(state: CubicleState) {
  const countries = useCountries().data ?? [];
  const prices = usePriceLists().data;
  return ():
    | { ok: true; cubicle: CubicleQuoteDto; terms: string | undefined }
    | { ok: false; error: string } => {
    const country =
      state.country === OTHER
        ? state.otherCountry.trim()
        : (countries.find((c) => c.code === state.country)?.name ?? state.country);
    if (!country) return { ok: false, error: 'Enter the country name.' };
    const list = prices?.lists.find((l) => l.id === state.listId);
    // Never one country's prices under another's name when that other has its own.
    const own = prices?.lists.filter((l) => !l.archived && l.country === state.country) ?? [];
    if (own.length > 0 && list?.country !== state.country)
      return { ok: false, error: 'Choose which price this is for (B2B or B2C).' };
    const colour = (id: string) => {
      const c = prices?.colours.find((x) => x.id === id);
      return c ? { code: c.code, name: c.name, publicId: c.publicId } : null;
    };
    return {
      ok: true,
      cubicle: {
        country,
        // Another country's list was only a starting point: its B2B/B2C says nothing about this one.
        segment: list && list.country === state.country ? list.segment : null,
        boardColour: colour(state.board),
        hardwareColour: colour(state.hardware),
      },
      terms: state.terms.trim() || undefined,
    };
  };
}
