import { z } from 'zod';

/** Employee onboarding: a draft person walks through steps and goes live at the end. */

export const onboardingParamsSchema = z.object({ userId: z.string().min(1) });

export const onboardingDraftSchema = z.object({
  userId: z.string(),
  name: z.string(),
  phone: z.string(),
  createdAt: z.string(),
  /** Designation and role chosen, and a joining date (step 3). */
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
export type OnboardingDraftDto = z.infer<typeof onboardingDraftSchema>;

/* ── employee documents ───────────────────────────────────────────────────── */

export const HR_DOCUMENT_TYPES = ['ID_PROOF', 'ADDRESS_PROOF', 'PHOTO', 'OFFER_LETTER', 'EDUCATION', 'EXPERIENCE', 'BANK', 'OTHER'] as const;
export const hrDocumentTypeSchema = z.enum(HR_DOCUMENT_TYPES);
export type HrDocumentType = z.infer<typeof hrDocumentTypeSchema>;
/** What may be uploaded: ID scans and letters are photos or PDFs. */
export const HR_DOCUMENT_FORMATS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic'] as const;
export const HR_DOCUMENT_MAX_MB = 10;

export const employeeDocumentSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: hrDocumentTypeSchema,
  /** What HR calls it: "Aadhaar front", defaults to the file name. */
  label: z.string(),
  format: z.string(),
  bytes: z.number().int(),
  url: z.string(),
  thumbUrl: z.string().nullable(),
  downloadUrl: z.string(),
  uploadedByName: z.string().nullable(),
  uploadedAt: z.string(),
});
export type EmployeeDocumentDto = z.infer<typeof employeeDocumentSchema>;

export const registerDocumentBodySchema = z.object({
  type: hrDocumentTypeSchema,
  label: z.string().trim().max(120).optional(),
  /** From the storage provider's upload response. */
  publicId: z.string().min(1).max(300),
  format: z.string().trim().toLowerCase().min(1).max(10),
  originalName: z.string().trim().min(1).max(200),
  bytes: z.number().int().positive(),
  resourceType: z.enum(['image', 'raw']).optional(),
});
export type RegisterDocumentBodyDto = z.infer<typeof registerDocumentBodySchema>;

export const employeeDocumentParamsSchema = z.object({ userId: z.string().min(1), id: z.string().min(1) });
