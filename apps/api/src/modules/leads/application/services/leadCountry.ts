import { PHONE_COUNTRIES } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';

/** A lead's country must be on the Admin's list (archived ones are fine: records hold them). */
export function assertKnownCountry(code: string | undefined): void {
  if (code !== undefined && !PHONE_COUNTRIES.some((c) => c.code === code))
    throw AppError.badRequest('Choose a country from the list.', [
      { path: ['country'], message: 'Not on the countries list' },
    ]);
}
