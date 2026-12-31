import { z } from 'zod';

export function brochureVideoId(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.replace(/^(www|m)\./, '');
    const [, path, id] = url.pathname.split('/');
    const candidate =
      host === 'youtu.be'
        ? path
        : host === 'youtube.com' || host === 'youtube-nocookie.com'
          ? path === 'watch'
            ? url.searchParams.get('v')
            : ['shorts', 'embed', 'live'].includes(path ?? '')
              ? id
              : null
          : null;
    return candidate && /^[\w-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}
export function driveVideoPreview(value: string) {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://drive.google.com' || url.username || url.password) return null;
    const id =
      url.pathname === '/open'
        ? url.searchParams.get('id')
        : /^\/file\/d\/([\w-]+)(?:\/(?:view|preview))?\/?$/.exec(url.pathname)?.[1];
    if (!id || !/^[\w-]{10,200}$/.test(id)) return null;
    const key = url.searchParams.get('resourcekey');
    return (
      'https://drive.google.com/file/d/' +
      id +
      '/preview' +
      (key ? '?resourcekey=' + encodeURIComponent(key) : '')
    );
  } catch {
    return null;
  }
}

export const brochureVideosSchema = z
  .array(
    z.object({
      label: z.string().trim().min(1, 'Name each video').max(120),
      url: z
        .string()
        .trim()
        .max(500)
        .refine(
          (value) => !!brochureVideoId(value) || !!driveVideoPreview(value),
          'Enter a YouTube or Google Drive file link',
        ),
    }),
  )
  .max(12);
