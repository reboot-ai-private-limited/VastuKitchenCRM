'use client';

import { type CubicleQuoteDto, type PriceListDto } from '@vastu/contracts';
import { useEffect } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCountries } from '@/lib/api/countries';
import { usePriceLists } from '@/lib/api/price-lists';
import {
  emptyQuote,
  newRow,
  rowFromItem,
  type CubicleOptions,
  type QuoteForm,
} from './quotation-editor';

const OTHER = 'OTHER';
const select =
  'border-input bg-background h-9 w-full rounded-md border px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

export interface CubicleState {
  /** A country code, or `OTHER` for one that is only typed. */
  country: string;
  otherCountry: string;
  /** The price list the lines came from; null until one is applied. */
  listId: string | null;
  terms: string;
  /** The lines as a list filled them, to tell whether someone has changed them since. */
  pristine: string | null;
}

export const newCubicleState = (country: string): CubicleState => ({
  country,
  otherCountry: '',
  listId: null,
  terms: '',
  pristine: null,
});

/** A new quotation filled from a price list: its starting lines and GST. */
export const quoteFromList = (list: PriceListDto): QuoteForm => {
  const rows = list.items.filter((i) => i.preset).map((i) => newRow(rowFromItem(i)));
  return {
    rows: rows.length > 0 ? rows : [newRow({ panel: true })],
    discount: '',
    gst: list.gstPercent,
  };
};
const blankQuote = (): QuoteForm => ({ ...emptyQuote(), rows: [newRow({ panel: true })] });
/** The market's own line, then the terms every cubicle quotation carries. */
const termsFor = (list: PriceListDto | null, common: string) =>
  [list?.terms, common].filter(Boolean).join('\n');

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
  // Lines someone typed or changed: ask before a list replaces them.
  const snapshot = (q: QuoteForm) =>
    JSON.stringify(q.rows.map((r) => [r.title, r.quantity, r.unit, r.rate, r.description]));
  const touched = quote.rows.some((r) => r.title.trim()) && snapshot(quote) !== value.pristine;

  function apply(list: PriceListDto | null, next: CubicleState) {
    if (touched && !window.confirm('Replace the lines you have entered?')) return;
    const filled = list ? quoteFromList(list) : blankQuote();
    onQuote(filled);
    onChange({
      ...next,
      listId: list?.id ?? null,
      terms: termsFor(list, prices.data?.terms ?? ''),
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
  const only = prices.data && own.length === 1 ? own[0] : undefined;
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
    </div>
  );
}

/** The saved colours and price list the lines are edited against. */
export function useCubicleOptions(state: CubicleState): CubicleOptions {
  const prices = usePriceLists().data;
  return {
    list: prices?.lists.find((l) => l.id === state.listId) ?? null,
    colours: prices?.colours ?? [],
  };
}

/** The terms, folded away: they come filled in. */
export function CubicleTerms({
  value,
  onChange,
  disabled,
}: {
  value: CubicleState;
  onChange: (v: CubicleState) => void;
  disabled?: boolean;
}) {
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium">Terms</summary>
      <Textarea
        aria-label="Terms"
        className="mt-2"
        rows={8}
        maxLength={5000}
        value={value.terms}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, terms: e.target.value })}
      />
    </details>
  );
}

/** What is saved on the proposal, or why it cannot be yet. */
export function useCubicleBody(state: CubicleState) {
  const countries = useCountries().data ?? [];
  const prices = usePriceLists().data;
  return (
    lines: QuoteForm['rows'],
  ):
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
    const used = (prices?.colours ?? []).filter((c) =>
      lines.some(
        (l) => l.panel && (c.part === 'BOARD' ? l.board : l.hardware)?.trim() === c.code,
      ),
    );
    return {
      ok: true,
      cubicle: {
        country,
        // Another country's list was only a starting point: its B2B/B2C says nothing about this one.
        segment: list && list.country === state.country ? list.segment : null,
        colours: used
          .slice(0, 40)
          .map(({ part, code, name, publicId }) => ({ part, code, name, publicId })),
      },
      terms: state.terms.trim() || undefined,
    };
  };
}
