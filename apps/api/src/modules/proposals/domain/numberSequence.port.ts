import type { ProposalKind } from '@vastu/contracts';

export interface NumberSequencePort {
  /**
   * The next value of the sequence for `year` and `kind` (1, 2, 3 …). Brochures and proposals count
   * separately. Atomic: never hands out a number twice.
   */
  next(year: number, kind: ProposalKind): Promise<number>;
}
