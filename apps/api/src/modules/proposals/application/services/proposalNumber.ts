import type { ProposalKind } from '@vastu/contracts';
import type { LeadInfo } from '../../domain/leadsGateway.port.js';
import type { NumberSequencePort } from '../../domain/numberSequence.port.js';
import { customerSlug, sequenceLetters } from '../../domain/proposal.entity.js';

/** `VK-PR-RAHUL-A` for a proposal, `VK-BR-2026-0001` for a brochure. */
export async function nextNumber(
  numbers: NumberSequencePort,
  kind: ProposalKind,
  lead: Pick<LeadInfo, 'id' | 'name'>,
  now: Date,
): Promise<string> {
  if (kind === 'FILES') {
    const { base, seq } = await numbers.nextForCustomer(lead.id, customerSlug(lead.name));
    return `VK-PR-${base}-${sequenceLetters(seq)}`;
  }
  const year = now.getFullYear();
  return `VK-BR-${year}-${String(await numbers.next(year, kind)).padStart(4, '0')}`;
}
