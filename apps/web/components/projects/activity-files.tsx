import type { ProjectActivityDto } from '@vastu/contracts';
import { FileText } from 'lucide-react';

/** The files a to-do line points at: photos as small previews, other files by name. Links open in a new tab. */
export function ActivityFiles({ files }: { files: NonNullable<ProjectActivityDto['files']> }) {
  const photos = files.filter((f) => f.image && f.thumbUrl);
  const others = files.filter((f) => !(f.image && f.thumbUrl));
  return (
    <span className="mt-2 block space-y-1.5">
      {photos.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {photos.map((f) => (
            <a
              key={f.url}
              href={f.url}
              target="_blank"
              rel="noreferrer"
              title={f.fileName}
              className="focus-visible:ring-ring block overflow-hidden rounded-md border outline-none focus-visible:ring-2"
            >
              {/* Short-lived signed links: next/image would cache them past their expiry. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={f.thumbUrl!}
                alt={f.fileName}
                loading="lazy"
                className="size-16 object-cover"
              />
            </a>
          ))}
        </span>
      )}
      {others.length > 0 && (
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          {others.map((f) => (
            <a
              key={f.url}
              href={f.url}
              target="_blank"
              rel="noreferrer"
              className="text-primary inline-flex max-w-56 items-center gap-1 hover:underline"
            >
              <FileText className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{f.fileName}</span>
            </a>
          ))}
        </span>
      )}
    </span>
  );
}
