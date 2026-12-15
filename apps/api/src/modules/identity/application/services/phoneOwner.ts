import { AppError } from '@/shared/errors/AppError.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';

export type PhoneOwnerKind = 'DRAFT' | 'STAFF' | 'CUSTOMER';

export interface PhoneOwner {
  id: string;
  name: string;
  kind: PhoneOwnerKind;
  /** The number is one of their extra numbers, not their main one. */
  extraNumber: boolean;
}

const KIND_WORD: Record<PhoneOwnerKind, string> = { DRAFT: 'an unfinished onboarding', STAFF: 'employee', CUSTOMER: 'customer' };

/** Who holds `phone` (main or extra number), or null when it is free. `exceptId` is the person asking. */
export async function findPhoneOwner(users: UserRepositoryPort, phone: string, exceptId?: string): Promise<PhoneOwner | null> {
  const u = await users.findByPhone(phone);
  if (!u || u.id === exceptId) return null;
  const kind: PhoneOwnerKind = u.onboarding === 'DRAFT' ? 'DRAFT' : u.role === 'CUSTOMER' ? 'CUSTOMER' : 'STAFF';
  return { id: u.id, name: u.name, kind, extraNumber: u.phone !== phone };
}

/** The 409 for a number somebody has, naming who (the owner rides along for the screen to act on). */
export function phoneTakenError(owner: PhoneOwner): AppError {
  const who = owner.kind === 'DRAFT' ? `${KIND_WORD.DRAFT} for ${owner.name}` : `${KIND_WORD[owner.kind]} ${owner.name}`;
  return AppError.conflict(`This number belongs to ${who}${owner.extraNumber ? ' (as an extra number)' : ''}.`, { owner });
}
