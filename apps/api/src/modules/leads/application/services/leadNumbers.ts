import { AppError } from '@/shared/errors/AppError.js';
import type { Lead } from '../../domain/lead.entity.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';

type Numbered = Pick<Lead, 'phone' | 'altPhone' | 'otherPhones'>;

export const leadNumbers = (l: Numbered): string[] => [
  ...(l.phone ? [l.phone] : []),
  ...(l.altPhone ? [l.altPhone] : []),
  ...(l.otherPhones ?? []).map((p) => p.phone),
];

/** The numbers `next` has that `current` did not; refuses one listed twice on the same lead. */
export function addedNumbers(current: Numbered, next: Numbered): string[] {
  const before = leadNumbers(current);
  const after = leadNumbers(next);
  const added = [...new Set(after.filter((n) => !before.includes(n)))];
  const repeated = after.find((n, i) => after.indexOf(n) !== i && !hadTwice(before, n));
  if (repeated) throw AppError.badRequest(`${repeated} is listed more than once on this lead.`);
  return added;
}

const hadTwice = (list: string[], n: string) => list.indexOf(n) !== list.lastIndexOf(n);

/** A number belongs to one lead only: that is what says whose a WhatsApp chat is. */
export async function assertNumbersFree(
  leads: LeadRepositoryPort,
  numbers: string[],
  exceptId?: string,
): Promise<void> {
  const clash = (await leads.findByPhones(numbers)).find((l) => l.id !== exceptId);
  if (clash) {
    throw AppError.conflict('A lead with this phone number already exists.', {
      existingLeadId: clash.id,
    });
  }
}
