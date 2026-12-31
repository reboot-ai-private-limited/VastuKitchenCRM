// @vitest-environment node
import sharp from 'sharp';
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '../app/(public)/p/[token]/cover.jpg/route';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['upload', 'https://example.org/photo.webp'],
  [
    'Vaastu/brochure-master/catalog-l-shaped-modular-kitchen.webp',
    'https://crm.vaastukitchen.com/images/modular-kitchen/l-shaped-modular-kitchen.webp',
  ],
])(
  'serves %s as a temporary JPEG without uploading another file',
  async (publicId, expectedUrl) => {
    const photo = await sharp({ create: { width: 12, height: 8, channels: 3, background: 'red' } })
      .webp()
      .toBuffer();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            kind: 'BROCHURE',
            files: [
              { publicId, kind: 'IMAGE', format: 'webp', url: 'https://example.org/photo.webp' },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array(photo), {
          headers: { 'Content-Type': 'image/webp', 'Content-Length': String(photo.length) },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const result = await GET(new Request('https://example.org'), {
      params: Promise.resolve({ token: 'a'.repeat(32) }),
    });
    expect(result.headers.get('cache-control')).toContain('no-store');
    expect(await sharp(await result.arrayBuffer()).metadata()).toMatchObject({
      format: 'jpeg',
      width: 12,
      height: 8,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(expectedUrl);
  },
);
