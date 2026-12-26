import { z } from 'zod';

/** The columns of the import sheet. The first nine are the stock register's own names. */
export const STOCK_IMPORT_COLUMNS = [
  'ITEM',
  'BRAND',
  'ARTICLE_NO',
  'COLOUR',
  'SIZE',
  'UNIT',
  'LOCATION',
  'CLOSE_STK',
  'REMARKS',
  'CATEGORY',
  'MIN_LEVEL',
  'COST_PRICE',
  'SALE_PRICE',
  'PACK_SIZE',
  'LENGTH_FT',
  'WIDTH_FT',
  'THICKNESS_MM',
] as const;
export type StockImportColumn = (typeof STOCK_IMPORT_COLUMNS)[number];

export const MAX_STOCK_IMPORT_ROWS = 2000;
export const MAX_STOCK_IMPORT_BYTES = 4 * 1024 * 1024;

const issue = z.object({ line: z.number().int(), message: z.string() });

export const stockImportPreviewSchema = z.object({
  rows: z.number().int(),
  /** Products that would be added. */
  items: z.array(
    z.object({
      name: z.string(),
      category: z.string(),
      unit: z.string(),
      variants: z.number().int(),
      quantity: z.number(),
    }),
  ),
  variants: z.number().int(),
  quantity: z.number(),
  /** Already a product: left exactly as it is. */
  existing: z.array(z.string()),
  newBrands: z.array(z.string()),
  newCategories: z.array(z.string()),
  newUnits: z.array(z.string()),
  newRacks: z.array(z.string()),
  issues: z.array(issue),
});
export type StockImportPreviewDto = z.infer<typeof stockImportPreviewSchema>;

/** One batch: the app sends the same file again while `remaining` is above zero. */
export const stockImportResultSchema = z.object({
  created: z.number().int(),
  remaining: z.number().int(),
  failed: z.array(z.object({ name: z.string(), message: z.string() })),
});
export type StockImportResultDto = z.infer<typeof stockImportResultSchema>;
