import { z } from 'zod';

const side = z.number().finite().positive().max(1_000_000);
/** A size typed as it is: length, with width and height only when they matter. */
export const boxSizeSchema = z.object({
  length: side,
  width: side.nullable().default(null),
  height: side.nullable().default(null),
  unit: z.string().min(1).max(10),
});
/** What to cut from a line: each size, and how many of it. */
export const cutsSchema = z.array(z.object({ size: boxSizeSchema, count: z.number().int().min(1).max(10_000) })).max(30);
