'use client';

import { Download } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ApiError, apiBlob } from '@/lib/api/client';

/** Download as a PDF or an Excel (CSV) file. The server builds the file; this saves it. */
export function DownloadMenu({
  path,
  query,
  label = 'Download',
  name = 'download',
}: {
  /** The download endpoint under /api, e.g. `/inventory/purchase-orders/ID/download`. */
  path: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  label?: string;
  /** The file name, without the extension. */
  name?: string;
}) {
  const [busy, setBusy] = useState(false);

  async function get(format: 'pdf' | 'csv') {
    setBusy(true);
    try {
      const blob = await apiBlob(path, { query: { ...query, format } });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'The file could not be made. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={busy}>
          <Download /> {busy ? 'Preparing…' : label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void get('pdf')}>PDF</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void get('csv')}>Excel (CSV)</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
