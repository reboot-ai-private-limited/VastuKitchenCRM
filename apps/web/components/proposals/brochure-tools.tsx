'use client';
import { useState } from 'react';
import { brochureVideosSchema, type BrochureMaster, type ProposalFileKind } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { TrackedBrochure } from './tracked-brochure';

export type Videos = NonNullable<BrochureMaster['videos']>;
export function VideoFields({
  videos,
  onChange,
}: {
  videos: Videos;
  onChange: (v: Videos) => void;
}) {
  const parsed = brochureVideosSchema.safeParse(videos);
  return (
    <div className="grid gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Video links</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={videos.length >= 12}
          onClick={() => onChange([...videos, { label: '', url: '' }])}
        >
          Add video
        </Button>
      </div>
      <p className="text-muted-foreground">
        Use YouTube or a Google Drive video file. For Drive, set access to “Anyone with the link” as
        Viewer.
      </p>
      {videos.map((v, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          <Input
            className="w-40 grow"
            placeholder="Button label"
            aria-label={'Video ' + (i + 1) + ' label'}
            value={v.label}
            onChange={(e) =>
              onChange(
                videos.map((item, j) => (j === i ? { ...item, label: e.target.value } : item)),
              )
            }
          />
          <Input
            className="w-52 grow"
            placeholder="YouTube or Google Drive file URL"
            aria-label={'Video ' + (i + 1) + ' URL'}
            value={v.url}
            onChange={(e) =>
              onChange(videos.map((item, j) => (j === i ? { ...item, url: e.target.value } : item)))
            }
          />
          <Button
            type="button"
            variant="ghost"
            onClick={() => onChange(videos.filter((_, j) => i !== j))}
          >
            Remove
          </Button>
        </div>
      ))}
      {!parsed.success && (
        <p role="alert" className="text-destructive">
          {parsed.error.issues[0]?.message}
        </p>
      )}
    </div>
  );
}
type PreviewFile = { name: string; kind: ProposalFileKind; url: string };
export function BrochurePreview({
  compact = false,
  title,
  customer,
  sender,
  senderPhone,
  company,
  notes,
  files,
  videos,
}: {
  compact?: boolean;
  title: string;
  customer: string;
  sender: string;
  senderPhone?: string | undefined;
  company?: { name: string; phone: string };
  notes: string;
  files: PreviewFile[];
  videos: Videos;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size={compact ? 'sm' : 'default'}>
          {compact ? 'Preview' : 'Preview brochure'}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[94dvh] overflow-y-auto p-0 sm:max-w-[960px]">
        <DialogTitle className="sr-only">Customer preview</DialogTitle>
        {open && (
          <TrackedBrochure
            p={{
              title,
              notes,
              customer: { name: customer, city: null, siteAddress: null },
              sentBy: { name: sender, phone: senderPhone },
              company: {
                name: company?.name || 'Vaastu Kitchen',
                phone: company?.phone ?? '',
                address: '',
                tagline: '',
              },
              template: { brochureVideos: videos },
              files: files.map((file, i) => ({
                ...file,
                id: String(i),
                publicId: String(i),
                format: null,
                bytes: null,
                downloadUrl: file.url,
                previewUrl: null,
                thumbUrl: null,
              })),
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
