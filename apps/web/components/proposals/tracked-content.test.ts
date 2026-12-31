import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TrackedBrochure } from './tracked-brochure';
import {
  brochureDescriptionDefault,
  supportsTrackedBrochure,
  brochureMessageSlots,
  brochureTemplateSelection,
  TRACKED_BROCHURE_KEY,
  findBuiltinTemplate,
  proposalTemplateSchema,
  type WhatsappTemplateDto,
} from '@vastu/contracts';

import assert from 'node:assert/strict';
import { test } from 'vitest';
import { prepareBrochureLinks } from '@vastu/contracts';
import { trackedContent } from './tracked-content';

test('keeps the introduction separate from buttons and embeds', () => {
  const { notes } = prepareBrochureLinks('Made to measure', {
    Website: 'example.org',
    Instagram: 'instagram.com/example',
    YouTube: 'https://youtu.be/12345_abc-D?t=3',
    'Google Maps': 'https://www.google.com/maps/place/Siliguri+Showroom/',
  });
  const result = trackedContent(notes);
  assert.equal(result.text, 'Made to measure');
  assert.equal(result.links.length, 4);
  assert.equal(result.video, '12345_abc-D');
  assert.equal(result.map, 'Siliguri Showroom');
});
test('only trusted video and map addresses can become frames', () => {
  const result = trackedContent(
    'YouTube — https://youtube.com.example.org/watch?v=12345_abc-D\nGoogle Maps — https://maps.app.goo.gl/demo',
  );
  assert.equal(result.video, null);
  assert.equal(result.map, null);
  assert.equal(result.links.length, 2);
  assert.equal(trackedContent('Website — javascript:alert(1)').links.length, 0);
  assert.equal(
    trackedContent('YouTube — https://www.youtube.com/watch?v=12345_abc-D').video,
    '12345_abc-D',
  );
  assert.equal(
    trackedContent('Google Maps — https://maps.google.com/?q=12.3,45.6').map,
    '12.3,45.6',
  );
});

test('tracked brochures require an approved image template pointing at the CRM public page', () => {
  const t = {
    status: 'APPROVED',
    headerMedia: { format: 'IMAGE' },
    bodyText: 'Hi {{1}}',
    variables: [{ id: 'body.1' }, { id: 'button.0.1' }],
    buttons: [{ type: 'URL', index: 0, url: 'https://crm.vaastukitchen.com/p/{{1}}' }],
  } as WhatsappTemplateDto;
  assert.ok(proposalTemplateSchema.safeParse(findBuiltinTemplate(TRACKED_BROCHURE_KEY)).success);
  assert.ok(supportsTrackedBrochure(t));
  const header = { ...t.variables[0]!, id: 'header.1' };
  assert.deepEqual(brochureMessageSlots({ ...t, variables: [header, ...t.variables] }), t.variables);
  const other = { ...t, id: 'other', name: 'brochure_kitchen' };
  const common = { ...t, id: 'common', name: 'brochure_common' };
  assert.equal(brochureTemplateSelection([other, common], '').selected, common);
  assert.equal(brochureTemplateSelection([other, common], other.id).selected, other);
  assert.equal(brochureTemplateSelection([other], '').selected, other);
  assert.equal(
    brochureTemplateSelection([{ ...common, status: 'PENDING' }], '').selected,
    undefined,
  );
  assert.equal(supportsTrackedBrochure({ ...t, headerMedia: null }), false);
  assert.equal(supportsTrackedBrochure({ ...t, status: 'PENDING' }), false);
  assert.equal(supportsTrackedBrochure({ ...t, variables: [] }), false);
  assert.equal(
    supportsTrackedBrochure({
      ...t,
      buttons: [{ ...t.buttons[0]!, url: 'https://example.org/p/{{1}}' }],
    }),
    false,
  );
});

