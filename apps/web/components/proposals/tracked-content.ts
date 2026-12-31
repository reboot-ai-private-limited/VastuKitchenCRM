import { brochureLinkFields, brochureVideoId } from '@vastu/contracts';

function mapQuery(url: URL) {
  if (!/^(?:www\.|maps\.)?google\.(?:com|co\.in)$/.test(url.hostname)) return null;
  const q = url.searchParams.get('q') || url.searchParams.get('query');
  if (q) return q;
  const pin = url.pathname.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/);
  if (pin) return pin[1] + ',' + pin[2];
  const place = url.pathname.match(/^\/maps\/(?:place|search)\/([^/]+)/)?.[1];
  return place ? decodeURIComponent(place.replace(/\+/g, ' ')) : null;
}

export function trackedContent(notes: string | null) {
  const prose: string[] = [];
  const links: { label: string; href: string }[] = [];
  let video: string | null = null;
  let mapEmbed: string | null = null;
  let map: string | null = null;
  for (const line of (notes ?? '').split(/\r?\n/)) {
    const field = brochureLinkFields.find((name) => line.startsWith(name + ' — https://'));
    if (field) {
      try {
        const url = new URL(line.slice(field.length + 3));
        if (!url.username && !url.password && url.protocol === 'https:') {
          if (field === 'YouTube') video = brochureVideoId(url.href);
          if (field === 'Google Maps') {
            map = mapQuery(url);
            if (
              url.origin === 'https://www.google.com' &&
              url.pathname === '/maps/embed' &&
              url.searchParams.has('pb')
            )
              mapEmbed = url.href;
          }
          links.push({
            label:
              field === 'Website'
                ? 'Company Website'
                : field === 'Instagram'
                  ? 'Vaastu Kitchen Instagram'
                  : field,
            href: url.href,
          });
          continue;
        }
      } catch {
        /* Leave malformed links in the description. */
      }
    }
    prose.push(line);
  }
  return { text: prose.join('\n').trim(), links, video, map, mapEmbed };
}
