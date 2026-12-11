'use client';

import { stateLabel, type HolidayDto, type HolidaysBulkResultDto } from '@vastu/contracts';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useSaveHolidaysBulk } from '@/lib/api/hr-attendance';
import { parseCsv } from '@/lib/csv';
import { downloadText } from '@/lib/download';
import {
  HOLIDAY_TEMPLATE_CSV,
  IMPORT_BATCH,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  buildHolidayTemplateXlsx,
  importableRows,
  mapHolidayTable,
  readXlsxTable,
  toBody,
  type HolidayImportTable,
} from '@/lib/holiday-import';
import { cn } from '@/lib/utils';

const PREVIEW_ROWS = 15;

interface Outcome {
  created: number;
  /** Rows the API did not save, in file-line terms. */
  skipped: Array<{ line: number; name: string; why: string }>;
}

function saveBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Import holidays from a CSV or Excel file: template, preview with a problem per row, then one request per 100 rows. */
export function HolidayImportDialog({
  existing,
  onClose,
}: {
  existing: HolidayDto[];
  onClose: () => void;
}) {
  const [file, setFile] = useState<{ name: string; data: HolidayImportTable } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const bulk = useSaveHolidaysBulk();
  const busy = progress !== null;

  function reset() {
    setFile(null);
    setError(null);
    setOutcome(null);
    setProgress(null);
  }
  function close() {
    if (!busy) onClose();
  }

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    if (f.size > IMPORT_MAX_BYTES) return setError('That file is over 2 MB. Split it into smaller files.');
    const xlsx = /\.xlsx$/i.test(f.name);
    if (!xlsx && !/\.csv$/i.test(f.name) && !f.type.includes('csv') && !f.type.startsWith('text/'))
      return setError('Please choose a .csv or .xlsx file. An older .xls needs File → Save as → .xlsx or CSV.');
    let table;
    try {
      table = xlsx ? await readXlsxTable(f) : parseCsv(await f.text());
    } catch {
      return setError('That file could not be read. Is it a valid .xlsx or .csv?');
    }
    if (table.length < 2)
      return setError('That file has no rows. It needs a header line and at least one holiday.');
    // The year's existing list is the file's baseline for "already there"; other years are checked by the server.
    const data = mapHolidayTable(table, existing);
    if (data.missing.length)
      return setError(
        `The file needs a ${data.missing.map((m) => (m === 'date' ? 'date' : 'name')).join(' and ')} column. Download the template to see the layout.`,
      );
    if (data.rows.length > IMPORT_MAX_ROWS)
      return setError(`That file has ${data.rows.length} rows. The limit is ${IMPORT_MAX_ROWS} per file.`);
    if (data.rows.length === 0) return setError('That file has a header but no holidays.');
    setFile({ name: f.name, data });
  }

  async function run() {
    if (!file) return;
    const rows = importableRows(file.data.rows);
    const total: Outcome = { created: 0, skipped: [] };
    setError(null);
    try {
      for (let start = 0; start < rows.length; start += IMPORT_BATCH) {
        setProgress({ done: start, total: rows.length });
        const batch = rows.slice(start, start + IMPORT_BATCH);
        const res: HolidaysBulkResultDto = await bulk.mutateAsync(batch.map(toBody));
        total.created += res.created;
        for (const r of res.results) {
          if (r.status === 'created') continue;
          const src = batch[r.row - 1];
          total.skipped.push({ line: src?.line ?? r.row, name: src?.name ?? '', why: r.message ?? r.status });
        }
      }
      setOutcome(total);
    } catch (e) {
      const saved = total.created > 0 ? ` ${total.created} holidays were already added.` : '';
      setError((e instanceof ApiError ? e.message : 'Something went wrong.') + saved);
      if (total.created > 0) setOutcome(total);
    } finally {
      setProgress(null);
    }
  }

  const data = file?.data;
  const problemCount = data ? data.rows.filter((r) => r.problems.length > 0).length : 0;
  const ready = data ? data.rows.length - problemCount : 0;

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import holidays from CSV or Excel</DialogTitle>
          <DialogDescription>
            Columns: date and name are required. Optional: states (codes or names, separated by commas;
            empty = everyone). Dates as YYYY-MM-DD or DD/MM/YYYY. Holidays
            already there are skipped, never changed.
          </DialogDescription>
        </DialogHeader>

        {outcome ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-success-soft text-success rounded-xl p-3 text-center">
                <p className="tabular text-2xl font-semibold">{outcome.created}</p>
                <p className="text-xs font-medium">Added</p>
              </div>
              <div className="bg-warning-soft text-warning rounded-xl p-3 text-center">
                <p className="tabular text-2xl font-semibold">{outcome.skipped.length}</p>
                <p className="text-xs font-medium">Not added</p>
              </div>
            </div>
            {error && (
              <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
                {error}
              </p>
            )}
            {outcome.skipped.length > 0 && (
              <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border text-sm">
                {outcome.skipped.map((s, i) => (
                  <li key={i} className="flex gap-3 px-3 py-2">
                    <span className="text-muted-foreground tabular w-14 shrink-0 text-xs">Line {s.line}</span>
                    <span className="min-w-0">
                      {s.name}: {s.why}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </div>
        ) : !data ? (
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void pick(e.dataTransfer.files[0]);
              }}
              className={cn(
                'flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors',
                dragOver ? 'border-primary bg-primary-soft' : 'border-border',
              )}
            >
              <Upload className="text-muted-foreground size-6" aria-hidden />
              <p className="font-medium">Drop a CSV or Excel file here</p>
              <p className="text-muted-foreground text-xs">
                .csv or .xlsx · up to {IMPORT_MAX_ROWS.toLocaleString('en-IN')} rows · 2 MB
              </p>
              <Button variant="outline" onClick={() => input.current?.click()}>
                Choose file
              </Button>
              <input
                ref={input}
                type="file"
                accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                aria-label="CSV or Excel file"
                onChange={(e) => {
                  void pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
            {error && (
              <p role="alert" className="text-danger text-sm">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-x-4">
              <Button
                variant="link"
                className="px-0"
                onClick={() => downloadText('holidays-template.csv', HOLIDAY_TEMPLATE_CSV)}
              >
                <Download /> Download CSV template
              </Button>
              <Button
                variant="link"
                className="px-0"
                onClick={async () => saveBlob('holidays-template.xlsx', await buildHolidayTemplateXlsx())}
              >
                <Download /> Download Excel template
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <FileSpreadsheet className="text-primary size-4" aria-hidden />
              <span className="font-medium">{file.name}</span>
              <span className="text-muted-foreground">
                · {data.rows.length} {data.rows.length === 1 ? 'row' : 'rows'}
                {problemCount > 0 && <span className="text-warning"> · {problemCount} with problems</span>}
              </span>
              <Button variant="ghost" size="sm" className="ml-auto" disabled={busy} onClick={reset}>
                Choose another file
              </Button>
            </div>
            {data.ignored.length > 0 && (
              <p className="text-muted-foreground text-xs">
                Not imported (no matching field): {data.ignored.join(', ')}
              </p>
            )}
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">Line</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Holiday</TableHead>
                    <TableHead className="hidden sm:table-cell">Applies to</TableHead>
                    <TableHead>Check</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.slice(0, PREVIEW_ROWS).map((r) => (
                    <TableRow key={r.line}>
                      <TableCell className="text-muted-foreground tabular">{r.line}</TableCell>
                      <TableCell className="tabular">{r.date ?? '—'}</TableCell>
                      <TableCell>
                        {r.name || '—'}
                      </TableCell>
                      <TableCell className="text-muted-foreground hidden sm:table-cell">
                        {r.states.length ? r.states.map(stateLabel).join(', ') : 'All states'}
                      </TableCell>
                      <TableCell>
                        {r.problems.length === 0 ? (
                          <CheckCircle2 className="text-success size-4" aria-label="Looks fine" />
                        ) : (
                          <span className="text-danger inline-flex items-center gap-1 text-xs">
                            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                            {r.problems.join('; ')}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {data.rows.length > PREVIEW_ROWS && (
                <p className="text-muted-foreground border-t px-3 py-2 text-xs">
                  Showing the first {PREVIEW_ROWS} of {data.rows.length} rows
                  {problemCount > 0 && '. Rows with problems are left out of the import'}.
                </p>
              )}
            </div>
            {error && (
              <p role="alert" className="text-danger text-sm">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={close} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={run} disabled={busy || ready === 0}>
                {busy
                  ? `Importing… ${progress.done} of ${progress.total}`
                  : `Import ${ready} ${ready === 1 ? 'holiday' : 'holidays'}`}
              </Button>
            </DialogFooter>
            {problemCount > 0 && (
              <p className="text-muted-foreground -mt-2 text-right text-xs">
                Rows with problems are left out. Fix them in the file and import again. Months whose
                payroll is finalized are reported after the import.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
