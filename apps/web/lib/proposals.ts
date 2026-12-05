import type { ProposalDto } from '@vastu/contracts';

/** Draft → Sent → Seen. ("No action" needs the lead's status, which the list does not carry; the dashboard has it.) */
export type ProposalChip = { label: string; tone: 'neutral' | 'info' | 'accent' };
export function proposalChip(p: Pick<ProposalDto, 'status' | 'firstSeenAt'>): ProposalChip {
  if (p.status === 'DRAFT') return { label: 'Draft', tone: 'neutral' };
  if (p.firstSeenAt) return { label: 'Seen', tone: 'accent' };
  return { label: 'Sent', tone: 'info' };
}

/**
 * The approved `proposal_share` template, as the customer reads it (the proposal link arrives as the
 * button under it). Keep in step with the template in WA AGENT: changing the wording there means a
 * new approval.
 */
export const proposalMessagePreview = (firstName: string, number: string): string =>
  `Hello ${firstName}, your proposal ${number} from [your company] is ready to view. Tap the button below to open it.`;

/** The slots both proposal templates share: {{1}} first name, {{2}} proposal number, {{3}} company. */
export const proposalTemplateValues = (
  firstName: string,
  number: string,
  companyName: string,
): Record<string, string> => ({
  'body.1': firstName,
  'body.2': number,
  ...(companyName ? { 'body.3': companyName } : {}),
});

export const SEND_MESSAGE_FROZEN =
  'This freezes the proposal. To change prices you will duplicate it.';
