import type { WhatsappTemplateDto } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import { mediaErrorText } from '@/components/whatsapp/media-attachment';
import { formatMessagePreview } from '@/components/whatsapp/message-bubble';
import {
  WHATSAPP_CONVERSATIONS_POLL_MS,
  WHATSAPP_LIVE_SAFETY_POLL_MS,
  pollInterval,
  queryKeysForStreamEvent,
} from './api/whatsapp';
import { ApiError } from './api/client';
import { parseStreamEvent, streamBackoffMs } from './whatsapp-stream';
import { renderTemplatePreview, slotLabel, templateFormState } from './whatsapp-template';

const greeting: WhatsappTemplateDto = {
  id: 't1',
  name: 'greeting',
  language: 'en',
  category: 'UTILITY',
  status: 'APPROVED',
  bodyText: 'Hi {{1}}, order {{2}} shipped.',
  headerText: null,
  footerText: null,
  buttons: [],
  variables: [
    { id: 'body.1', component: 'body', token: '1' },
    { id: 'body.2', component: 'body', token: '2' },
  ],
  headerMedia: null,
};

describe('live stream helpers', () => {
  it('a message event refreshes the list and that conversation; a read event only the list', () => {
    expect(queryKeysForStreamEvent({ type: 'message.created', conversationId: 'c1' })).toEqual([
      ['whatsapp', 'conversations'],
      ['whatsapp', 'messages', 'c1'],
    ]);
    expect(queryKeysForStreamEvent({ type: 'message.status', conversationId: 'c1' })).toHaveLength(2);
    expect(queryKeysForStreamEvent({ type: 'read.updated', conversationId: 'c1' })).toEqual([
      ['whatsapp', 'conversations'],
    ]);
    expect(queryKeysForStreamEvent({ type: 'conversation.updated', conversationId: 'c1' })).toEqual([
      ['whatsapp', 'conversations'],
    ]);
  });

  it('polls fast while disconnected and only as a slow safety net while live', () => {
    expect(pollInterval(false, WHATSAPP_CONVERSATIONS_POLL_MS)).toBe(5_000);
    expect(pollInterval(true, WHATSAPP_CONVERSATIONS_POLL_MS)).toBe(WHATSAPP_LIVE_SAFETY_POLL_MS);
  });

  it('backs off 1s, 2s, 4s ... capped at 30s', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(streamBackoffMs)).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000,
    ]);
  });

  it('parses only well-formed stream events', () => {
    expect(parseStreamEvent('{"type":"message.created","conversationId":"c1","messageId":"m1"}')).toEqual({
      type: 'message.created',
      conversationId: 'c1',
      messageId: 'm1',
    });
    expect(parseStreamEvent('{"type":"nope","conversationId":"c1"}')).toBeNull();
    expect(parseStreamEvent('{"type":"message.created"}')).toBeNull();
    expect(parseStreamEvent('not json')).toBeNull();
  });
});

describe('template form', () => {
  it('renders the preview with typed values and leaves blanks visible', () => {
    expect(renderTemplatePreview(greeting, { 'body.1': 'Anita' })).toBe(
      'Hi Anita, order {{2}} shipped.',
    );
    expect(renderTemplatePreview({ bodyText: null, name: 'x' }, {})).toBe('Template: x');
  });

  it('blocks submit until every slot is filled', () => {
    expect(templateFormState(greeting, { 'body.1': 'A' }, '').canSubmit).toBe(false);
    expect(templateFormState(greeting, { 'body.1': 'A', 'body.2': '  ' }, '').missing).toEqual([
      'body.2',
    ]);
    expect(templateFormState(greeting, { 'body.1': 'A', 'body.2': 'B' }, '').canSubmit).toBe(true);
    expect(templateFormState(null, {}, '').canSubmit).toBe(false);
  });

  it('requires a header link only for a media template with no stored file, and it must be https', () => {
    const noFile = { ...greeting, variables: [], headerMedia: { format: 'DOCUMENT' as const, hasStoredFile: false, hasPreview: false, sampleUrl: null } };
    expect(templateFormState(noFile, {}, '').canSubmit).toBe(false);
    expect(templateFormState(noFile, {}, 'http://x.com/a.pdf').headerLinkInvalid).toBe(true);
    expect(templateFormState(noFile, {}, 'https://x.com/a.pdf').canSubmit).toBe(true);

    const stored = { ...noFile, headerMedia: { format: 'DOCUMENT' as const, hasStoredFile: true, hasPreview: false, sampleUrl: null } };
    expect(templateFormState(stored, {}, '').canSubmit).toBe(true);
    expect(templateFormState(stored, {}, '').allowsHeaderLink).toBe(true);
    expect(templateFormState(greeting, { 'body.1': 'A', 'body.2': 'B' }, '').allowsHeaderLink).toBe(false);
  });

  it('labels slots for staff', () => {
    expect(slotLabel('body.1')).toBe('Value for {{1}}');
    expect(slotLabel('body.first_name')).toBe('First name');
    expect(slotLabel('body.1', 'proposal_share')).toBe('Customer first name');
    expect(slotLabel('body.3', 'proposal_share')).toBe('Company name');
    expect(slotLabel('body.1', 'some_other')).toBe('Value for {{1}}');
    expect(slotLabel('button.0.1')).toBe('Button 1 link value');
    expect(slotLabel('header.1')).toBe('Header text');
  });
});

