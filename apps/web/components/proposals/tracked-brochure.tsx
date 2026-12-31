'use client';

import {
  brochureCatalogPath,
  driveVideoPreview,
  formatInternationalPhone,
  toE164Phone,
  brochureVideoId,
  type ProposalTemplate,
  type PublicProposalDto,
} from '@vastu/contracts';
import { ChevronRight, Eye, Link2, Mail, MessageCircle, Paperclip, Phone } from 'lucide-react';
import { useState } from 'react';
import { MediaViewer, type ViewerItem } from '@/components/common/media-viewer';
import { whatsappUrl } from '@/lib/leads';
import { brochureParts } from './brochure-content';
import { trackedContent } from './tracked-content';

type Content = Pick<PublicProposalDto, 'title' | 'customer' | 'notes' | 'files'> &
  Partial<Pick<PublicProposalDto, 'company' | 'sentBy'>> & {
    template?: Pick<ProposalTemplate, 'brochureVideos'>;
  };

export function TrackedBrochure({ p }: { p: Content }) {
  const [open, setOpen] = useState<number | null>(null);
  const { text, links, video, map, mapEmbed } = trackedContent(p.notes);
  const embeds = new Map<string, string>();
  for (const v of p.template?.brochureVideos ?? []) {
    const id = brochureVideoId(v.url) ?? driveVideoPreview(v.url);
    if (id) embeds.set(id, v.label);
  }
  const clips = p.files.filter((f) => f.kind === 'VIDEO');
  const orderedLinks = [...links].sort(
    (a, b) =>
      Number(b.label === 'Vaastu Kitchen Instagram') -
      Number(a.label === 'Vaastu Kitchen Instagram'),
  );
  const images = p.files
    .filter((f) => f.kind === 'IMAGE')
    .map((f) => {
      const path = brochureCatalogPath(f.publicId);
      return path ? { ...f, url: path, previewUrl: path, downloadUrl: path } : f;
    });
  const viewer: ViewerItem[] = images.map((f) => ({
    kind: 'IMAGE',
    url: f.url,
    previewUrl: f.url,
    downloadUrl: f.downloadUrl,
    fileName: f.name,
  }));
  const docs = p.files.filter((f) => f.kind !== 'IMAGE' && f.kind !== 'VIDEO');
  const sender = p.sentBy?.name || p.company?.name;
  const phone = p.sentBy?.phone
    ? toE164Phone(p.sentBy.phone)
    : p.company?.phone.replace(/[^\d+]/g, '');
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
          decoding="async"
          fetchPriority={i === 0 ? 'high' : 'auto'}
          loading={i === 0 ? 'eager' : 'lazy'}
          src={file.previewUrl ?? file.url}
          style={{ aspectRatio: 'auto 4 / 3' }}
          onError={(e) => {
            if (e.currentTarget.src !== file.url && file.previewUrl !== file.url)
              e.currentTarget.src = file.url;
          }}
          className="block h-auto w-full object-contain"
        />
      </button>
    );
  }
  return (
    <article className="min-w-0 bg-[#fafafa] text-[#383f47]">
      <header className="sticky top-0 z-10 bg-white/90 px-5 py-2 text-center text-sm font-semibold shadow-sm">
        <p className="break-words">{p.title}</p>
        <p className="text-[13px] text-slate-500">For {p.customer.name.trim().split(/\s+/)[0]}</p>
      </header>
      <div className="mx-auto max-w-[904px] space-y-8 py-5 sm:space-y-11 sm:py-7">
        {photo(0)}
        <div className="mx-auto max-w-[808px] space-y-9 px-5">
          <div className="space-y-4">
            <h1 className="text-3xl font-black tracking-tight break-words sm:text-4xl">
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
          {(links.length > 0 || docs.length > 0 || clips.length > 0 || embeds.size > 0) && (
            <div className="space-y-4">
              {orderedLinks.map(({ label, href }, i) => (
                <a key={i} href={href} target="_blank" rel="noreferrer" className={action}>
                  {label === 'YouTube' ? <Eye size={22} /> : <Link2 size={22} />}
                  <span className="min-w-0 flex-1 break-words">{label}</span>
                  <ChevronRight size={18} />
                </a>
              ))}
              {docs.map((f) => (
                <a
                  key={f.id}
                  href={f.kind === 'PDF' ? f.url : f.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={action}
                >
                  <Paperclip size={22} />
                  <span className="min-w-0 flex-1 break-words">{f.name}</span>
                  <ChevronRight size={18} />
                </a>
              ))}
              {clips.map((f) => (
                <a key={f.id} href={'#clip-' + f.id} className={action}>
                  <Eye size={22} />
                  <span className="min-w-0 flex-1 break-words">{f.name}</span>
                  <ChevronRight size={18} />
                </a>
              ))}
              {Array.from(embeds, ([id, label]) => (
                <a key={id} href={'#video-' + encodeURIComponent(id)} className={action}>
                  <Eye size={22} />
                  <span className="min-w-0 flex-1 break-words">{label}</span>
                  <ChevronRight size={18} />
                </a>
              ))}
            </div>
          )}
          {images.length > 1 && (
            <div className="space-y-4">{images.slice(1).map((_, i) => photo(i + 1))}</div>
          )}
          {clips.map((f) => (
            <video
              key={f.id}
              id={'clip-' + f.id}
              aria-label={f.name}
              controls
              playsInline
              preload="none"
              src={f.url}
              className="aspect-video w-full scroll-mt-20 bg-black"
            />
          ))}
          {Array.from(new Set([...embeds.keys(), ...(video ? [video] : [])]), (id) => (
            <iframe
              key={id}
              id={'video-' + encodeURIComponent(id)}
              title={embeds.get(id) ?? 'Brochure video'}
              loading="lazy"
              className="aspect-video w-full scroll-mt-20"
              src={id.startsWith('https://') ? id : 'https://www.youtube-nocookie.com/embed/' + id}
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ))}
        </div>
        {(map || mapEmbed) && (
          <iframe
            title="Location on Google Maps"
            loading="lazy"
            className="aspect-[2/1] min-h-56 w-full"
            src={
              mapEmbed ??
              'https://www.google.com/maps?output=embed&q=' + encodeURIComponent(map ?? '')
            }
            referrerPolicy="no-referrer"
          />
        )}
      </div>
      {p.company && (
        <footer className="border-t bg-white px-3 py-7 text-center shadow-sm">
          <p className="text-base uppercase">Shared by</p>
          <div className="mx-auto my-4 grid size-24 place-items-center rounded-full bg-[#008779] text-5xl text-white">
            {sender?.charAt(0)}
          </div>
          <p className="font-bold">{sender}</p>
          {phone && (
            <p>{p.sentBy?.phone ? formatInternationalPhone(p.sentBy.phone) : p.company.phone}</p>
          )}
          {p.sentBy?.name && <p>{p.company.name}</p>}
          {phone && (
            <>
              <div className="mx-auto my-5 flex max-w-[548px] gap-2 sm:gap-4">
                <a href={'tel:' + phone} className={contact}>
                  <Phone size={16} />
                  Call
                </a>
                <a href={'sms:' + phone} className={contact}>
                  <Mail size={16} />
                  SMS
                </a>
                <a href={whatsappUrl(phone)} className={contact} rel="noreferrer" target="_blank">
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
            className="mx-auto mt-8 w-44"
          />
        </footer>
      )}
      {open !== null && (
        <MediaViewer items={viewer} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </article>
  );
}
