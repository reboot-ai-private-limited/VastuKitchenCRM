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
