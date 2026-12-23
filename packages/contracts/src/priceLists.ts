import { z } from 'zod';
import { gstRateSchema, quoteUnitSchema, type QuoteUnit } from './proposals.js';

/**
 * Cubicle price lists (Settings): one per market, i.e. a country and, where prices differ inside it,
 * a segment such as B2B or B2C. A list only FILLS IN a quotation; every line stays editable there,
 * and the quotation keeps its own copy, so changing a list never changes a quotation already made.
 */
export const PRICE_GROUPS = ['CUBICLE', 'HARDWARE', 'CHARGE'] as const;
export type PriceGroup = (typeof PRICE_GROUPS)[number];
export const PRICE_GROUP_LABEL: Record<PriceGroup, string> = {
  CUBICLE: 'Cubicles and urinals',
  HARDWARE: 'Hardware parts',
  CHARGE: 'Installation, delivery and other charges',
};

const id = z.string().trim().min(1).max(40);
/** Whole rupees. */
const rupees = z.number().int().min(0).max(100_000_000);

export const priceItemSchema = z.object({
  id,
  group: z.enum(PRICE_GROUPS),
  title: z.string().trim().min(1, 'Name the item').max(200),
  /** Printed under the line, e.g. the specifications. */
  description: z.string().trim().max(1000).nullable(),
  unit: quoteUnitSchema,
  rate: rupees,
  /** Already on a new quotation. */
  preset: z.boolean(),
});
export type PriceItemDto = z.infer<typeof priceItemSchema>;

/** An "add 4,000 for 18 mm board" or "less 6,000 for only the door" choice on a line. */
export const priceAdjustmentSchema = z.object({
  id,
  label: z.string().trim().min(1, 'Name the option').max(80),
  /** Added to the rate; negative takes off. */
  amount: z.number().int().min(-10_000_000).max(10_000_000),
  /** The items it can be applied to. */
  itemIds: z.array(id).max(80),
  /** Set when this is the extra price of a board thickness (in mm), not a tick-box extra. */
  mm: z.number().int().min(1).max(100).nullable().default(null),
});
export type PriceAdjustmentDto = z.infer<typeof priceAdjustmentSchema>;

export const savePriceListBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Name the price list').max(80),
    /** A country code from Settings → Countries. */
    country: z.string().trim().length(2),
    segment: z.string().trim().min(1).max(30).nullable(),
    gstPercent: gstRateSchema,
    /** The terms of this market's quotations, one per line. */
    terms: z.string().trim().max(5000),
    items: z.array(priceItemSchema).max(80),
    adjustments: z.array(priceAdjustmentSchema).max(30),
    archived: z.boolean().default(false),
  })
  .refine((v) => new Set(v.items.map((i) => i.id)).size === v.items.length, {
    message: 'Two items share an id',
    path: ['items'],
  });
export type SavePriceListBodyDto = z.infer<typeof savePriceListBodySchema>;
export type PriceListDto = SavePriceListBodyDto & { id: string };
export const priceListParamsSchema = z.object({ id: z.string().min(1).max(60) });

/** The panel every base price is for, and the other thicknesses usually asked for. */
export const STANDARD_MM = 12;
export const COMMON_MM = [12, 16, 18, 24] as const;

/** The rate of one line: the item's price with the chosen options. Never below zero. */
export const priceWith = (
  item: Pick<PriceItemDto, 'rate'>,
  options: ReadonlyArray<Pick<PriceAdjustmentDto, 'amount'>>,
): number =>
  Math.max(
    0,
    options.reduce((sum, o) => sum + o.amount, item.rate),
  );

/* ── choices on a quotation line ──────────────────────────────────────────
   Board colour, hardware colour and whatever else the Admin adds. Each has suggestions; on a
   quotation any other value can be typed. */

