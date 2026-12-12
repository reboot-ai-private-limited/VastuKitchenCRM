import { z } from 'zod';

/** Loans and salary advances recovered from pay (ADR-0013, Phase 6). Amounts in rupees. */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month as YYYY-MM');
const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const money = z.number().finite().positive().max(1_00_00_000);

export const LOAN_KINDS = ['ADVANCE', 'LOAN'] as const;
export const LOAN_STATUSES = ['ACTIVE', 'CLOSED'] as const;

export const loanSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userName: z.string(),
  kind: z.enum(LOAN_KINDS),
  amount: z.number(),
  issuedOn: ymd,
  /** Null = take as much as the pay allows each month. */
  monthlyRecovery: z.number().nullable(),
  /** The first payroll month it is recovered in. */
  startMonth: month,
  /** Months it is not recovered in (a pause). */
  skipMonths: z.array(month),
  note: z.string().nullable(),
  status: z.enum(LOAN_STATUSES),
  closedNote: z.string().nullable(),
  /** Recovered in finalized payrolls so far. */
  recovered: z.number(),
  outstanding: z.number(),
  /** Each recovery: month and amount. */
  recoveries: z.array(z.object({ month, amount: z.number() })),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
});
export type LoanDto = z.infer<typeof loanSchema>;

export const createLoanBodySchema = z
  .object({
    userId: objectId,
    kind: z.enum(LOAN_KINDS),
    amount: money,
    issuedOn: ymd,
    monthlyRecovery: money.nullable().default(null),
    startMonth: month,
    note: z.string().trim().max(200).nullable().default(null),
  })
  .refine((b) => b.monthlyRecovery === null || b.monthlyRecovery <= b.amount, {
    message: 'The monthly recovery is more than the amount',
    path: ['monthlyRecovery'],
  });
export type CreateLoanBodyDto = z.input<typeof createLoanBodySchema>;

export const updateLoanBodySchema = z.object({
  /** A number, or null to go back to "as much as the pay allows". */
  monthlyRecovery: money.nullable().optional(),
  skipMonths: z.array(month).max(24).optional(),
  /** Close it early (waived or paid back in cash), with why. */
  close: z.object({ note: z.string().trim().min(3).max(200) }).optional(),
});
export type UpdateLoanBodyDto = z.infer<typeof updateLoanBodySchema>;

export const loanParamsSchema = z.object({ id: objectId });
export const loansQuerySchema = z.object({
  userId: objectId.optional(),
  status: z.enum(LOAN_STATUSES).optional(),
});
