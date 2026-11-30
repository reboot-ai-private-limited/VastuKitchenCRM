'use client';

import type { OpsMediaDto } from '@vastu/contracts';
import { FileSpreadsheet, FileText, Play } from 'lucide-react';
import { useState } from 'react';
import { MediaViewer, type ViewerItem } from '@/components/common/media-viewer';
import { VoicePlayer } from '@/components/common/voice-player';
import { cn } from '@/lib/utils';

const SHEETS = ['xls', 'xlsx', 'csv', 'ods'];

const viewerKind = (m: OpsMediaDto): ViewerItem['kind'] =>
  m.kind === 'IMAGE'
    ? 'IMAGE'
    : m.kind === 'VIDEO'
      ? 'VIDEO'
      : m.format === 'pdf' && m.previewUrl
        ? 'PDF'
        : 'FILE';

/**
 * Attached files as tiles: photo thumbnails, video posters, a PDF's first page, a type tile for
 * other files. Any tile opens the full-screen viewer (zoom, next/previous, download). Voice notes
 * play inline with a waveform.
 */
export function MediaGrid({ media, size = 'md' }: { media: OpsMediaDto[]; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState<number | null>(null);
  const audio = media.filter((m) => m.kind === 'AUDIO');
  const visual = media.filter((m) => m.kind !== 'AUDIO');
  const items: ViewerItem[] = visual.map((m) => ({
    kind: viewerKind(m),
    url: m.url,
    previewUrl: m.previewUrl,
    downloadUrl: m.downloadUrl,
    fileName: m.fileName,
  }));
  const tile = size === 'sm' ? 'size-16' : 'size-24';

  return (
    <div className="space-y-2">
      {visual.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {visual.map((m, i) => (
            <li key={m.publicId}>
              <button
                type="button"
                onClick={() => setOpen(i)}
                title={m.fileName ?? undefined}
                className={cn(
                  'bg-muted focus-visible:ring-ring group relative flex flex-col items-center justify-center overflow-hidden rounded-lg border outline-none focus-visible:ring-2',
                  tile,
                )}
              >
                {m.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={m.thumbUrl}
                    alt={m.fileName ?? 'Attachment'}
                    className="size-full object-cover"
                  />
                ) : SHEETS.includes(m.format ?? '') ? (
                  <FileSpreadsheet className="text-success size-7" aria-hidden />
                ) : (
                  <FileText className="text-muted-foreground size-7" aria-hidden />
                )}
                {m.kind === 'VIDEO' && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                    <Play className="size-6 fill-white text-white" aria-hidden />
                  </span>
                )}
                {!m.thumbUrl && (
                  <span className="text-muted-foreground mt-1 max-w-full truncate px-1 text-[10px]">
                    {m.fileName ?? m.format?.toUpperCase() ?? 'File'}
                  </span>
                )}
                {m.thumbUrl && m.format === 'pdf' && (
                  <span className="absolute right-1 bottom-1 rounded bg-black/60 px-1 text-[9px] font-semibold text-white">
                    PDF
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {audio.map((m) => (
        <VoicePlayer key={m.publicId} url={m.url} durationSec={m.durationSec} />
      ))}
      {open !== null && (
        <MediaViewer items={items} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
