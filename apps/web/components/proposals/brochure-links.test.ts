import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareBrochureLinks, readBrochureLinks } from '@vastu/contracts';
import { brochureParts } from './brochure-content';

test('blank links preserve existing messages and do not add labels', () => {
  assert.deepEqual(prepareBrochureLinks(' Hello ', { Instagram: ' ' }), {
    notes: 'Hello',
    saved: {},
    error: '',
  });
});

test('saved links are reusable without copying customer text and render as clickable URLs', () => {
  const first = prepareBrochureLinks('Customer one', {
    YouTube: 'https://youtu.be/demo?t=123',
    Website: 'example.org',
  });
  const saved = readBrochureLinks(JSON.stringify(first.saved));
  const next = prepareBrochureLinks('Customer two', saved);
  assert.equal(
    next.notes,
    'Customer two\n\nWebsite — https://example.org/\nYouTube — https://youtu.be/demo?t=123',
  );
  assert.deepEqual(
    brochureParts(next.notes)
      .map((p) => p.href)
      .filter(Boolean),
    ['https://example.org/', 'https://youtu.be/demo?t=123'],
  );
  assert.equal(
    prepareBrochureLinks('', { ...saved, Website: '' }).notes,
    'YouTube — https://youtu.be/demo?t=123',
  );
});

test('credentials, unsafe schemes, malformed and oversized links are blocked', () => {
  for (const Website of [
    'javascript:alert(1)',
    'http://example.org',
    'https://user@example.org',
    'bad url',
    'https://',
  ]) {
    assert.ok(prepareBrochureLinks('', { Website }).error);
  }
  assert.ok(prepareBrochureLinks('a'.repeat(2000), { Website: 'example.org' }).error);
});
