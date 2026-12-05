'use client';

import type { WhatsappTemplateDto } from '@vastu/contracts';
import { CheckCheck, ExternalLink, FileText, ImageOff, Phone, Reply, Video } from 'lucide-react';
import { useTemplateHeaderImage } from '@/lib/api/whatsapp';
import { previewParts, renderTemplatePreview, type PreviewPart } from '@/lib/whatsapp-template';

function Text({ parts }: { parts: PreviewPart[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.filled ? (
          <span key={i}>{p.text}</span>
        ) : (
          <mark key={i} className="rounded bg-amber-200/80 px-0.5 text-amber-950">
            {p.text}
          </mark>
        ),
      )}
    </>
  );
}

/** The stored picture, or WhatsApp's sample, or a quiet placeholder. `override` is the staff's own cover. */
function HeaderMedia({
  template,
  override,
}: {
  template: WhatsappTemplateDto;
  override?: string | null | undefined;
}) {
  const media = template.headerMedia!;
  const stored = useTemplateHeaderImage(template);
  if (media.format === 'DOCUMENT') {
    return (
      <div className="bg-black/5 flex items-center gap-2 rounded-md p-3 text-xs">
        <FileText className="text-muted-foreground size-5" aria-hidden />
        <span>Document (the quotation PDF is attached here)</span>
      </div>
    );
  }
  if (media.format === 'VIDEO') {
    return (
      <div className="bg-black/5 text-muted-foreground flex aspect-video items-center justify-center rounded-md">
        <Video className="size-6" aria-hidden />
      </div>
    );
  }
  const src = override || stored.data || media.sampleUrl;
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="aspect-[1.91/1] w-full rounded-md object-cover" />
  ) : (
    <div className="bg-black/5 text-muted-foreground flex aspect-[1.91/1] items-center justify-center rounded-md">
      <ImageOff className="size-5" aria-hidden />
    </div>
  );
}

const buttonIcon = (type: string) =>
  type === 'URL' ? ExternalLink : type === 'PHONE_NUMBER' ? Phone : Reply;

/**
 * A WhatsApp-style bubble of an approved template, filled with the values typed so far. What staff
 * see here is what the customer gets: header picture, wording, footer and buttons all come from the
 * template itself. Unfilled `{{n}}` slots are highlighted.
 */
export function TemplatePreview({
  template,
  values,
  headerImageUrl,
  time = '11:30 AM',
  className = '',
}: {
  template: WhatsappTemplateDto;
  /** Slot id -> value, e.g. `{ 'body.1': 'Anita' }`. */
  values: Record<string, string>;
  /** The picture that replaces the template's own header image (e.g. the first photo). */
  headerImageUrl?: string | null | undefined;
  time?: string;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl bg-[#e5ddd5] p-3 ${className}`}>
      <div className="max-w-full space-y-1.5 rounded-lg rounded-tl-none bg-white p-1.5 text-[0.8125rem] leading-snug shadow-sm">
        {template.headerMedia && (
          <HeaderMedia template={template} override={headerImageUrl} />
        )}
        {template.headerText && (
          <p className="px-1 font-semibold">
            <Text parts={previewParts(template.headerText, values, 'header')} />
          </p>
        )}
        <p className="px-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {template.bodyText ? (
            <Text parts={previewParts(template.bodyText, values)} />
          ) : (
            renderTemplatePreview(template, values)
          )}
        </p>
        {template.footerText && (
          <p className="text-muted-foreground px-1 text-xs">{template.footerText}</p>
        )}
        <p className="text-muted-foreground flex items-center justify-end gap-1 px-1 text-[0.6875rem]">
          {time} <CheckCheck className="size-3.5 text-sky-500" aria-hidden />
        </p>
      </div>
      {template.buttons.length > 0 && (
        <ul className="mt-1 space-y-1">
          {template.buttons.map((b) => {
            const Icon = buttonIcon(b.type);
            return (
              <li
                key={b.index}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-[0.8125rem] font-medium text-sky-600 shadow-sm"
              >
                <Icon className="size-3.5" aria-hidden /> {b.text}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
