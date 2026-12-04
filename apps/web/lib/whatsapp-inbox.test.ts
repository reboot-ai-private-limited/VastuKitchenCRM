import type { WhatsappMessageDto } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import { formatMessagePreview } from '@/components/whatsapp/message-bubble';
import { mergeWhatsappMessages } from './api/whatsapp';

function makeMsg(
  overrides: Partial<WhatsappMessageDto> & { id: string; timestamp: string },
): WhatsappMessageDto {
  return {
    conversationId: 'c1',
    direction: 'INBOUND',
    type: 'text',
    text: 'hello',
    status: 'delivered',
    providerMessageId: null,
    wamid: null,
    senderUserId: null,
    clientRequestId: null,
    errorCode: null,
    errorMessage: null,
    mediaAvailable: false,
    mediaMimeType: null,
    mediaFilename: null,
    templateName: null,
    createdAt: overrides.timestamp,
    ...overrides,
  };
}

describe('WhatsApp inbox web helpers (Step 5)', () => {
  it('merges older pages and live polls chronologically with no gaps or duplicates and freshest status', () => {
    const older = [
      makeMsg({ id: 'm1', timestamp: '2026-10-26T10:00:00.000Z', text: 'oldest' }),
      makeMsg({
        id: 'm2',
        timestamp: '2026-10-26T10:01:00.000Z',
        status: 'sent',
        direction: 'OUTBOUND',
      }),
    ];
    const latest = [
      makeMsg({
        id: 'm2',
        timestamp: '2026-10-26T10:01:00.000Z',
        status: 'read',
        direction: 'OUTBOUND',
      }),
      makeMsg({ id: 'm3', timestamp: '2026-10-26T10:02:00.000Z', text: 'newest' }),
    ];

    const merged = mergeWhatsappMessages(older, latest);
    expect(merged.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(merged[1]!.status).toBe('read');
  });

  it('renders labeled entries for unsupported media types with and without captions', () => {
    expect(formatMessagePreview('image', null)).toBe('[Image]');
    expect(formatMessagePreview('image', 'Kitchen layout')).toBe('[Image] Kitchen layout');
    expect(formatMessagePreview('document', null)).toBe('[Document]');
    expect(formatMessagePreview('audio', null)).toBe('[Audio]');
    expect(formatMessagePreview('sticker', null)).toBe('[Sticker]');
    expect(formatMessagePreview('unknown', null)).toBe('[Unsupported message]');
    expect(formatMessagePreview('text', 'Hello')).toBe('Hello');
  });
});
