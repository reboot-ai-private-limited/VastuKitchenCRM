import type { LeadActivityDto } from './leads.js';
import type { PaginatedDto } from './pagination.js';
import type { ProposalDto } from './proposals.js';

export async function leadProposalPages(
  load: (page: number) => Promise<PaginatedDto<ProposalDto>>,
) {
  const first = await load(1);
  const items = [...first.items];
  for (let page = 2; page <= first.totalPages; page++) {
    items.push(...(await load(page)).items);
  }
  return { ...first, items };
}

export function sentBrochure(a: LeadActivityDto, items: ProposalDto[]) {
  if (a.type !== 'PROPOSAL_SENT' || a.data.kind !== 'BROCHURE') return;
  return items.find(
    (p) => p.kind === 'BROCHURE' && p.status === 'SENT' && p.number === a.data.number,
  );
}

export function brochureEngagement(p: ProposalDto, age: (date: string) => string) {
  if (!p.seenCount) return 'Not opened yet';
  const parts = [p.seenCount === 1 ? 'Opened once' : 'Opened ' + p.seenCount + ' times'];
  const seconds = p.activeSeconds;
  if (seconds != null)
    parts.push('Estimated active time ' + Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's');
  const last = p.lastSeenAt ?? p.firstSeenAt;
  if (last) parts.push('Last opened ' + age(last));
  return parts.join(' · ');
}

export const staffPreviewHash = '#staff-preview';
