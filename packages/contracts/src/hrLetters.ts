import { z } from 'zod';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const id = z.string().regex(/^[a-f0-9]{24}$/);

/** The words a letter template may use between double braces. */
export const LETTER_PLACEHOLDERS = [
  'employee_name',
  'employee_code',
  'role',
  'department',
  'company',
  'joining_date',
  'confirmation_date',
  'last_working_day',
  'effective_date',
  'reporting_manager',
  'new_role',
  'new_monthly_gross',
] as const;

/** Older templates may still say these; they fill in the same as the word they became. */
export const LETTER_PLACEHOLDER_ALIASES: Record<string, string> = { designation: 'role', new_designation: 'new_role' };

export const letterTemplateSchema = z.object({
  id: z.string(),
  name: z.string(),
  body: z.string(),
  /** Who signs it off, for the record. */
  approver: z.string().nullable(),
  active: z.boolean(),
});
export type LetterTemplateDto = z.infer<typeof letterTemplateSchema>;

export const saveLetterTemplateBodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  body: z.string().trim().min(10).max(6000),
  approver: z.string().trim().max(80).nullable().default(null),
  active: z.boolean().default(true),
});
export type SaveLetterTemplateBodyDto = z.infer<typeof saveLetterTemplateBodySchema>;
export const letterTemplateParamsSchema = z.object({ id });

export const LETTER_STATUSES = ['DRAFT', 'ISSUED'] as const;

export const generatedLetterSchema = z.object({
  id: z.string(),
  userId: z.string(),
  employeeName: z.string(),
  employeeCode: z.string().nullable(),
  templateId: z.string(),
  templateName: z.string(),
  effectiveDate: ymd,
  /** The wording as saved: it no longer follows the template. */
  text: z.string(),
  status: z.enum(LETTER_STATUSES),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
  issuedAt: z.string().nullable(),
});
export type GeneratedLetterDto = z.infer<typeof generatedLetterSchema>;

export const createLetterBodySchema = z.object({
  templateId: id,
  userId: id,
  effectiveDate: ymd,
  /** The filled and possibly edited wording. */
  text: z.string().trim().min(10).max(8000),
  /** Save and issue at once. */
  issue: z.boolean().default(false),
});
export type CreateLetterBodyDto = z.input<typeof createLetterBodySchema>;
export const letterParamsSchema = z.object({ id });