export const quoteOptionSchema = z.object({
  id,
  code: z.string().trim().min(1, 'Enter the option').max(40),
  name: z.string().trim().max(60),
  /** The uploaded picture, if any. */
  publicId: z.string().max(300).nullable(),
});
export type QuoteOptionInput = z.infer<typeof quoteOptionSchema>;
export type QuoteOptionDto = QuoteOptionInput & { imageUrl: string | null };

export const quoteChoiceSchema = z.object({
  id,
  name: z.string().trim().min(1, 'Name the choice').max(40),
  /** Printed as "Not selected" when a line leaves it blank. */
  always: z.boolean(),
  options: z.array(quoteOptionSchema).max(100),
});
export type QuoteChoiceInput = z.infer<typeof quoteChoiceSchema>;
export type QuoteChoiceDto = Omit<QuoteChoiceInput, 'options'> & { options: QuoteOptionDto[] };
export const saveQuoteChoicesBodySchema = z.object({
  choices: z.array(quoteChoiceSchema).max(20),
});
export type SaveQuoteChoicesBodyDto = z.infer<typeof saveQuoteChoicesBodySchema>;

export const DEFAULT_QUOTE_CHOICES: readonly QuoteChoiceInput[] = [
  { id: 'board', name: 'Board colour', always: true, options: [] },
  { id: 'hardware', name: 'Hardware colour', always: true, options: [] },
];

/* ── starting values (from the company's estimate sheet; the Admin edits them) ── */

const spec = (hardware: 'SS' | 'Nylon') =>
  [
    '12 mm panel, 1000 density water resistant board. Size as per drawing, door 600 mm wide, overall height 1980 mm.',
    `Aluminium "U", "F" (corner unit only), door stopper and top rail channels. ${hardware} coat hook, privacy thumb turn with occupancy indicator, door knob, ${hardware === 'SS' ? 'spring' : 'gravity'} hinges, adjustable foot, rubber door stopper lining, screws and wall plugs.`,
  ].join('\n');

const item = (
  id: string,
  group: PriceGroup,
  title: string,
  rate: number,
  extra: Partial<PriceItemDto> = {},
): PriceItemDto => ({
  id,
  group,
  title,
  description: null,
  unit: 'nos',
  rate,
  preset: false,
  ...extra,
});

const HARDWARE: Array<[string, string, number, QuoteUnit]> = [
  ['hw-nylon-set', 'Nylon cubicle hardware (black)', 1050, 'set'],
  ['hw-nylon-leg', 'Nylon leg (black)', 200, 'nos'],
  ['hw-top-black', 'Top profile (black)', 1230, 'nos'],
  ['hw-corner-black', 'Corner profile (black)', 490, 'nos'],
  ['hw-door-black', 'Door profile (black)', 245, 'nos'],
  ['hw-u-black', 'U profile (black)', 275, 'nos'],
  ['hw-ss-set', 'SS cubicle set (SS finish)', 1800, 'set'],
  ['hw-ss-leg', 'SS leg (SS finish)', 495, 'nos'],
  ['hw-top-ss', 'Top profile (SS finish)', 1250, 'nos'],
  ['hw-corner-ss', 'Corner profile (SS finish)', 490, 'nos'],
  ['hw-door-ss', 'Door profile (SS finish)', 250, 'nos'],
  ['hw-u-ss', 'U profile (SS finish)', 280, 'nos'],
  ['hw-board', 'Board 1000 density, 8 ft × 6 ft', 7200, 'sheet'],
  ['hw-screw', 'Mix screws', 400, 'lot'],
  ['hw-urinal-bracket', 'Urinal bracket', 200, 'nos'],
];

