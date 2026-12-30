import type { WhatsappTemplateDto } from './whatsapp.js';

/** The sender fills every dynamic button with the same token. Only allow a CRM link. */
export function supportsTrackedBrochure(t: WhatsappTemplateDto): boolean {
  const slots = t.variables.filter((v) => v.id.startsWith('button.'));
  return (
    t.status.toUpperCase() === 'APPROVED' &&
    t.headerMedia?.format === 'IMAGE' &&
    !!t.bodyText?.trim() &&
    slots.length === 1 &&
    t.buttons.some(
      (b) =>
        b.type.toUpperCase() === 'URL' &&
        slots[0]?.id === `button.${b.index}.1` &&
        b.url === 'https://crm.vaastukitchen.com/p/{{1}}',
    )
  );
}

export const brochureLinkFields = [
  'Website',
  'YouTube',
  'Instagram',
  'Facebook',
  'WhatsApp',
  'LinkedIn',
  'Pinterest',
  'X',
  'Google Maps',
  'Other link',
] as const;
export type BrochureLinks = Partial<Record<(typeof brochureLinkFields)[number], string>>;

export function readBrochureLinks(raw: string | null): BrochureLinks {
  if (!raw) return {};
  const data = JSON.parse(raw);
  const links: BrochureLinks = {};
  for (const field of brochureLinkFields) {
    if (typeof data?.[field] === 'string') links[field] = data[field];
  }
  return links;
}

export function prepareBrochureLinks(message: string, links: BrochureLinks) {
  const saved: BrochureLinks = {};
  const lines: string[] = [];
  for (const field of brochureLinkFields) {
    const value = links[field]?.trim();
    if (!value) continue;
    try {
      const url = new URL(/^https:\/\//i.test(value) ? value : 'https://' + value);
      if (
        !url.hostname.includes('.') ||
        url.username ||
        url.password ||
        /[\s\\<>"']/.test(value) ||
        /^(?!https:\/\/)[a-z][\w+.-]*:/i.test(value)
      )
        throw new Error();
      saved[field] = url.href;
      lines.push(field + ' — ' + url.href);
    } catch {
      return {
        saved,
        notes: message.trim(),
        error: 'Enter a valid HTTPS address for ' + field + '.',
      };
    }
  }
  const notes = [message.trim(), lines.join('\n')].filter(Boolean).join('\n\n');
  return {
    saved,
    notes,
    error:
      notes.length > 2000
        ? 'Shorten the message or links by ' + (notes.length - 2000) + ' characters.'
        : '',
  };
}
