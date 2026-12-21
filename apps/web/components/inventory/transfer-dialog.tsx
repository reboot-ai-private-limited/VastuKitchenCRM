'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useCreateTransfer, useMasters } from '@/lib/api/inventory';
import { formatQty, parseQty } from '@/lib/stocks';
import { VariantPicker } from './variant-picker';

const sel = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm';
interface Row { key: string; variantId: string; label: string; quantity: string; max: number }
let seq = 0;
const blank = (): Row => ({ key: `t${++seq}`, variantId: '', label: '', quantity: '1', max: Infinity });

/** A move already half filled in: this item, out of this location. */
export interface TransferStart { fromLocationId: string; variantId: string; label: string; free: number }

/** Move stock from one location to another (Rack 1 → Quality area). Only stock that is free can move. */
export function TransferDialog({ onClose, start }: { onClose: () => void; start?: TransferStart }) {
  const locations = useMasters('location');
  const create = useCreateTransfer();
  const [from, setFrom] = useState(start?.fromLocationId ?? '');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Row[]>(() => [
    start ? { ...blank(), variantId: start.variantId, label: start.label, max: start.free } : blank(),
  ]);
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const parsed = rows.map((r) => ({ r, q: parseQty(r.quantity) }));
  const ids = rows.map((r) => r.variantId).filter(Boolean);
  const ready = from !== '' && to !== '' && from !== to && parsed.every((p) => p.r.variantId && p.q !== null && p.q > 0 && p.q <= p.r.max) && new Set(ids).size === ids.length;
  const places = locations.data?.items ?? [];

  function submit() {
    setError(null);
    create.mutate(
      { fromLocationId: from, toLocationId: to, note: note.trim() || null, requestId, lines: parsed.map((p) => ({ variantId: p.r.variantId, quantity: p.q ?? 0 })) },
      {
        onSuccess: (t) => { toast.success(`Moved (${t.number})`); onClose(); },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !create.isPending && !o && onClose()}>
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-x-hidden overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Move stock</DialogTitle>
          <DialogDescription>From one location to another. The total does not change.</DialogDescription>
        </DialogHeader>
        <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !create.isPending) submit(); }}>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="t-from">From</Label>
              <select
                id="t-from"
                className={sel}
                value={from}
                onChange={(e) => {
                  // The products on the lines were picked from the old place: start them over.
                  if (rows.some((r) => r.variantId)) setRows([blank()]);
                  setFrom(e.target.value);
                  if (e.target.value === to) setTo('');
                }}
              >
                <option value="">Pick a location</option>
                {places.map((l) => <option key={l.id} value={l.id}>{l.fullName}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-to">To</Label>
              <select id="t-to" className={sel} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">Pick a location</option>
                {places.filter((l) => l.id !== from).map((l) => <option key={l.id} value={l.id}>{l.fullName}</option>)}
              </select>
            </div>
          </div>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={r.key} className="flex min-w-0 items-center gap-2">
                <div className="min-w-0 flex-1">
                  <VariantPicker
                    label={`Product ${i + 1}`}
                    value={r.label}
                    disabled={from === ''}
                    placeholder={from === '' ? 'Pick “From” first' : 'Pick a product'}
                    {...(from ? { locationId: from } : {})}
                    onPick={(v) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, variantId: v.variantId, label: v.label, max: v.atLocation ?? Infinity } : x)))}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Input aria-label={`Quantity ${i + 1}`} aria-invalid={parsed[i]?.q != null && parsed[i]!.q! > r.max} className="w-20 text-right" inputMode="decimal" value={r.quantity} onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, quantity: e.target.value } : x)))} />
                  {r.variantId !== '' && Number.isFinite(r.max) && (
                    <button
                      type="button"
                      title="Move all"
                      className="text-muted-foreground hover:text-foreground w-14 text-left text-sm tabular-nums"
                      onClick={() => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, quantity: String(r.max) } : x)))}
                    >
                      / {formatQty(r.max)}
                    </button>
                  )}
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, blank()])}><Plus /> Add product</Button>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-note">Note</Label>
            <Input id="t-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </div>
          {parsed.some((p) => p.q !== null && p.q > p.r.max) && (
            <p role="alert" className="text-destructive text-sm">Only what is free in that location can move: not more than the amount shown for the product.</p>
          )}
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ready || create.isPending}>{create.isPending ? 'Moving…' : 'Move stock'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