test('the public page renders the cover, actions, gallery, video, map and sender in order', () => {
  const file = (id: string) => ({
    id,
    name: id,
    publicId: id,
    kind: 'IMAGE' as const,
    format: 'jpg',
    bytes: null,
    thumbUrl: null,
    url: 'https://example.org/' + id,
    downloadUrl: 'https://example.org/' + id,
    previewUrl: null,
  });
  const html = renderToStaticMarkup(
    createElement(TrackedBrochure, {
      p: {
        title: 'Kitchen',
        customer: { name: 'Test Customer', city: null, siteAddress: null },
        notes: prepareBrochureLinks('Our work', {
          Website: 'example.org',
          YouTube: 'https://youtu.be/12345_abc-D',
          'Google Maps': 'https://maps.google.com/?q=12.3,45.6',
        }).notes,
        files: [file('cover'), file('gallery')],
        sentBy: { name: 'Test Sender', phone: '9876543210' },
        company: { name: 'Company', tagline: '', address: '', phone: '+919000000000' },
      },
    }),
  );
  let at = -1;
  for (const part of [
    'For Test',
    'alt="cover"',
    'Our work',
    'Company Website',
    'alt="gallery"',
    'youtube-nocookie.com/embed/',
    'google.com/maps?output',
    'Test Sender',
    '+91 98765 43210',
    'tel:+919876543210',
    'sms:+919876543210',
    'wa.me/919876543210',
  ]) {
    const next = html.indexOf(part, at + 1);
    assert.ok(next > at, part);
    at = next;
  }
});

test('suggests a single-line description only for brochure templates with a second slot', () => {
  const template = {
    name: 'brochure_kitchen',
    variables: [{ id: 'body.2' }],
  } as WhatsappTemplateDto;
  assert.equal(brochureDescriptionDefault(template, ' New\n kitchens '), 'New kitchens');
  assert.equal(brochureDescriptionDefault({ ...template, variables: [] }, 'Intro'), undefined);
  assert.equal(
    brochureDescriptionDefault({ ...template, name: 'proposal_share' }, 'Intro'),
    undefined,
  );
  assert.equal(brochureDescriptionDefault(null, 'Intro'), undefined);
});

test('shows branded links, individually named videos, gallery, players and map in order', () => {
  const image = (id: string) => ({
    id,
    name: id,
    kind: 'IMAGE' as const,
    publicId: id,
    bytes: null,
    format: null,
    thumbUrl: null,
    previewUrl: 'https://media.example/' + id + '.webp',
    url: 'https://media.example/' + id + '.jpg',
    downloadUrl: 'https://media.example/' + id + '.jpg',
  });
  const html = renderToStaticMarkup(
    createElement(TrackedBrochure, {
      p: {
        title: 'Kitchen',
        customer: { name: 'Sam Rao', city: null, siteAddress: null },
        notes: prepareBrochureLinks('Our work', {
          Instagram: 'https://www.instagram.com/vaastu.kitchen/',
          Website: 'https://www.vaastukitchen.com/',
          'Google Maps': 'https://www.google.com/maps/embed?pb=example',
        }).notes,
        files: [
          {
            ...image('hero'),
            publicId: 'Vaastu/brochure-master/catalog-l-shaped-modular-kitchen.webp',
          },
          image('gallery'),
          { ...image('film'), kind: 'VIDEO', url: 'https://media.example/film.mp4' },
        ],
        template: {
          brochureVideos: [
            {
              label: 'Drive tour',
              url: 'https://drive.google.com/file/d/abc123456789/view?usp=sharing',
            },
            { label: 'First tour', url: 'https://youtu.be/12345_abc-D' },
            { label: 'Second tour', url: 'https://www.youtube.com/shorts/12345_abc-E' },
          ],
        },
      },
    }),
  );
  let pos = -1;
  for (const token of [
    'For Sam',
    'alt="hero"',
    'Vaastu Kitchen Instagram',
    'Company Website',
    'First tour',
    'Second tour',
    'alt="gallery"',
    '<video',
    'drive.google.com/file/d/abc123456789/preview',
    'youtube-nocookie.com/embed/12345_abc-D',
    'youtube-nocookie.com/embed/12345_abc-E',
    'google.com/maps/embed?pb=example',
  ]) {
    const next = html.indexOf(token, pos + 1);
    assert.ok(next > pos, token);
    pos = next;
  }
  assert.match(html, /preload="none"/);
  assert.match(html, /loading="lazy"/);
  assert.ok(!html.includes('gallery.jpg'));
  assert.ok(html.includes('/images/modular-kitchen/l-shaped-modular-kitchen.webp'));
  assert.ok(!html.includes('media.example/hero'));
});
