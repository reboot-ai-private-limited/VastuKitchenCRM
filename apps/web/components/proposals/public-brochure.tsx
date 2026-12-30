'use client';

import type { PublicProposalDto } from '@vastu/contracts';
import { Download, FileText, MessageCircle, Phone } from 'lucide-react';
import { brochureParts } from './brochure-content';
import { useState } from 'react';
import { MediaViewer, type ViewerItem } from '@/components/common/media-viewer';
import { formatBytes } from '@/lib/docs';
import { whatsappUrl } from '@/lib/leads';

/**
 * The customer's brochure: a greeting, an optional note, the photos (tap to open full screen) and
 * any PDFs to download, with Call and WhatsApp at the bottom. No prices, no pages.
 */
type BrochureContent = Pick<PublicProposalDto, 'customer' | 'title' | 'notes' | 'files'> &
  Partial<Pick<PublicProposalDto, 'company'>>;

export function PublicBrochure({ p }: { p: BrochureContent }) {
  const [open, setOpen] = useState<number | null>(null);
  const first = p.customer.name.split(/\s+/)[0] ?? p.customer.name;
  const images = p.files.filter((f) => f.kind === 'IMAGE');
  const docs = p.files.filter((f) => f.kind !== 'IMAGE');
  const [cover, ...rest] = images;
  const viewer: ViewerItem[] = images.map((f) => ({
    kind: 'IMAGE',
    url: f.url,
    previewUrl: f.previewUrl,
    downloadUrl: f.downloadUrl,
    fileName: f.name,
  }));
  const phone = p.company?.phone.replace(/[^\d+]/g, '');

  return (
    <article className="bg-card shadow-card mx-auto max-w-2xl overflow-hidden rounded-2xl border">
      {p.company && (
        <header className="bg-primary text-primary-foreground px-6 py-5">
          <p className="font-display text-lg font-semibold">{p.company.name}</p>
          {p.company.tagline && <p className="text-xs opacity-80">{p.company.tagline}</p>}
        </header>
      )}

      <div className="space-y-6 p-5 sm:p-6">
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold">
            {p.title} for {first}
          </h1>
          <p className="text-muted-foreground text-[0.9375rem] leading-relaxed whitespace-pre-line break-words">
            {p.notes?.trim()
              ? brochureParts(p.notes.trim()).map(({ text, href }, i) =>
                  href ? (
                    <a
                      key={i}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary underline underline-offset-2 break-all"
                    >
                      {text}
                    </a>
                  ) : (
                    text
                  ),
                )
              : 'Here are some of our designs for you. Tap any photo to see it full screen.'}
          </p>
        </div>

        {cover && (
          <button
            type="button"
            onClick={() => setOpen(0)}
            aria-label={`Open ${cover.name}`}
            className="focus-visible:ring-ring block w-full overflow-hidden rounded-xl outline-none focus-visible:ring-2"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={cover.previewUrl ?? cover.url}
              alt={cover.name}
              className="aspect-[4/3] w-full object-cover"
            />
          </button>
        )}

        {rest.length > 0 && (
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {rest.map((f, i) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => setOpen(i + 1)}
                  aria-label={`Open ${f.name}`}
                  className="focus-visible:ring-ring block w-full overflow-hidden rounded-lg outline-none focus-visible:ring-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={f.thumbUrl ?? f.url}
                    alt={f.name}
                    loading="lazy"
                    className="aspect-square w-full object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}

        {docs.length > 0 && (
          <ul className="space-y-2">
            {docs.map((f) => (
              <li key={f.id}>
                <a
                  href={f.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  download
                  className="hover:bg-secondary flex items-center gap-3 rounded-xl border px-4 py-3"
                >
                  <FileText className="text-primary size-5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{f.name}</span>
                    <span className="text-muted-foreground block text-xs">
                      {(f.format ?? f.kind).toUpperCase()}
                      {f.bytes ? ` · ${formatBytes(f.bytes)}` : ''}
                    </span>
                  </span>
                  <Download className="text-muted-foreground size-4 shrink-0" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        )}

        {phone && (
          <div className="grid grid-cols-2 gap-2.5 border-t pt-5">
            <a
              href={`tel:${phone}`}
              className="hover:bg-secondary flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium"
            >
              <Phone className="size-4" aria-hidden /> Call us
            </a>
            <a
              href={whatsappUrl(phone.replace(/^\+/, ''))}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-700 py-2.5 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <MessageCircle className="size-4" aria-hidden /> WhatsApp
            </a>
          </div>
        )}
      </div>
      {open !== null && (
        <MediaViewer items={viewer} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </article>
  );
}
