import { unitFamilySchema, type UnitFamily } from './units.js';
import { CUT_TYPES, type CutType } from './cutSizes.js';
import { z } from 'zod';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';

/** The small lists the Inventory pages pick from. One place (Inventory → Masters) edits them all. */
export const MASTER_KINDS = [
  'warehouse',
  'location',
  'gst',
  'unit',
  'vendor',
  'brand',
  'category',
] as const;
export const masterKindSchema = z.enum(MASTER_KINDS);
export type MasterKind = z.infer<typeof masterKindSchema>;

export const MASTER_LABEL: Record<MasterKind, string> = {
  warehouse: 'Warehouses',
  location: 'Locations',
  gst: 'GST',
  unit: 'Units',
  vendor: 'Vendors',
  brand: 'Brands',
  category: 'Categories',
};

/** INTERNAL holds sellable stock; QUALITY holds stock under inspection (still counted on hand). */
export const LOCATION_TYPES = ['INTERNAL', 'QUALITY'] as const;
export const locationTypeSchema = z.enum(LOCATION_TYPES);
export type LocationType = z.infer<typeof locationTypeSchema>;

/** One row of any master. Fields that do not apply to a kind are null. */
export const masterSchema = z.object({
  id: z.string(),
  kind: masterKindSchema,
  name: z.string(),
  /** Warehouse short name (`MAIN`), unit short form (`pcs`). */
  shortName: z.string().nullable(),
  address: z.string().nullable(),
  /** GST percent. */
  percent: z.number().nullable(),
  gstin: z.string().nullable(),
  phone: z.string().nullable(),
  /** Location: the warehouse it sits in (at any depth), and its type. */
  warehouseId: z.string().nullable(),
  /** Location: the location it sits inside; null when it is directly in the warehouse. */
  parentId: z.string().nullish(),
  locationType: locationTypeSchema.nullable(),
  /** Unit only: whether things counted in it are cut; null when they are not. */
  cutType: z.enum(CUT_TYPES).nullable(),
  /** Unit only: its family, and how many mm, g or ml one of it is. */
  family: unitFamilySchema.nullable(),
  factor: z.number().nullable(),
  /** After a unit's cutting changed: products left as they were because they are still being cut. */
  leftAlone: z.array(z.string()).optional(),
  /** Location only: the whole path, `MAIN/Stock/Rack 1`. */
  fullName: z.string().nullable(),
  archived: z.boolean(),
  updatedAt: z.string(),
});
export type MasterDto = z.infer<typeof masterSchema>;

const factor = z.number().positive().max(1_000_000_000);
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const create = <K extends MasterKind, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.object({ kind: z.literal(kind), name: text(120), ...shape });

export const createMasterBodySchema = z.discriminatedUnion('kind', [
  create('warehouse', {
    shortName: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,10}$/, 'Use 2 to 10 letters or digits'),
    address: optText(300),
  }),
  create('location', {
    /** What it sits inside: a warehouse, or another location (`MAIN/Stock` → `MAIN/Stock/Rack 1`). */
    parentId: z.string().min(1),
    locationType: locationTypeSchema.optional(),
  }),
  create('gst', { percent: z.number().int().min(0).max(100) }),
  create('unit', { shortName: text(12), cutType: z.enum(CUT_TYPES).nullable().optional(), family: unitFamilySchema.nullable().optional(), factor: factor.nullable().optional() }),
  create('vendor', { gstin: optText(20), phone: optText(20), address: optText(300) }),
  create('brand', {}),
  create('category', {}),
]);
export type CreateMasterBodyDto = z.infer<typeof createMasterBodySchema>;

export const updateMasterBodySchema = z
  .object({
    cutType: z.enum(CUT_TYPES).nullable().optional(),
    family: unitFamilySchema.nullable().optional(),
    factor: factor.nullable().optional(),
    name: text(120),
    shortName: text(12),
    address: z.string().trim().max(300).nullable(),
    percent: z.number().int().min(0).max(100),
    gstin: z.string().trim().max(20).nullable(),
    phone: z.string().trim().max(20).nullable(),
    locationType: locationTypeSchema,
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });
export type UpdateMasterBodyDto = z.infer<typeof updateMasterBodySchema>;

export const listMastersQuerySchema = paginationQuerySchema.extend({
  kind: masterKindSchema,
  includeArchived: z.coerce.boolean().default(false),
  warehouseId: z.string().optional(),
});
export type ListMastersQueryDto = z.infer<typeof listMastersQuerySchema>;
export const mastersPageSchema = paginatedSchema(masterSchema);
export const masterParamsSchema = z.object({ masterId: z.string().min(1) });

/** Slabs seeded into the GST master the first time Inventory starts. */
export const DEFAULT_GST_PERCENTS = [0, 5, 12, 18, 28] as const;
/** The catch-all unit: pre-selected on a new product, for anything counted in a way the Unit master does not have yet. */
export const CATCH_ALL_UNIT = ['Unit', 'unit'] as const;
export const DEFAULT_UNITS: readonly (readonly [name: string, shortName: string, cutType: CutType | null, family?: UnitFamily, factor?: number])[] = [
  ['Pieces', 'pcs', null],
  ['Sheet', 'sheet', 'SHEET'],
  ['Bar', 'bar', 'LENGTH'],
  ['Kilogram', 'kg', null, 'WEIGHT', 1000],
  ['Gram', 'g', null, 'WEIGHT', 1],
  // Stock counted in metres or feet is a quantity, not a bar that gets cut.
  ['Metre', 'm', null, 'LENGTH', 1000],
  ['Foot', 'ft', null, 'LENGTH', 304.8],
  ['Inch', 'in', null, 'LENGTH', 25.4],
  ['Centimetre', 'cm', null, 'LENGTH', 10],
  ['Millimetre', 'mm', null, 'LENGTH', 1],
  ['Box', 'box', null],
  ['Packet', 'pkt', null],
  ['Roll', 'roll', null],
  ['Set', 'set', null],
  ['Litre', 'litre', null, 'VOLUME', 1000],
  ['Millilitre', 'ml', null, 'VOLUME', 1],
];
