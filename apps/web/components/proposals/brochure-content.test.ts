import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brochureWhatsappUrl } from '@vastu/contracts';
import { brochureParts } from './brochure-content';

test('links preserve prose and query strings, dropping credentials and unsafe schemes', () => {
  const body =
    'Our work\nhttps://youtu.be/demo?v=1&x=2. https://example.org/ig\njavascript:alert(1) https://user@example.org';
  const parts = brochureParts(body);
  assert.equal(parts.map((p) => p.text).join(''), body);
  assert.deepEqual(
    parts.flatMap((p) => (p.href ? [p.href] : [])),
    ['https://youtu.be/demo?v=1&x=2', 'https://example.org/ig'],
  );
});
test('manual sharing encodes one personalized message with the tracked link', () => {
  const url = new URL(
    brochureWhatsappUrl(
      '9876543210',
      'Test Person',
      'Kitchens & More',
      'https://example.org/p/token',
      'Alex',
    ),
  );
  assert.equal(url.pathname, '/919876543210');
  assert.match(
    url.searchParams.get('text')!,
    /^Hi, Test\n.*Kitchens & More.*\nRegards,\nAlex\nTeam Vaastu Kitchen\n\nhttps:\/\/example.org\/p\/token$/,
  );
});
