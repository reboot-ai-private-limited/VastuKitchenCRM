import { z } from 'zod';

/** Expense claims: money a person spent for the company, to be paid back. Money is integer PAISE unless named rupees. */

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');

export const EXPENSE_CATEGORIES = ['TRAVEL', 'HOTEL', 'TA', 'DA', 'FUEL', 'FOOD', 'MATERIAL', 'PHONE', 'OTHER'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  TRAVEL: 'Travel',
  HOTEL: 'Hotel / Accommodation',
  TA: 'TA (Travel Allowance)',
  DA: 'DA (Daily Allowance)',
  FUEL: 'Fuel',
  FOOD: 'Food',
  MATERIAL: 'Material',
  PHONE: 'Phone',
  OTHER: 'Other',
};

export const EXPENSE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
/** How an approved claim is to be paid: on the next payslip, or separately (any day, or later). */
export const EXPENSE_PAY_MODES = ['SALARY', 'SEPARATE'] as const;
export type ExpensePayMode = (typeof EXPENSE_PAY_MODES)[number];
export const MAX_EXPENSE_PROOFS = 3;

export const expenseProofBodySchema = z.object({
  publicId: z.string().min(1).max(300),
  name: z.string().min(1).max(200),
  format: z.string().min(1).max(10),
  bytes: z.number().int().positive(),
});

export const createExpenseBodySchema = z.object({
  /** Left out: my own claim. */
  userId: objectId.optional(),
  date: ymd,
  category: z.enum(EXPENSE_CATEGORIES),
  /** Rupees. */
  amount: z.number().positive().max(10_00_000).multipleOf(0.01),
  note: z.string().trim().min(1, 'Say what it was for').max(300),
  proofs: z.array(expenseProofBodySchema).max(MAX_EXPENSE_PROOFS).default([]),
});
export type CreateExpenseBodyDto = z.input<typeof createExpenseBodySchema>;

export const expenseSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  date: ymd,
  category: z.enum(EXPENSE_CATEGORIES),
  amount: z.number().int(),
  note: z.string(),
  proofs: z.array(z.object({ name: z.string(), url: z.string(), downloadUrl: z.string() })),
  status: z.enum(EXPENSE_STATUSES),
  payMode: z.enum(EXPENSE_PAY_MODES),
  /** The month of the finalized payslip that carries it; null when on none. */
  payslipMonth: z.string().nullable(),
  paid: z.object({ via: z.enum(['DIRECT', 'PAYSLIP']), on: ymd, reference: z.string().nullable() }).nullable(),
  createdByName: z.string().nullable(),
  decidedByName: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  canDecide: z.boolean(),
  canCancel: z.boolean(),
  /** Change how it is paid, or pay it now. */
  canPay: z.boolean(),
});
export type ExpenseDto = z.infer<typeof expenseSchema>;

export const expenseConfigSchema = z.object({
  enabled: z.boolean(),
  /** Rupees: a claim above this needs a proof file. 0: proof is always optional. */
  proofAbove: z.number(),
  canAddForOthers: z.boolean(),
});
export type ExpenseConfigDto = z.infer<typeof expenseConfigSchema>;

export const expensesQuerySchema = z.object({ view: z.enum(['mine', 'inbox', 'all']).default('mine') });
export const expenseParamsSchema = z.object({ id: objectId });
export const expenseTicketBodySchema = z.object({ userId: objectId.optional() });
export const decideExpenseBodySchema = z.object({ decision: z.enum(['APPROVED', 'REJECTED']), note: z.string().trim().max(300).nullable().default(null) });
export const expensePayModeBodySchema = z.object({ payMode: z.enum(EXPENSE_PAY_MODES) });
export const payExpenseBodySchema = z.object({ paidOn: ymd, reference: z.string().trim().max(100).nullable().default(null) });
