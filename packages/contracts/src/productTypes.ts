import { z } from 'zod';

/**
 * The kinds of product the company sells (kitchen, wardrobe …). One editable list (Settings),
 * used for lead interests, customer tags and proposal types. A type is stored by its `key`,
 * which never changes; it is archived rather than deleted, so old records keep their label.
 */
export const DEFAULT_PRODUCT_TYPES = [
  { key: 'MODULAR_KITCHEN', name: 'Modular Kitchen' },
  { key: 'WARDROBE', name: 'Wardrobe' },
  { key: 'TV_UNIT', name: 'TV Unit' },
  { key: 'STORAGE_CROCKERY', name: 'Storage / Crockery Unit' },
  { key: 'VANITY_BATHROOM', name: 'Vanity / Bathroom' },
  { key: 'FULL_HOME_INTERIOR', name: 'Full Home Interior' },
  { key: 'APPLIANCES_HARDWARE', name: 'Appliances / Hardware' },
  { key: 'OTHER', name: 'Other' },
] as const;

export const MAX_PRODUCT_TYPES = 40;

export const productTypeKeySchema = z.string().trim().min(1).max(40);
export const productTypeKeysSchema = z
  .array(productTypeKeySchema)
  .max(MAX_PRODUCT_TYPES)
  .transform((keys) => [...new Set(keys)]);

export const productTypeSchema = z.object({
  key: z.string(),
  name: z.string(),
  archived: z.boolean(),
});
export type ProductTypeDto = z.infer<typeof productTypeSchema>;

const name = z.string().trim().min(1, 'Enter a name').max(60);
export const createProductTypeBodySchema = z.object({ name });
export type CreateProductTypeBodyDto = z.infer<typeof createProductTypeBodySchema>;
export const updateProductTypeBodySchema = z
  .object({ name, archived: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProductTypeBodyDto = z.infer<typeof updateProductTypeBodySchema>;
export const productTypeParamsSchema = z.object({ key: productTypeKeySchema });

/** The label for a key, falling back to the key in words (for a type this client has not loaded). */
export const productTypeLabel = (
  key: string,
  types: readonly { key: string; name: string }[] = DEFAULT_PRODUCT_TYPES,
): string =>
  types.find((t) => t.key === key)?.name ??
  key.charAt(0) + key.slice(1).toLowerCase().replaceAll('_', ' ');
