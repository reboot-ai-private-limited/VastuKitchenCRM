import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WhatsappMessageDto } from '@vastu/contracts';
import { bubbleText, chatOrder, newDay, previewText, seesTeamChats } from './whatsapp-helpers';

const msg = (id: string, timestamp: string, over: Partial<WhatsappMessageDto> = {}): WhatsappMessageDto =>
  ({ id, timestamp, type: 'text', text: id, ...over }) as WhatsappMessageDto;

test('previewText names media and keeps a caption', () => {
  assert.equal(previewText('text', ' hi '), 'hi');
  assert.equal(previewText(null, null), 'No messages yet');
  assert.equal(previewText('image', null), '[Image]');
  assert.equal(previewText('document', 'Quote'), '[Document] Quote');
});

test('bubbleText shows a template by its text or name', () => {
  assert.equal(bubbleText(msg('a', 't', { type: 'template', text: 'Hello Ria' })), 'Hello Ria');
  assert.equal(bubbleText(msg('a', 't', { type: 'template', text: null, templateName: 'proposal_share' })), 'Template: proposal_share');
});

test('chatOrder puts the oldest first and drops repeats', () => {
  const out = chatOrder([
    [msg('3', '2026-12-22T10:03:00Z'), msg('2', '2026-12-22T10:02:00Z')],
    [msg('2', '2026-12-22T10:02:00Z'), msg('1', '2026-12-22T10:01:00Z')],
  ]);
  assert.deepEqual(out.map((m) => m.id), ['1', '2', '3']);
});

test('newDay uses the business day (IST)', () => {
  assert.equal(newDay(undefined, '2026-12-22T10:00:00Z'), true);
  assert.equal(newDay('2026-12-22T10:00:00Z', '2026-12-22T11:00:00Z'), false);
  // 18:45 UTC is already the next day in India.
  assert.equal(newDay('2026-12-22T10:00:00Z', '2026-12-22T19:00:00Z'), true);
});

test('only the Admin and the Sales lead see the team chats', () => {
  assert.equal(seesTeamChats('ADMIN', false), true);
  assert.equal(seesTeamChats('SALES', true), true);
  assert.equal(seesTeamChats('SALES', false), false);
  assert.equal(seesTeamChats('DESIGNER', true), false);
});
