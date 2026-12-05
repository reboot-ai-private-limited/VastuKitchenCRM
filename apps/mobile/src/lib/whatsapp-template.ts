import type { WhatsappTemplateDto } from '@vastu/contracts';

/** Brochure templates are named `brochure_*` in WA AGENT; quotation (PDF) templates `proposal_*`. */
const BROCHURE_PREFIX = 'brochure_';
const PROPOSAL_PREFIX = 'proposal_';

export const isBrochureTemplate = (t: Pick<WhatsappTemplateDto, 'name'>): boolean =>
  t.name.startsWith(BROCHURE_PREFIX);

export const isQuotationTemplate = (
  t: Pick<WhatsappTemplateDto, 'name' | 'headerMedia'>,
): boolean => t.headerMedia?.format === 'DOCUMENT' && t.name.startsWith(PROPOSAL_PREFIX);

/** Slots staff fill in by hand. `button.*` slots are set by the server to the proposal's link code. */
export const fillableSlots = (t: Pick<WhatsappTemplateDto, 'variables'>) =>
  t.variables.filter((v) => !v.id.startsWith('button.'));

const titleCase = (token: string) =>
  token
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());

/** A friendly label for a slot id such as `body.1`. */
export function slotLabel(id: string): string {
  if (id === 'body.1') return 'Customer first name';
  const [part, ...rest] = id.split('.');
  const token = rest[rest.length - 1] ?? '';
  if (part === 'body') return /^[0-9]+$/.test(token) ? `Value for {{${token}}}` : titleCase(token);
  if (part === 'header') return 'Header text';
  return id;
}

/** Fills `{{1}}` / `{{name}}` in the template body with what staff typed, for the preview. */
export function renderTemplatePreview(
  template: Pick<WhatsappTemplateDto, 'bodyText' | 'name' | 'variables'>,
  values: Record<string, string>,
): string {
  if (!template.bodyText) {
    const filled = template.variables
      .filter((v) => v.component === 'body')
      .map((v) => values[v.id]?.trim())
      .filter(Boolean);
    return filled.length > 0
      ? `${template.name}: ${filled.join(' · ')}`
      : `Template: ${template.name}`;
  }
  return template.bodyText.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, token: string) => {
    const v = values[`body.${token}`]?.trim();
    return v ? v : whole;
  });
}

/** What is still missing before a template can be sent. */
export function templateFormState(
  template: WhatsappTemplateDto | null,
  values: Record<string, string>,
  headerLink: string,
) {
  if (!template) return { canSubmit: true, needsHeaderLink: false, headerLinkInvalid: false };
  const missing = fillableSlots(template).filter((v) => !(values[v.id] ?? '').trim());
  // A media header with no stored file needs a public https link (a brochure's cover image).
  const needsHeaderLink =
    template.headerMedia !== null &&
    template.headerMedia.format !== 'DOCUMENT' &&
    !template.headerMedia.hasStoredFile;
  const link = headerLink.trim();
  const headerLinkInvalid = link !== '' && !/^https:\/\/\S+$/i.test(link);
  return {
    needsHeaderLink,
    headerLinkInvalid,
    canSubmit: missing.length === 0 && !headerLinkInvalid && !(needsHeaderLink && link === ''),
  };
}

/** The send body's `template` part. `body.1` defaults to the customer's first name. */
export function templatePayload(
  template: Pick<WhatsappTemplateDto, 'id' | 'variables'>,
  values: Record<string, string>,
  firstName: string,
  headerLink: string,
): { id: string; variables: Record<string, string>; headerMediaLink?: string } {
  const variables: Record<string, string> = {};
  for (const v of template.variables) {
    variables[v.id] = v.id.startsWith('button.')
      ? ''
      : (values[v.id] ?? (v.id === 'body.1' ? firstName : '')).trim();
  }
  const link = headerLink.trim();
  return { id: template.id, variables, ...(link ? { headerMediaLink: link } : {}) };
}
