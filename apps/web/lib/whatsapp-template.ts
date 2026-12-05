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

/** Brochure templates are named `brochure_*` in WA AGENT. Proposal templates come from the server's env ids. */
export const BROCHURE_TEMPLATE_PREFIX = 'brochure_';

/** By name only: a brochure may have an image header (a cover) or none. */
export const isBrochureTemplate = (t: Pick<WhatsappTemplateDto, 'name'>): boolean =>
  t.name.startsWith(BROCHURE_TEMPLATE_PREFIX);
