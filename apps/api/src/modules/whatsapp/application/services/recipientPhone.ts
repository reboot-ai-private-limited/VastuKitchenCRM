import { AppError } from '@/shared/errors/AppError.js';
import { formatRecipientE164 } from '@/shared/whatsapp/waAgentClient.js';

const E164_RE = /^\+[1-9]\d{6,14}$/;

/** A typed or stored number as the address a chat is kept under, or a 400. */
export function recipientPhone(input: string): string {
  let phone: string;
  try {
    phone = formatRecipientE164(input);
  } catch {
    phone = '';
  }
  if (!E164_RE.test(phone)) {
    throw AppError.badRequest(
      'Enter a valid phone number, including the country code for numbers outside India, Bhutan and Nepal.',
      { code: 'INVALID_PHONE' },
    );
  }
  return phone;
}
