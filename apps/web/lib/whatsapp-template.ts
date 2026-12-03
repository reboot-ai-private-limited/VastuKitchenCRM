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
    return filled.length > 0 ? `${template.name}: ${filled.join(' · ')}` : `Template: ${template.name}`;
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
  const canSubmit =
    missing.length === 0 && !headerLinkInvalid && !(needsHeaderLink && link === '');
  return { missing, needsHeaderLink, allowsHeaderLink, headerLinkInvalid, canSubmit };
}

/** A friendly label for a slot id such as `body.1` or `button.0.1`. */
export function slotLabel(id: string): string {
  const [part, ...rest] = id.split('.');
  if (part === 'body') return `Body field ${rest.join('.')}`;
  if (part === 'header') return rest[0] === 'location' ? 'Header location (JSON)' : 'Header text';
  if (part === 'button') return `Button ${Number(rest[0]) + 1} link value`;
  if (part === 'code') return 'Code';
  return id;
}
