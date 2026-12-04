import type { WhatsappTemplateDto } from '@vastu/contracts';

/** Fills `{{1}}` / `{{first_name}}` in the template body with what staff typed, for the preview. */
export function renderTemplatePreview(
  template: Pick<WhatsappTemplateDto, 'bodyText' | 'name'> &
    Partial<Pick<WhatsappTemplateDto, 'variables'>>,
  values: Record<string, string>,
): string {
  // WA AGENT does not return a template's wording, so show the values that were filled in.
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

export interface TemplateFormState {
  /** Slot ids still blank. */
  missing: string[];
  /** The template has an image/video/document header with no stored file, so a link is required. */
  needsHeaderLink: boolean;
  /** The template has a media header that can optionally be replaced by a link. */
  allowsHeaderLink: boolean;
  headerLinkInvalid: boolean;
  canSubmit: boolean;
}

export function templateFormState(
  template: WhatsappTemplateDto | null,
  values: Record<string, string>,
  headerLink: string,
): TemplateFormState {
  if (!template) {
    return {
      missing: [],
      needsHeaderLink: false,
      allowsHeaderLink: false,
      headerLinkInvalid: false,
      canSubmit: false,
    };
  }
  const missing = template.variables.filter((v) => !(values[v.id] ?? '').trim()).map((v) => v.id);
  const allowsHeaderLink = template.headerMedia !== null;
  const needsHeaderLink = allowsHeaderLink && !template.headerMedia?.hasStoredFile;
  const link = headerLink.trim();
  const headerLinkInvalid = link !== '' && !/^https:\/\/\S+$/i.test(link);
  const canSubmit = missing.length === 0 && !headerLinkInvalid && !(needsHeaderLink && link === '');
  return { missing, needsHeaderLink, allowsHeaderLink, headerLinkInvalid, canSubmit };
}

/**
 * What each field of a known template means. WA AGENT only returns slot numbers, so this is a
 * small local catalogue; templates not listed fall back to a generic label.
 */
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

/** Brochure templates are named `brochure_*` in WA AGENT; quotation (PDF) templates `proposal_*`. */
export const BROCHURE_TEMPLATE_PREFIX = 'brochure_';
export const PROPOSAL_TEMPLATE_PREFIX = 'proposal_';

/** By name only: a brochure may have an image header (a cover) or none. */
export const isBrochureTemplate = (t: Pick<WhatsappTemplateDto, 'name'>): boolean =>
  t.name.startsWith(BROCHURE_TEMPLATE_PREFIX);

export const isQuotationTemplate = (
  t: Pick<WhatsappTemplateDto, 'name' | 'headerMedia'>,
): boolean => t.headerMedia?.format === 'DOCUMENT' && t.name.startsWith(PROPOSAL_TEMPLATE_PREFIX);

/**
 * The send body's "attach the quotation PDF" part: the document template with its body slots filled
 * (`{{1}}` is the customer's first name unless typed) and any button slots sent empty.
 */
export function quotationAttachment(
  template: Pick<WhatsappTemplateDto, 'id' | 'variables'>,
  values: Record<string, string>,
  firstName: string,
): { attachPdf: true; template: { id: string; variables: Record<string, string> } } {
  const variables: Record<string, string> = {};
  for (const v of template.variables) {
    variables[v.id] = v.id.startsWith('button.')
      ? ''
      : (values[v.id] ?? (v.id === 'body.1' ? firstName : '')).trim();
  }
  return { attachPdf: true, template: { id: template.id, variables } };
}
