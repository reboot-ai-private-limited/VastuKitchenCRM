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

export function brochureTemplateIssue(templates: WhatsappTemplateDto[]) {
  const common = templates.find(t => t.name === 'brochure_common');
  if (!common || common.status.toUpperCase() !== 'APPROVED')
    return 'brochure_common is missing from the approved templates. Check the connected WA Agent account and template approval.';
  if (common.headerMedia?.format !== 'IMAGE') return 'brochure_common needs an image header in WA Agent.';
  if (!common.bodyText?.trim()) return 'WA Agent returned no message text for brochure_common.';
  return 'brochure_common needs one dynamic URL button pointing to https://crm.vaastukitchen.com/p/{{1}}';
}

// A tracked brochure supplies the header through headerMediaLink, never a text slot.
export function brochureMessageSlots(template: WhatsappTemplateDto | null) {
  return (template?.variables ?? []).filter((v) => !v.id.startsWith('header.'));
}

// A saved or manually selected template takes precedence over automatic selection.
export function brochureTemplateSelection(templates: WhatsappTemplateDto[], selectedId: string) {
  const eligible = templates.filter(supportsTrackedBrochure);
  const selected = selectedId
    ? eligible.find((t) => t.id === selectedId)
    : eligible.find((t) => t.name === 'brochure_common') ??
      (eligible.length === 1 ? eligible[0] : undefined);
  return { eligible, selected };
}

// Brochure templates conventionally greet the recipient first. Keep the suggested
// second value editable and leave unrelated templates (e.g. proposal numbers) alone.
export function brochureDescriptionDefault(
  template: Pick<WhatsappTemplateDto, 'name' | 'variables'> | null,
  description: string,
): string | undefined {
  if (
    !template?.name.toLowerCase().startsWith('brochure_') ||
    !template.variables.some((v) => v.id === 'body.2')
  )
    return undefined;
  return description.trim().replace(/\s+/g, ' ');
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
