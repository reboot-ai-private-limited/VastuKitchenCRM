import { brochureCatalogPath, type PublicProposalDto } from '@vastu/contracts';
import sharp from 'sharp';

// WhatsApp image headers need a JPEG-compatible response. No second object is uploaded.
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const unavailable = () => new Response(null, { status: 404 });
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(token)) return unavailable();
  const origin = process.env.API_ORIGIN ?? 'http://localhost:4000';
  const options = {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  } as const;
  try {
    const result = await fetch(origin + '/api/public/proposals/' + token, options);
    if (!result.ok) return unavailable();
    const { data }: { data: PublicProposalDto } = await result.json();
    const cover = data.files.find((f) => f.kind === 'IMAGE');
    if (data.kind !== 'BROCHURE' || cover?.format !== 'webp') return unavailable();
    const bundled = brochureCatalogPath(cover.publicId);
    const image = await fetch(bundled ? 'https://crm.vaastukitchen.com' + bundled : cover.url, options);
    if (!image.ok || image.headers.get('content-type')?.split(';')[0] !== 'image/webp')
      return unavailable();
    const bytes = Number(image.headers.get('content-length'));
    if (!bytes || bytes > 10 * 1024 * 1024) return unavailable();
    const jpg = await sharp(await image.arrayBuffer(), { limitInputPixels: 64000000 })
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' })
      .jpeg({ quality: 90 })
      .toBuffer();
    return new Response(new Uint8Array(jpg), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': String(jpg.length),
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch {
    return unavailable();
  }
}
