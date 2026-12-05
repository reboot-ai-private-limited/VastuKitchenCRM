import type { WhatsappTemplateDto } from '@vastu/contracts';
import type { ImageSource } from 'expo-image';
import { ensureAccessToken, request } from '@/lib/api/client';
import { API_URL } from '@/lib/config';

/** Approved WhatsApp templates (brochures, quotation documents). Needs the WhatsApp section. */
export const listWhatsappTemplates = (signal?: AbortSignal) =>
  request<WhatsappTemplateDto[]>('GET', '/whatsapp/templates', undefined, { signal });

/** Authenticated image source for `GET /whatsapp/templates/:id/header` (stored cover preview). */
export async function getTemplateHeaderImageSource(templateId: string): Promise<ImageSource | null> {
  if (!API_URL) return null;
  const token = await ensureAccessToken();
  if (!token) return null;
  return {
    uri: `${API_URL}/whatsapp/templates/${encodeURIComponent(templateId)}/header`,
    headers: {
      'X-Client': 'mobile',
      Authorization: `Bearer ${token}`,
    },
  };
}
