'use client';

import type { PublicProposalDto } from '@vastu/contracts';
import { ChevronRight, Link2, Mail, MessageCircle, Paperclip, Phone } from 'lucide-react';
import { useState } from 'react';
import { MediaViewer, type ViewerItem } from '@/components/common/media-viewer';
import { whatsappUrl } from '@/lib/leads';
import { brochureParts } from './brochure-content';
import { trackedContent } from './tracked-content';

type Content = Pick<PublicProposalDto, 'title' | 'customer' | 'notes' | 'files'> &
  Partial<Pick<PublicProposalDto, 'company' | 'sentBy'>>;

export function TrackedBrochure({ p }: { p: Content }) {
  const [open, setOpen] = useState<number | null>(null);
  const { text, links, video, map } = trackedContent(p.notes);
  const images = p.files.filter((f) => f.kind === 'IMAGE');
  const viewer: ViewerItem[] = images.map((f) => ({
    kind: 'IMAGE',
    url: f.url,
    previewUrl: f.previewUrl,
    downloadUrl: f.downloadUrl,
    fileName: f.name,
  }));
  const docs = p.files.filter((f) => f.kind !== 'IMAGE');
  const sender = p.sentBy?.name || p.company?.name;
  const phone = p.company?.phone.replace(/[^\d+]/g, '');
  const action =
    'flex min-h-14 w-full items-center gap-4 rounded-md bg-[#218773] px-5 py-3 text-left font-semibold text-white hover:bg-[#176b5b] focus-visible:outline-offset-4';
  const contact =
    'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-[#218773] px-2 text-sm font-semibold text-white hover:bg-[#176b5b]';
  function photo(i: number) {
    const file = images[i];
    if (!file) return null;
    return (
      <button
        key={file.id}
        type="button"
        aria-label={'Open ' + file.name}
        onClick={() => setOpen(i)}
        className="block w-full cursor-zoom-in"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          alt={file.name}
          loading={i === 0 ? 'eager' : 'lazy'}
          src={file.previewUrl ?? file.url}
          className="block h-auto w-full"
        />
      </button>
    );
  }
  return (
    <article className="min-w-0 bg-[#fafafa] text-[#383f47]">
      <header className="sticky top-0 z-10 bg-white/95 px-5 py-1 text-center text-sm font-semibold shadow-sm">
        <p className="break-words">{p.title}</p>
        <p className="text-[13px] text-slate-500">For {p.customer.name.trim().split(/\s+/)[0]}</p>
      </header>
      <div className="mx-auto max-w-[904px] space-y-8 py-5 sm:space-y-11 sm:py-7">
        {photo(0)}
        <div className="mx-auto max-w-[808px] space-y-9 px-5">
          <div className="space-y-4">
            <h1 className="text-3xl font-extrabold tracking-tight break-words sm:text-4xl">
              {p.title}
            </h1>
            {text && (
              <p className="leading-6 whitespace-pre-line break-words">
                {brochureParts(text).map(({ text, href }, i) =>
                  href ? (
                    <a
                      key={i}
                      className="break-all underline"
                      target="_blank"
                      rel="noreferrer"
                      href={href}
                    >
                      {text}
                    </a>
                  ) : (
                    text
                  ),
                )}
              </p>
            )}
          </div>
          {(links.length > 0 || docs.length > 0) && (
            <div className="space-y-4">
              {links.map(({ label, href }, i) => (
                <a key={i} href={href} target="_blank" rel="noreferrer" className={action}>
                  <Link2 size={22} />
                  <span className="flex-1">{label}</span>
                  <ChevronRight size={18} />
                </a>
              ))}
              {docs.map((f) => (
                <a
                  key={f.id}
                  href={f.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={action}
                >
                  <Paperclip size={22} />
                  <span className="min-w-0 flex-1 break-words">{f.name}</span>
                  <ChevronRight size={18} />
                </a>
              ))}
            </div>
          )}
          {images.length > 1 && (
            <div className="space-y-4">{images.slice(1).map((_, i) => photo(i + 1))}</div>
          )}
          {video && (
            <iframe
              title="Brochure video"
              loading="lazy"
              className="aspect-video w-full"
              src={'https://www.youtube-nocookie.com/embed/' + video}
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
        </div>
        {map && (
          <iframe
            title="Location on Google Maps"
            loading="lazy"
            className="aspect-[2/1] min-h-56 w-full"
            src={'https://www.google.com/maps?output=embed&q=' + encodeURIComponent(map)}
            referrerPolicy="no-referrer"
          />
        )}
      </div>
      {p.company && (
        <footer className="border-t bg-white px-3 py-7 text-center shadow-sm">
          <p className="text-xs font-semibold uppercase">Shared by</p>
          <div className="mx-auto my-3 grid size-16 place-items-center rounded-full bg-[#008779] text-3xl text-white">
            {sender?.charAt(0)}
          </div>
          <p className="font-bold">{sender}</p>
          {p.sentBy?.name && <p className="text-sm">{p.company.name}</p>}
          {phone && (
            <>
              <p className="text-sm">{p.company.phone}</p>
              <div className="mx-auto my-5 flex max-w-md gap-2">
                <a href={'tel:' + phone} className={contact}>
                  <Phone size={16} />
                  Call
                </a>
                <a href={'sms:' + phone} className={contact}>
                  <Mail size={16} />
                  SMS
                </a>
                <a
                  href={whatsappUrl(phone.replace(/^\+/, ''))}
                  className={contact}
                  rel="noreferrer"
                  target="_blank"
                >
                  <MessageCircle size={16} />
                  WhatsApp
                </a>
              </div>
            </>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/vaastu-kitchen-logo.png"
            alt={p.company.name}
            className="mx-auto mt-5 w-36"
          />
        </footer>
      )}
      {open !== null && (
        <MediaViewer items={viewer} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </article>
  );
}
