import { z } from 'zod';
import { countryCodeSchema } from './leads.js';

/**
 * The countries leads and phone numbers can belong to (Settings → Countries). India, Bhutan and
 * Nepal are always there; added ones are stored by their two-letter code, archived not deleted.
 */
export const countrySchema = z.object({
  code: z.string(),
  name: z.string(),
  dial: z.string(),
  digits: z.number().int(),
  archived: z.boolean(),
});
export type CountryDto = z.infer<typeof countrySchema>;

const name = z.string().trim().min(1, 'Enter a name').max(60);
const digits = z.coerce.number().int().min(6, 'At least 6 digits').max(12, 'At most 12 digits');

export const createCountryBodySchema = z.object({
  code: countryCodeSchema,
  name,
  dial: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{0,3}$/, 'Like +971'),
  digits,
});
export type CreateCountryBodyDto = z.infer<typeof createCountryBodySchema>;

/** The code and dial code never change: saved numbers depend on them. */
export const updateCountryBodySchema = z
  .object({ name, digits, archived: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateCountryBodyDto = z.infer<typeof updateCountryBodySchema>;
export const countryParamsSchema = z.object({ code: countryCodeSchema });
