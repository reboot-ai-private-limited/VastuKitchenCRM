import { z } from 'zod';
import { productTypeKeySchema } from './productTypes.js';

/**
 * AI concept designs on a lead (temporary, standalone). Generating stores nothing; the sales person
 * keeps the pictures they like. They are concept pictures, never measurements to build from.
 */
export const AI_DESIGN_COLOURS = [
  'Beige', 'White', 'Ivory', 'Grey', 'Charcoal', 'Walnut wood', 'Oak wood', 'Olive green', 'Navy blue', 'Terracotta',
] as const;
export const AI_DESIGN_FINISHES = ['Matte', 'Glossy', 'Laminate', 'Acrylic', 'PU paint', 'Wood veneer'] as const;
export const AI_DESIGN_STYLES = ['Modern', 'Minimal', 'Contemporary Indian', 'Classic', 'Luxury'] as const;

/** Layout choices by product type key. A type not listed here has no layout question. */
export const AI_DESIGN_LAYOUTS: Record<string, readonly string[]> = {
  MODULAR_KITCHEN: ['Straight', 'L shaped', 'U shaped', 'Parallel', 'Island', 'Peninsula'],
  WARDROBE: ['Sliding doors', 'Hinged doors', 'Walk-in', 'With loft'],
  TV_UNIT: ['Wall mounted', 'Floor standing', 'Full wall panel'],
};

export const AI_DESIGN_MAX_REFERENCES = 4;
export const AI_DESIGN_MAX_IMAGES = 3;
export const AI_DESIGN_MAX_NOTES = 500;
/** Base64 characters per reference. Four of these still fit the API's 2 MB body limit. */
export const AI_DESIGN_MAX_REFERENCE_CHARS = 450_000;

const imageData = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  data: z.string().min(1).regex(/^[A-Za-z0-9+/]+=*$/, 'Not a valid image'),
});

export const aiDesignChoicesSchema = z.object({
  productType: productTypeKeySchema,
  layout: z.string().trim().max(40).optional(),
  colour: z.string().trim().max(60).optional(),
  finish: z.string().trim().max(40).optional(),
  style: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(AI_DESIGN_MAX_NOTES).optional(),
});
export type AiDesignChoicesDto = z.infer<typeof aiDesignChoicesSchema>;

export const generateAiDesignBodySchema = z.object({
  choices: aiDesignChoicesSchema,
  /** Sketches, site photos or swatches. */
  references: z
    .array(imageData.extend({ data: imageData.shape.data.max(AI_DESIGN_MAX_REFERENCE_CHARS, 'Image is too large') }))
    .max(AI_DESIGN_MAX_REFERENCES)
    .default([]),
  /** True when the first reference is an earlier result to be changed as the notes say. */
  refine: z.boolean().default(false),
  count: z.number().int().min(1).max(AI_DESIGN_MAX_IMAGES).default(2),
});
export type GenerateAiDesignBodyDto = z.infer<typeof generateAiDesignBodySchema>;

export interface GeneratedAiImageDto {
  mimeType: string;
  /** Base64. Not stored anywhere until saved. */
  data: string;
}
export interface GenerateAiDesignResultDto {
  images: GeneratedAiImageDto[];
  model: string;
  prompt: string;
}

/** Base64 characters of a picture being saved; it travels through the API, under its 2 MB limit. */
export const AI_DESIGN_MAX_SAVE_CHARS = 1_900_000;

export const saveAiDesignBodySchema = z.object({
  image: imageData.extend({ data: imageData.shape.data.max(AI_DESIGN_MAX_SAVE_CHARS, 'Picture is too large') }),
  choices: aiDesignChoicesSchema,
  model: z.string().max(80),
  prompt: z.string().max(4000),
});
export type SaveAiDesignBodyDto = z.infer<typeof saveAiDesignBodySchema>;

export interface AiDesignDto {
  id: string;
  leadId: string;
  url: string;
  downloadUrl: string;
  choices: AiDesignChoicesDto;
  createdById: string;
  createdByName: string | null;
  createdAt: string;
  sentAt: string | null;
  sentByName: string | null;
  sentTo: string | null;
  /** Whether the WhatsApp template for designs is set up. */
  sendable: boolean;
  /** What the customer reads with the picture. */
  message: string;
}

export const sendAiDesignBodySchema = z.object({
  /** One per confirm click, so a double click sends one message. */
  requestId: z.string().trim().min(8).max(128),
  /** Admin only: send to another number this once. The lead keeps its own. */
  phone: z.string().trim().min(6).max(20).optional(),
});
export type SendAiDesignBodyDto = z.infer<typeof sendAiDesignBodySchema>;

export const aiDesignLeadParamsSchema = z.object({ leadId: z.string().regex(/^[a-f0-9]{24}$/i) });
export const aiDesignParamsSchema = aiDesignLeadParamsSchema.extend({
  id: z.string().regex(/^[a-f0-9]{24}$/i),
});
