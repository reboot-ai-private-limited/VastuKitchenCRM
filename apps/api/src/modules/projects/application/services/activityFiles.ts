import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { ProjectActivity } from '../../domain/activity.entity.js';

export interface ActivityFilePreview {
  fileName: string;
  image: boolean;
  url: string;
  thumbUrl: string | null;
}

/** At most this many previews on one chat line. */
const MAX_PREVIEWS = 12;

/**
 * A TODO_FILES_ADDED line stores only file ids (links expire); fresh links are made each time the
 * line is read. Anything malformed is skipped rather than failing the whole timeline.
 */
export function activityFiles(
  activity: ProjectActivity,
  storage: StoragePort | undefined,
): ActivityFilePreview[] | undefined {
  if (!storage || activity.type !== 'TODO_FILES_ADDED') return undefined;
  const raw = activity.data['files'];
  if (!Array.isArray(raw)) return undefined;
  const out: ActivityFilePreview[] = [];
  for (const f of raw.slice(0, MAX_PREVIEWS)) {
    if (!f || typeof f !== 'object') continue;
    const { publicId, fileName, resourceType, photo } = f as Record<string, unknown>;
    if (typeof publicId !== 'string' || typeof fileName !== 'string') continue;
    try {
      if (photo === true) {
        const u = storage.imageUrls(publicId);
        out.push({ fileName, image: true, url: u.url, thumbUrl: u.thumbUrl });
        continue;
      }
      const image = resourceType === 'image';
      const u = storage.fileUrls(publicId, image ? 'IMAGE' : 'FILE', {
        resourceType: image ? 'image' : 'raw',
        format: fileName.includes('.') ? (fileName.split('.').pop() ?? null) : null,
      });
      out.push({ fileName, image, url: u.url, thumbUrl: image ? u.thumbUrl : null });
    } catch {
      /* a file the storage cannot link to: leave it out */
    }
  }
  return out;
}
