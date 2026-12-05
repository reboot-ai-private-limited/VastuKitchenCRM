import type { WhatsappTemplateDto } from '@vastu/contracts';
import { request } from '@/lib/api/client';

/** Approved WhatsApp templates (brochures, quotation documents). Needs the WhatsApp section. */
export const listWhatsappTemplates = (signal?: AbortSignal) =>
  request<WhatsappTemplateDto[]>('GET', '/whatsapp/templates', undefined, { signal });
