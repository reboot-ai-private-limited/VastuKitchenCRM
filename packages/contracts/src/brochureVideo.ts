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
export const brochureVideosSchema = z
  .array(
    z.object({
      label: z.string().trim().min(1, 'Name each video').max(120),
      url: z
        .string()
        .trim()
        .max(500)
        .refine((value) => !!brochureVideoId(value), 'Enter a valid YouTube video or Shorts link'),
    }),
  )
  .max(12);