const adjustments = (): PriceAdjustmentDto[] => [
  { id: 'board-18-cubicle', label: '18 mm board', amount: 4000, itemIds: ['ss', 'nylon'], mm: 18 },
  { id: 'board-18-urinal', label: '18 mm board', amount: 1000, itemIds: ['urinal'], mm: 18 },
  { id: 'side-more', label: 'Three side partition', amount: 3000, itemIds: ['ss', 'nylon'], mm: null },
  { id: 'side-less', label: 'One side less', amount: -2000, itemIds: ['ss', 'nylon'], mm: null },
  { id: 'door-only', label: 'Only door', amount: -6000, itemIds: ['ss', 'nylon'], mm: null },
];

const COMMON_TERMS = [
  'Price is based on the quantities given by the client and may change if the final site requirement differs.',
  'The client provides safe, lockable storage for the material and free electric power at site.',
  'Installation is done only after tiling, acid wash, false ceiling, electrical and other civil work.',
  'The client checks and acknowledges the material (quantity and quality) immediately after supply; no later claim is accepted.',
  'Unloading and shifting of material to the place of installation is in the client’s scope.',
  'Installers’ travel, food and stay are borne by the client for sites outside Siliguri.',
  'Changes in drawing or design may change the rate.',
  '100% advance with the order confirmation. Standard delivery: 10 working days after payment.',
];
const termsOf = (market: string) => [market, ...COMMON_TERMS].join('\n');

function list(
  id: string,
  name: string,
  country: string,
  segment: string | null,
  rates: { ss: number; nylon: number; urinal: number; installCubicle: number; installUrinal: number },
  extra: { gstPercent: number; installPreset: boolean; terms: string },
): PriceListDto {
  return {
    id,
    name,
    country,
    segment,
    gstPercent: extra.gstPercent,
    terms: termsOf(extra.terms),
    archived: false,
    adjustments: adjustments(),
    items: [
      item('ss', 'CUBICLE', 'Toilet cubicle with SS hardware and profile', rates.ss, {
        description: spec('SS'),
        preset: true,
      }),
      item('nylon', 'CUBICLE', 'Toilet cubicle with nylon hardware and profile', rates.nylon, {
        description: spec('Nylon'),
      }),
      item('urinal', 'CUBICLE', 'Urinal partition with hardware', rates.urinal, {
        description: '900 mm (H) × 450 mm (D)',
      }),
      ...HARDWARE.map(([key, title, rate, unit]) => item(key, 'HARDWARE', title, rate, { unit })),
      item('install-cubicle', 'CHARGE', 'Installation per cubicle', rates.installCubicle, {
        preset: extra.installPreset,
      }),
      item('install-urinal', 'CHARGE', 'Installation per urinal', rates.installUrinal),
      item('transport', 'CHARGE', 'Transportation and labour', 0, { unit: 'job' }),
      item('packing', 'CHARGE', 'Packing', 0, { unit: 'job' }),
      item('freight', 'CHARGE', 'Freight', 0, { unit: 'job' }),
    ],
  };
}

export const DEFAULT_PRICE_LISTS: readonly PriceListDto[] = [
  list(
    'in',
    'India',
    'IN',
    null,
    { ss: 16500, nylon: 15000, urinal: 2000, installCubicle: 2500, installUrinal: 400 },
    {
      gstPercent: 18,
      installPreset: true,
      terms: 'GST extra. Transportation ex-factory, Siliguri.',
    },
  ),
  list(
    'bt-b2b',
    'Bhutan B2B',
    'BT',
    'B2B',
    { ss: 17500, nylon: 16000, urinal: 2000, installCubicle: 2000, installUrinal: 400 },
    {
      gstPercent: 0,
      installPreset: false,
      terms: 'Taxes paid by the buyer. Delivery ex-Phuentsholing or Thimphu. Installation not included.',
    },
  ),
  list(
    'bt-b2c',
    'Bhutan B2C',
    'BT',
    'B2C',
    { ss: 25000, nylon: 23500, urinal: 2500, installCubicle: 0, installUrinal: 0 },
    {
      gstPercent: 0,
      installPreset: false,
      terms: 'Taxes and installation included. Transportation included up to Thimphu and Paro.',
    },
  ),
];
