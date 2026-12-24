'use client';

import type { ProductDto, StockAtLocationDto } from '@vastu/contracts';
import { useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useCountStock, useMasters } from '@/lib/api/inventory';
import { formatQty, parseQty } from '@/lib/stocks';

const sel = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm';

/** A recount: say what is really on the shelf; the difference is recorded with who and why. */
export function CountDialog({
  product,
  stock,
  onClose,
  onDamaged,
}: {
  product: ProductDto;
  stock: StockAtLocationDto[];
  onClose: () => void;
  /** The shortfall is damage: record it as that instead. */
  onDamaged: (initial: { variantId: string; locationId: string; quantity: string }) => void;
}) {
  const variants = product.variants.filter((v) => !v.archived);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? '');
  const [locationId, setLocationId] = useState(stock[0]?.locationId ?? '');
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const locations = useMasters('location');
  const count = useCountStock();
  const now = stock.find((s) => s.variantId === variantId && s.locationId === locationId)?.quantity ?? 0;
  const n = parseQty(counted);
  const ready = variantId !== '' && locationId !== '' && n !== null && counted.trim() !== '' && note.trim() !== '';

  function submit() {
    if (n === null) return;
    setError(null);
    count.mutate(
      { variantId, locationId, counted: n, note: note.trim(), requestId },
      {
        onSuccess: (move) => {
          toast.success(move ? 'Count recorded' : 'Nothing changed');
          onClose();
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !count.isPending && !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Recount stock</DialogTitle>
          <DialogDescription>
            Use this to fix a difference found on the shelf. Stock otherwise comes in through receipts and goes out through deliveries.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !count.isPending) submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="c-var">Variant</Label>
            <select id="c-var" className={sel} value={variantId} onChange={(e) => setVariantId(e.target.value)}>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-loc">Location</Label>
            <select id="c-loc" className={sel} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">Pick a location</option>
              {(locations.data?.items ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.fullName}
                </option>
              ))}
            </select>
            {locationId && <p className="text-muted-foreground text-xs">The system has {formatQty(now)} here.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-qty">Counted now</Label>
            <Input id="c-qty" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-note">Why</Label>
            <Input id="c-note" value={note} maxLength={300} placeholder="e.g. miscounted last time" onChange={(e) => setNote(e.target.value)} />
          </div>
          {locationId && n !== null && counted.trim() !== '' && n < now && (
            <p className="text-sm">
              Is it damaged?{' '}
              <button type="button" className="text-primary underline underline-offset-2" onClick={() => onDamaged({ variantId, locationId, quantity: String(Math.round((now - n) * 1000) / 1000) })}>
                Mark it damaged instead
              </button>
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={count.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || count.isPending}>
              Record count
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
