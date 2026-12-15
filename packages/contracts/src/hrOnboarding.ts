import { z } from 'zod';

/** Employee onboarding: a draft person walks through steps and goes live at the end. */

export const onboardingParamsSchema = z.object({ userId: z.string().min(1) });

export const onboardingDraftSchema = z.object({
  userId: z.string(),
  name: z.string(),
  phone: z.string(),
  createdAt: z.string(),
  /** Role chosen and a joining date (step 3). */
  jobDone: z.boolean(),
  /** Documents uploaded (step 2). */
  documents: z.number().int(),
  /** Salary set (step 5). */
  payDone: z.boolean(),
  /** Has a password to log in with (step 6). */
  canLogin: z.boolean(),
  /** What still blocks going live, in plain words; empty means ready. */
  missing: z.array(z.string()),
});
export const changeDraftPhoneBodySchema = z.object({ phone: z.string().regex(/^\d{10}$/, 'Enter a 10-digit mobile number.') });
export type ChangeDraftPhoneBodyDto = z.infer<typeof changeDraftPhoneBodySchema>;
export type OnboardingDraftDto = z.infer<typeof onboardingDraftSchema>;

/* ── employee documents ───────────────────────────────────────────────────── */

/** The eight kinds documents had before the master list; old files keep this as their type. */
export const HR_DOCUMENT_TYPES = [
  'ID_PROOF',
  'ADDRESS_PROOF',
  'PHOTO',
  'OFFER_LETTER',
  'EDUCATION',
  'EXPERIENCE',
  'BANK',
  'OTHER',
] as const;
export const hrDocumentTypeSchema = z.enum(HR_DOCUMENT_TYPES);
export type HrDocumentType = z.infer<typeof hrDocumentTypeSchema>;
/** What may be uploaded: ID scans and letters are photos or PDFs. */
export const HR_DOCUMENT_FORMATS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic'] as const;
export const HR_DOCUMENT_MAX_MB = 10;

/* ── document master: the kinds of document HR keeps ─────────────────────── */

export const hrDocTypeSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Asks for a number too (Aadhaar no., PAN). */
  hasNumber: z.boolean(),
  numberLabel: z.string().nullable(),
  /** A pattern the number must match, e.g. ^\\d{12}$ for Aadhaar. */
  numberPattern: z.string().nullable(),
  /** Fewest and most images (a front and back is 2). 0 fewest = optional. */
  minImages: z.number().int(),
  maxImages: z.number().int(),
  /** Must be in before someone goes live. */
  required: z.boolean(),
  active: z.boolean(),
  /** "Other": the name is typed for each document. */
  custom: z.boolean(),
  order: z.number().int(),
});
export type HrDocTypeDto = z.infer<typeof hrDocTypeSchema>;

const validPattern = (p: string) => {
  try {
    new RegExp(p);
    return true;
  } catch {
    return false;
  }
};
export const saveHrDocTypeBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Give it a name').max(60),
    hasNumber: z.boolean().default(false),
    numberLabel: z.string().trim().max(40).nullable().default(null),
    numberPattern: z
      .string()
      .trim()
      .max(120)
      .refine(validPattern, 'Not a valid pattern')
      .nullable()
      .default(null),
    minImages: z.number().int().min(0).max(10).default(0),
    maxImages: z.number().int().min(1).max(10).default(1),
    required: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .refine((b) => b.minImages <= b.maxImages, {
    path: ['minImages'],
    message: 'The fewest cannot be more than the most',
  })
  .refine((b) => !b.required || b.minImages >= 1, {
    path: ['minImages'],
    message: 'A required document needs at least 1 image',
  });
export type SaveHrDocTypeBodyDto = z.infer<typeof saveHrDocTypeBodySchema>;
export const hrDocTypeParamsSchema = z.object({ id: z.string().min(1) });

/* ── a person's documents: one per kind, with its images ─────────────────── */

export const employeeDocumentFileSchema = z.object({
  id: z.string(),
  /** The file's own name. */
  label: z.string(),
  format: z.string(),
  bytes: z.number().int(),
  url: z.string(),
  thumbUrl: z.string().nullable(),
  downloadUrl: z.string(),
  uploadedByName: z.string().nullable(),
  uploadedAt: z.string(),
});
export type EmployeeDocumentFileDto = z.infer<typeof employeeDocumentFileSchema>;

export const employeeDocumentSchema = z.object({
  /** Stable within a person: the kind, plus the typed name for "Other". */
  key: z.string(),
  userId: z.string(),
  /** Null for files uploaded before the master list. */
  typeId: z.string().nullable(),
  typeName: z.string(),
  /** The name typed for an "Other" document. */
  customName: z.string().nullable(),
  number: z.string().nullable(),
  files: z.array(employeeDocumentFileSchema),
});
export type EmployeeDocumentDto = z.infer<typeof employeeDocumentSchema>;

export const registerDocumentBodySchema = z.object({
  typeId: z.string().min(1),
  /** The name of an "Other" document. */
  customName: z.string().trim().max(80).optional(),
  number: z.string().trim().max(40).optional(),
  /** From the storage provider's upload response. */
  publicId: z.string().min(1).max(300),
  format: z.string().trim().toLowerCase().min(1).max(10),
  originalName: z.string().trim().min(1).max(200),
  bytes: z.number().int().positive(),
  resourceType: z.enum(['image', 'raw']).optional(),
});
export type RegisterDocumentBodyDto = z.infer<typeof registerDocumentBodySchema>;

export const setDocumentNumberBodySchema = z.object({
  typeId: z.string().min(1),
  customName: z.string().trim().max(80).optional(),
  number: z.string().trim().max(40).nullable(),
});
export type SetDocumentNumberBodyDto = z.infer<typeof setDocumentNumberBodySchema>;

export const employeeDocumentParamsSchema = z.object({
  userId: z.string().min(1),
  id: z.string().min(1),
});
