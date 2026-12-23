'use client';

import { unitLabel } from '@vastu/contracts';
import type { PublicProposalDto } from '@vastu/contracts';
import { Download, FileSpreadsheet, FileText, Phone, Play } from 'lucide-react';
import { useState } from 'react';
import { MediaViewer, type ViewerItem } from '@/components/common/media-viewer';
import { formatINR } from '@/lib/format';

const SHEETS = ['xls', 'xlsx', 'csv', 'ods'];

/**
 * The customer's view of a proposal: who it is from, what it is, the quoted amount, and every file
 * as a tile that opens full screen (photos zoom, videos play, PDFs show their first page) with a
 * download.
 */
export function PublicFilesProposal({ p, pdfUrl }: { p: PublicProposalDto; pdfUrl?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const first = p.customer.name.split(/\s+/)[0] ?? p.customer.name;
  const items: ViewerItem[] = p.files.map((f) => ({
    kind:
      f.kind === 'IMAGE'
        ? 'IMAGE'
        : f.kind === 'VIDEO'
          ? 'VIDEO'
          : f.kind === 'PDF' && f.previewUrl
            ? 'PDF'
            : 'FILE',
    url: f.url,
    previewUrl: f.previewUrl,
    downloadUrl: f.downloadUrl,
    fileName: f.name,
  }));

  return (
    <article className="bg-card shadow-card overflow-hidden rounded-2xl border">
      <header className="bg-primary text-primary-foreground space-y-1 p-6 sm:p-8">
        <p className="text-sm opacity-80">{p.company.name}</p>
        <h1 className="font-display text-2xl font-semibold sm:text-3xl">{p.title}</h1>
        <p className="text-sm opacity-90">
          For {p.customer.name}
          {p.customer.city ? `, ${p.customer.city}` : ''} · {p.number}
        </p>
      </header>
      <div className="space-y-6 p-6 sm:p-8">
        <p>
          Namaste {first},{' '}
          {p.kind === 'BROCHURE'
            ? 'here are some of our designs for you. Tap any photo to see it full screen.'
            : 'here is your design proposal. Tap any file to see it full screen or download it.'}
        </p>
        {p.quotedAmount !== null && p.items.length === 0 && (
          <div className="bg-primary-soft rounded-xl p-4">
            <p className="text-muted-foreground text-xs uppercase">Quoted amount</p>
            <p className="tabular text-2xl font-semibold">{formatINR(p.quotedAmount)}</p>
          </div>
        )}
        {p.items.length > 0 && (
          <div className="space-y-3">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left text-xs">
                <tr>
                  <th className="py-1 font-normal">Item</th>
                  <th className="py-1 font-normal">Qty</th>
                  <th className="py-1 text-right font-normal">Rate</th>
                  <th className="py-1 text-right font-normal">Amount</th>
                </tr>
              </thead>
              <tbody>
                {p.items.map((i, idx) => (
                  <tr key={idx} className="border-t">
                    <td className="py-1.5">{i.title}</td>
                    <td className="tabular py-1.5">
                      {i.quantity} {unitLabel(i.unit)}
                    </td>
                    <td className="tabular py-1.5 text-right">{formatINR(i.unitPrice)}</td>
                    <td className="tabular py-1.5 text-right">{formatINR(i.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular">{formatINR(p.subtotal)}</dd>
              </div>
              {p.discount > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Discount</dt>
                  <dd className="tabular">− {formatINR(p.discount)}</dd>
                </div>
              )}
              {p.gstPercent > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">GST ({p.gstPercent}%)</dt>
                  <dd className="tabular">{formatINR(p.taxAmount)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t pt-1.5 text-base font-semibold">
                <dt>Total</dt>
                <dd className="tabular">{formatINR(p.total)}</dd>
              </div>
            </dl>
            {pdfUrl && (
              <a
                href={pdfUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary inline-flex items-center gap-1 text-sm font-medium underline"
              >
                <Download className="size-4" aria-hidden /> Download quotation (PDF)
              </a>
            )}
          </div>
        )}
        {p.files.length === 0 ? (
          p.items.length === 0 && (
            <p className="text-muted-foreground text-sm">The files will appear here shortly.</p>
          )
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {p.files.map((f, i) => (
              <li key={f.id} className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setOpen(i)}
                  className="bg-muted focus-visible:ring-ring relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border outline-none focus-visible:ring-2"
                  aria-label={`Open ${f.name}`}
                >
                  {f.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={f.thumbUrl} alt="" className="size-full object-cover" />
                  ) : SHEETS.includes(f.format ?? '') ? (
                    <FileSpreadsheet className="text-success size-8" aria-hidden />
                  ) : (
                    <FileText className="text-muted-foreground size-8" aria-hidden />
                  )}
                  {f.kind === 'VIDEO' && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                      <Play className="size-8 fill-white text-white" aria-hidden />
                    </span>
                  )}
                </button>
                <div className="flex items-center gap-1">
                  <p className="min-w-0 flex-1 truncate text-sm font-medium" title={f.name}>
                    {f.name}
                  </p>
                  <a
                    href={f.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    download
                    aria-label={`Download ${f.name}`}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <Download className="size-4" />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
        <footer className="text-muted-foreground border-t pt-4 text-sm">
          {p.sentBy ? `${p.sentBy.name}, ` : ''}
          {p.company.name}
          {p.company.phone && (
            <a
              href={`tel:${p.company.phone}`}
              className="ml-2 inline-flex items-center gap-1 underline"
            >
              <Phone className="size-3.5" aria-hidden /> {p.company.phone}
            </a>
          )}
        </footer>
      </div>
      {open !== null && (
        <MediaViewer items={items} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </article>
  );
}
