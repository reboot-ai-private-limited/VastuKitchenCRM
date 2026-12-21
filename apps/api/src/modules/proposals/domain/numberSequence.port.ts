import type { ProposalKind } from '@vastu/contracts';

export interface NumberSequencePort {
  /**
   * The next value of the sequence for `year` and `kind` (1, 2, 3 …). Brochures and proposals count
   * separately. Atomic: never hands out a number twice.
   */
  next(year: number, kind: ProposalKind): Promise<number>;
  /**
   * The next proposal of one customer (one lead). `base` is their name part, fixed at their first
   * proposal: `RAHUL`, or `RAHUL-1` for the second customer called Rahul. `seq` counts from 1.
   */
  nextForCustomer(leadId: string, slug: string): Promise<{ base: string; seq: number }>;
}
