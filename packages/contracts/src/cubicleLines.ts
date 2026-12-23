/**
 * The rules of a cubicle quotation line, shared by the web and the phone builder so that both
 * price a line and word it the same way.
 */
import {
  COMMON_MM,
  STANDARD_MM,
  type PriceAdjustmentDto,
  type PriceItemDto,
  type PriceListDto,
  type QuoteChoiceDto,
} from './priceLists.js';

/** What a cubicle line has beyond name, quantity, unit and rate. */
export interface CubicleLineFields {
  /** Printed under the line (the specification). */
  description?: string;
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
type Line = CubicleLineFields & { title: string; rate: string };

export interface CubicleOptions {
  list: PriceListDto | null;
  choices: QuoteChoiceDto[];
}

/** What picking a price list item puts on a line. */
export const lineFromItem = (item: PriceItemDto) => ({
  title: item.title,
  itemId: item.id,
  unit: item.unit,
  rate: String(item.rate),
  description: item.description ?? '',
  panel: item.group === 'CUBICLE',
  extras: [] as string[],
  mm: '',
});

/** A new line starts with the same choices as the one above it. */
export const carriedOver = (above: CubicleLineFields | undefined) => ({
  choices: above?.choices ?? {},
  hidden: above?.hidden ?? [],
  panel: true,
});

/** The extras and thickness add-ons that apply to this line's item. */
export const adjustmentsFor = (
  line: CubicleLineFields,
  options: CubicleOptions,
): PriceAdjustmentDto[] =>
  (options.list?.adjustments ?? []).filter((a) => !!line.itemId && a.itemIds.includes(line.itemId));

/** Thicknesses to suggest, smallest first. */
export const thicknessesFor = (line: CubicleLineFields, options: CubicleOptions): number[] =>
  [
    ...new Set([
      ...COMMON_MM,
      ...adjustmentsFor(line, options).flatMap((a) => (a.mm ? [a.mm] : [])),
    ]),
  ].sort((a, b) => a - b);

const amount = (s: string) => Number(s.replace(/,/g, '')) || 0;
/** The typed rate moved by an amount, never below zero; an empty box stays empty for no change. */
const moved = (rate: string, by: number) =>
  rate.trim() === '' && by === 0 ? rate : String(Math.max(0, amount(rate) + by));

export function withThickness(line: Line, typed: string, options: CubicleOptions) {
  const mm = typed.replace(/\D/g, '').slice(0, 3);
  const extraFor = (value: string) =>
    adjustmentsFor(line, options).find((a) => a.mm === Number(value || STANDARD_MM))?.amount ?? 0;
  return { mm, rate: moved(line.rate, extraFor(mm) - extraFor(line.mm ?? '')) };
}

export const withExtra = (line: Line, extra: PriceAdjustmentDto, on: boolean) => ({
  extras: on
    ? [...(line.extras ?? []), extra.id]
    : (line.extras ?? []).filter((x) => x !== extra.id),
  rate: moved(line.rate, on ? extra.amount : -extra.amount),
});

/** The line as it is saved and printed: its choices become part of its name and description. */
export function composeLine(line: Line, options?: CubicleOptions | null) {
  const extras = (options?.list?.adjustments ?? []).filter((a) => line.extras?.includes(a.id));
  const mm =
    line.panel && line.mm && Number(line.mm) !== STANDARD_MM ? `${line.mm} mm board` : null;
  const title = [line.title.trim(), mm, ...extras.map((a) => a.label)].filter(Boolean).join(', ');
  let description = line.description?.trim() ?? '';
  if (mm) description = description.replace(`${STANDARD_MM} mm panel`, `${line.mm} mm panel`);
  const chosen = (line.panel ? (options?.choices ?? []) : [])
    .filter((c) => !line.hidden?.includes(c.id))
    .map((c) => {
      const value = line.choices?.[c.id]?.trim() || (c.always ? 'Not selected' : '');
      return value && `${c.name}: ${value}.`;
    });
  const added = (line.fields ?? [])
    .filter((f) => f.name.trim() && f.value.trim())
    .map((f) => `${f.name.trim()}: ${f.value.trim()}.`);
  const details = [...chosen, ...added].filter(Boolean).join(' ');
  return {
    title: title.slice(0, 200),
    description: [description, details].filter(Boolean).join('\n').slice(0, 1000),
  };
}

/** The pictured options the lines name, for the PDF. */
export const picturedColours = (lines: CubicleLineFields[], choices: QuoteChoiceDto[]) =>
  choices
    .flatMap((c) =>
      c.options.flatMap((o) =>
        o.publicId &&
        lines.some(
          (l) => l.panel && !l.hidden?.includes(c.id) && l.choices?.[c.id]?.trim() === o.code,
        )
          ? [{ label: c.name, code: o.code, name: o.name, publicId: o.publicId }]
          : [],
      ),
    )
    .slice(0, 40);

/** Terms are kept one per line; what is saved has the blank ones dropped. */
export const cleanTerms = (terms: string): string =>
  terms
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean)
    .join('\n');

/** The name suggested for a project opened by winning a lead. */
export const wonProjectName = (
  leadName: string,
  typeName: string | null,
  /** How many projects a returning customer already has; null for a first-time customer. */
  earlier: number | null,
): string =>
  `${leadName}'s ${typeName ? `${typeName} ` : ''}project${earlier === null ? '' : ` ${earlier + 1}`}`;
