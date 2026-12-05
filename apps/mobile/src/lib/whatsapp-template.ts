import type { WhatsappTemplateDto } from '@vastu/contracts';

/** Brochure templates are named `brochure_*` in WA AGENT; quotation (PDF) templates `proposal_*`. */
export const BROCHURE_TEMPLATE_PREFIX = 'brochure_';
const PROPOSAL_PREFIX = 'proposal_';

export const isBrochureTemplate = (t: Pick<WhatsappTemplateDto, 'name'>): boolean =>
  t.name.startsWith(BROCHURE_TEMPLATE_PREFIX);

/** Human-readable brochure title matching web's brochure card picker. */
export const brochureTitle = (t: Pick<WhatsappTemplateDto, 'name'>): string =>
  t.name.replace(/^brochure[_-]?/, '').replace(/[_-]+/g, ' ').trim() || t.name;

export const isQuotationTemplate = (
  t: Pick<WhatsappTemplateDto, 'name' | 'headerMedia'>,
): boolean => t.headerMedia?.format === 'DOCUMENT' && t.name.startsWith(PROPOSAL_PREFIX);

/** Slots staff fill in by hand. `button.*` slots are set by the server to the proposal's link code. */
export const fillableSlots = (t: Pick<WhatsappTemplateDto, 'variables'>) =>
  t.variables.filter((v) => !v.id.startsWith('button.'));

const KNOWN_FIELD_LABELS: Record<string, Record<string, string>> = {
  proposal_share: {
    'body.1': 'Customer first name',
    'body.2': 'Proposal number',
    'body.3': 'Company name',
    'button.0.1': 'Proposal link code',
  },
};

const titleCase = (token: string) =>
  token
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());

/** A friendly label for a slot id such as `body.1` or `button.0.1`. */
export function slotLabel(id: string, templateName?: string): string {
  const known = templateName ? KNOWN_FIELD_LABELS[templateName]?.[id] : undefined;
  if (known) return known;
  const [part, ...rest] = id.split('.');
  const token = rest[rest.length - 1] ?? '';
  const numeric = /^[0-9]+$/.test(token);
  if (part === 'body') return numeric ? `Value for {{${token}}}` : titleCase(token);
  if (part === 'header') return rest[0] === 'location' ? 'Header location (JSON)' : 'Header text';
  if (part === 'button') return `Button ${Number(rest[0]) + 1} link value`;
  if (part === 'code') return 'Code';
  return id;
}

/** Fills `{{1}}` / `{{name}}` in the template body with what staff typed, for the preview. */
export function renderTemplatePreview(
  template: Pick<WhatsappTemplateDto, 'bodyText' | 'name'> &
    Partial<Pick<WhatsappTemplateDto, 'variables'>>,
  values: Record<string, string>,
): string {
  if (!template.bodyText) {
    const filled = (template.variables ?? [])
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

export interface PreviewPart {
  text: string;
  /** False for a `{{n}}` nobody has filled yet: shown as a highlighted placeholder. */
  filled: boolean;
}

/**
 * Splits approved template text into plain and filled/unfilled pieces so the preview can highlight
 * what is still missing. `prefix` is the slot component (`body`, `header`).
 */
export function previewParts(
  text: string,
  values: Record<string, string>,
  prefix: 'body' | 'header' = 'body',
): PreviewPart[] {
  const parts: PreviewPart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at), filled: true });
    const v = values[`${prefix}.${m[1]}`]?.trim();
    parts.push({ text: v ? v : m[0], filled: !!v });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), filled: true });
  return parts;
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