describe('message display', () => {
  it('labels templates and explains unavailable media', () => {
    expect(formatMessagePreview('template', null)).toBe('[Template]');
    expect(mediaErrorText(new ApiError(410, 'NOT_FOUND', 'gone'))).toMatch(/no longer available/);
    expect(mediaErrorText(new ApiError(413, 'VALIDATION_FAILED', 'big'))).toMatch(/too large/);
    expect(mediaErrorText(new ApiError(503, 'SERVICE_UNAVAILABLE', 'x'))).toMatch(/reconnected/);
    expect(mediaErrorText(new Error('boom'))).toBe('The attachment could not be loaded.');
  });
});

describe('open chat links', () => {
  it('opens the thread when one exists, otherwise starts a chat for the phone', async () => {
    const { openChatHref } = await import('@/components/whatsapp/open-chat-button');
    expect(openChatHref('+91 98765 43210', 'c1')).toBe('/whatsapp?conversation=c1');
    expect(openChatHref('+91 98765 43210', null)).toBe('/whatsapp?phone=%2B91%2098765%2043210');
  });
});

describe('untrusted attachment safety', () => {
  it('re-types risky blobs to an opaque type and keeps allowlisted ones', async () => {
    const { toSafeBlob, isRenderableBlob } = await import('./whatsapp-media');
    for (const risky of ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'text/xml', '']) {
      const out = toSafeBlob(new Blob(['<script>alert(1)</script>'], { type: risky }));
      expect(out.type).toBe('application/octet-stream');
      expect(isRenderableBlob(out)).toBe(false);
    }
    for (const ok of ['image/jpeg', 'image/png', 'audio/ogg', 'video/mp4', 'application/pdf']) {
      const out = toSafeBlob(new Blob(['x'], { type: ok }));
      expect(out.type).toBe(ok);
      expect(isRenderableBlob(out)).toBe(true);
    }
    // Parameters are ignored when matching, and an uppercase type is normalised.
    expect(toSafeBlob(new Blob(['x'], { type: 'audio/ogg; codecs=opus' })).type).toBe('audio/ogg');
  });
});

describe('preview when the provider gives no body text', () => {
  it('lists the filled values instead of only the template name', () => {
    expect(renderTemplatePreview({ ...greeting, bodyText: null }, { 'body.1': 'Anita', 'body.2': 'SR-1' })).toBe(
      'greeting: Anita · SR-1',
    );
    expect(renderTemplatePreview({ ...greeting, bodyText: null }, {})).toBe('Template: greeting');
  });
});

describe('chat day separators', () => {
  it('labels today, yesterday, this week and older days', async () => {
    const { dayLabel } = await import('@/components/whatsapp/message-bubble');
    const now = new Date(2026, 9, 28, 15, 0); // 28 Oct 2026, a Wednesday
    expect(dayLabel(new Date(2026, 9, 28, 1, 0).toISOString(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 9, 27, 23, 0).toISOString(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 9, 24, 9, 0).toISOString(), now)).toMatch(/Saturday/i);
    expect(dayLabel(new Date(2026, 8, 1, 9, 0).toISOString(), now)).toMatch(/2026/);
  });

  it('starts a new day only when the calendar date changes', async () => {
    const { isNewDay } = await import('@/components/whatsapp/message-bubble');
    expect(isNewDay(null, new Date(2026, 9, 28, 1).toISOString())).toBe(true);
    expect(isNewDay(new Date(2026, 9, 28, 1).toISOString(), new Date(2026, 9, 28, 23).toISOString())).toBe(false);
    expect(isNewDay(new Date(2026, 9, 28, 23).toISOString(), new Date(2026, 9, 29, 0, 5).toISOString())).toBe(true);
  });
});

describe('start chat from a lead', () => {
  it('carries the lead name into the new-chat link, but not when a thread already exists', async () => {
    const { openChatHref } = await import('@/components/whatsapp/open-chat-button');
    expect(openChatHref('9876543210', null, 'Anita Rao')).toBe(
      '/whatsapp?phone=9876543210&name=Anita%20Rao',
    );
    expect(openChatHref('9876543210', null, '  ')).toBe('/whatsapp?phone=9876543210');
    expect(openChatHref('9876543210', null)).toBe('/whatsapp?phone=9876543210');
    expect(openChatHref('9876543210', 'c1', 'Anita')).toBe('/whatsapp?conversation=c1');
  });
});

describe('chat avatar like WhatsApp', () => {
  it('shows the first letter of a saved name and nothing for a bare number', async () => {
    const { avatarInitial } = await import('@/components/whatsapp/message-bubble');
    expect(avatarInitial('Anita Rao')).toBe('A');
    expect(avatarInitial('  ravi')).toBe('R');
    expect(avatarInitial('Ékta')).toBe('É');
    expect(avatarInitial(null)).toBeNull();
    expect(avatarInitial('   ')).toBeNull();
    expect(avatarInitial('+91 98765 43210')).toBeNull();
    expect(avatarInitial('9876543210')).toBeNull();
  });

  it('formats the chat-list time like WhatsApp', async () => {
    const { listTimeLabel } = await import('@/components/whatsapp/message-bubble');
    const now = new Date(2026, 9, 28, 15, 0);
    expect(listTimeLabel(new Date(2026, 9, 27, 9, 0).toISOString(), now)).toBe('Yesterday');
    expect(listTimeLabel(new Date(2026, 8, 1, 9, 0).toISOString(), now)).toMatch(/2026/);
  });
});
