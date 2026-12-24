'use client';

import type { StockImportPreviewDto, StockImportResultDto } from '@vastu/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ApiError, api, apiBlob } from '@/lib/api/client';
import { formatQty } from '@/lib/stocks';

const MAX_BYTES = 4 * 1024 * 1024;
const SHOWN = 100;
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

async function downloadTemplate() {
  try {
    const url = URL.createObjectURL(await apiBlob('/inventory/products/import/template'));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'stock-import-template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    toast.error(message(e));
  }
}

/** Adds many products with their stock from an Excel file: template, preview, then import. */
export function ImportStockDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<StockImportPreviewDto | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Pick<StockImportResultDto, 'created' | 'failed'> | null>(null);

  async function choose(f: File | undefined) {
    if (!f) return;
    setError(null);
    setPreview(null);
    setDone(null);
    if (f.size > MAX_BYTES) return setError('That file is larger than 4 MB.');
    setFile(f);
    setBusy('Reading the file…');
    try {
      setPreview(await api<StockImportPreviewDto>('/inventory/products/import/preview', { method: 'POST', body: f }));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  }

  async function run() {
    if (!file || !preview) return;
    setError(null);
    let created = 0;
    const failed = new Map<string, string>();
    try {
      // The server adds a batch at a time and skips what is already there.
      for (;;) {
        setBusy(`Importing… ${created} of ${preview.items.length}`);
        const r = await api<StockImportResultDto>('/inventory/products/import', { method: 'POST', body: file });
        created += r.created;
        for (const f of r.failed) failed.set(f.name, f.message);
        if (r.remaining === 0 || r.created === 0) break;
      }
      setDone({ created, failed: [...failed].map(([name, text]) => ({ name, message: text })) });
      setPreview(null);
    } catch (e) {
      setError(`${message(e)} ${created} products were added. Choose the file again to add the rest.`);
      setPreview(null);
    } finally {
      setBusy(null);
      void qc.invalidateQueries();
    }
  }

  const newThings = preview
    ? ([
        ['brands', preview.newBrands],
        ['categories', preview.newCategories],
        ['units', preview.newUnits],
        ['racks', preview.newRacks],
      ] as const).filter(([, names]) => names.length > 0)
    : [];

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import stock from Excel</DialogTitle>
          <DialogDescription>
            Adds new products with their stock. Products that are already here are not changed.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void downloadTemplate()}>
            <Download /> Download template
          </Button>
          <Button disabled={!!busy} onClick={() => input.current?.click()}>
            <Upload /> Choose Excel file
          </Button>
          <input
            ref={input}
            type="file"
            accept=".xlsx"
            className="sr-only"
            aria-label="Excel file"
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {file && (
            <span className="text-muted-foreground flex min-w-0 items-center gap-1 text-sm">
              <FileSpreadsheet className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{file.name}</span>
            </span>
          )}
        </div>

        {busy && (
          <p role="status" className="text-muted-foreground text-sm">
            {busy}
          </p>
        )}
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}

        {preview && (
          <div className="space-y-3 text-sm">
            <p className="font-medium">
              {preview.items.length} products ({preview.variants} sizes and colours), {formatQty(preview.quantity)} in
              stock, from {preview.rows} rows.
            </p>
            {preview.existing.length > 0 && (
              <p className="text-muted-foreground">
                {preview.existing.length} already here and will be skipped, including any new sizes of them:{' '}
                {preview.existing.slice(0, 10).join(', ')}
                {preview.existing.length > 10 && '…'}
              </p>
            )}
            {newThings.map(([label, names]) => (
              <p key={label} className="text-muted-foreground">
                {names.length} new {label}: {names.slice(0, 12).join(', ')}
                {names.length > 12 && '…'}
              </p>
            ))}
            {preview.issues.length > 0 && (
              <ul className="border-warning/30 bg-warning-soft/30 max-h-32 overflow-y-auto rounded-lg border p-3">
                {preview.issues.map((i, n) => (
                  <li key={n}>
                    Row {i.line}: {i.message}
                  </li>
                ))}
              </ul>
            )}
            {preview.items.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-lg border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      {['Product', 'Category', 'Unit', 'Sizes', 'Stock'].map((h) => (
                        <th key={h} className="px-2 py-1 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.items.slice(0, SHOWN).map((p) => (
                      <tr key={p.name} className="border-t">
                        <td className="px-2 py-1">{p.name}</td>
                        <td className="px-2 py-1">{p.category}</td>
                        <td className="px-2 py-1">{p.unit}</td>
                        <td className="px-2 py-1 tabular-nums">{p.variants}</td>
                        <td className="px-2 py-1 tabular-nums">{formatQty(p.quantity)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {preview.items.length > SHOWN && (
              <p className="text-muted-foreground text-xs">
                Showing the first {SHOWN} of {preview.items.length}.
              </p>
            )}
          </div>
        )}

        {done && (
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="text-primary size-4" aria-hidden /> {done.created} products added.
            </p>
            {done.failed.map((f) => (
              <p key={f.name} className="text-danger">
                {f.name}: {f.message}
              </p>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" disabled={!!busy} onClick={onClose}>
            {done ? 'Close' : 'Cancel'}
          </Button>
          {preview && preview.items.length > 0 && (
            <Button disabled={!!busy} onClick={() => void run()}>
              Import {preview.items.length} products
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
