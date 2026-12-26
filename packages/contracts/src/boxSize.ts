import { z } from 'zod';
import { SIZE_UNITS } from './cutSizes.js';

const side = z.number().finite().positive().max(1_000_000);
/** A size typed as it is: length, with width and height only when they matter. */
export const boxSizeSchema = z.object({
  length: side,
  width: side.nullable().default(null),
  height: side.nullable().default(null),
  unit: z.enum(SIZE_UNITS),
});
