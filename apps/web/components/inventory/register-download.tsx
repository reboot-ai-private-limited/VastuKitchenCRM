'use client';

import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, apiBlob } from '@/lib/api/client';

const thisMonth = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7);

/** The month's stock register as Excel: what was there, added and taken out, day by day. */
export function RegisterDownload() {
  const [month, setMonth] = useState(thisMonth);
  const [busy, setBusy] = useState(false);

  async function get() {
    setBusy(true);
    try {
      const blob = await apiBlob('/inventory/report/register', { query: { month } });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stock-register-${month}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'The file could not be made. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Input type="month" aria-label="Register month" className="h-8 w-40" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value)} />
      <Button variant="outline" size="sm" disabled={busy || !month} onClick={() => void get()}>
        <FileSpreadsheet /> {busy ? 'Preparing…' : 'Monthly register'}
      </Button>
    </div>
  );
}
