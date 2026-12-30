'use client';

import type { ReceiptDto } from '@vastu/contracts';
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
import { useMasters, useValidateReceipt } from '@/lib/api/inventory';
import { EarlyWarning, earlyOk } from './early-delivery';
import { formatQty, parseQty } from '@/lib/stocks';

const sel = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm';

/** Say what arrived and where it goes. Less than ordered leaves a backorder receipt for the rest. */
export function ReceiptDialog({ receipt, onClose }: { receipt: ReceiptDto; onClose: () => void }) {
  const [qty, setQty] = useState<Record<string, string>>(
    Object.fromEntries(receipt.lines.map((l) => [l.id, String(l.expected)])),
  );
  const [locationId, setLocationId] = useState('');
  // Goods bought for a customer's order may skip the shelf.
  const [direct, setDirect] = useState(false);
  const [reason, setReason] = useState('');
  const early = direct && !!receipt.directTo?.beforeDispatch;
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const locations = useMasters('location');
  const validate = useValidateReceipt();
  const parsed = receipt.lines.map((l) => ({ l, q: parseQty(qty[l.id] ?? '') }));
  const ready =
    (!early || earlyOk(reason)) &&
    (direct || locationId !== '') &&
    parsed.every((p) => p.q !== null && p.q <= p.l.expected) &&
    parsed.some((p) => (p.q ?? 0) > 0);
  const short = parsed.some(({ l, q }) => q !== l.expected);

  function chooseReceipt(partial: boolean) {
    if (partial === short) return;
    setError(null);
    setQty(Object.fromEntries(receipt.lines.map((l) => [l.id, partial ? '0' : String(l.expected)])));
  }

  function submit() {
    setError(null);
    validate.mutate(
      {
        id: receipt.id,
        body: {
          ...(direct ? { direct: true } : { locationId }),
          ...(early ? { earlyReason: reason.trim() } : {}),
          requestId,
          lines: parsed.map((p) => ({ lineId: p.l.id, quantity: p.q ?? 0 })),
        },
      },
      {
        onSuccess: () => {
          toast.success('Stock received');
          onClose();
        },
        onError: (e) =>
          setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !validate.isPending && !o && onClose()}>
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-x-hidden overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Receive {receipt.number}</DialogTitle>
          <DialogDescription>
            {receipt.purchaseOrderNumber}
            {receipt.vendorName ? ` · ${receipt.vendorName}` : ''}. Enter what actually arrived.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !validate.isPending) submit();
          }}
        >
          <div role="group" aria-label="Receipt type" className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={short ? 'outline' : 'default'}
              aria-pressed={!short} disabled={validate.isPending} onClick={() => chooseReceipt(false)}>
              Receive All
            </Button>
            <Button type="button" size="sm" variant={short ? 'default' : 'outline'}
              aria-pressed={short} disabled={validate.isPending} onClick={() => chooseReceipt(true)}>
              Partly Receive
            </Button>
          </div>
          {short && (
            <p className="text-muted-foreground text-sm">
              Enter only what arrived. Leave other items at 0. The balance stays open in a new receipt.
            </p>
          )}
          <div className="space-y-2">
            {parsed.map(({ l, q }) => (
              <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-48 flex-1">
                  <p className="text-sm font-medium break-words">{l.label}</p>
                  <p className="text-muted-foreground text-xs">
                    {l.code} · ordered {formatQty(l.orderedTotal)} {l.unit}
                    {l.receivedSoFar > 0 && ` · already received ${formatQty(l.receivedSoFar)}`} ·
                    due {formatQty(l.expected)}
                    {short && q !== null && q < l.expected && (
                      <span className="text-foreground font-medium"> · {formatQty(l.expected - q)} {l.unit} pending</span>
                    )}
                  </p>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <Input
                    aria-label={`Received ${l.code}`}
                    aria-invalid={q === null || q > l.expected}
                    onFocus={(e) => e.target.select()}
                    className="w-20 text-right"
                    inputMode="decimal"
                    value={qty[l.id] ?? ''}
                    onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })}
                  />
                  <button
                    type="button"
                    title="Everything that was due"
                    className="text-muted-foreground hover:text-foreground w-14 text-left text-sm tabular-nums"
                    onClick={() => setQty({ ...qty, [l.id]: String(l.expected) })}
                  >
                    / {formatQty(l.expected)}
                  </button>
                </div>
              </div>
            ))}
          </div>
          {receipt.directTo && (
            <fieldset className="space-y-1.5 rounded-lg border p-3">
              <legend className="px-1 text-xs">Where do these go?</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="r-dest"
                  checked={!direct}
                  onChange={() => setDirect(false)}
                />{' '}
                Put away in a location
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="r-dest"
                  checked={direct}
                  onChange={() => setDirect(true)}
                />
                <span>
                  Send straight to the customer / site
                  <span className="text-muted-foreground block text-xs">
                    For {receipt.directTo.customerName} · {receipt.directTo.salesOrderNumber}. It is
                    counted in and straight out, so nothing stays on the shelf.
                  </span>
                </span>
              </label>
            </fieldset>
          )}
          {early && <EarlyWarning reason={reason} onChange={setReason} />}
          {!direct && (
            <div className="space-y-1.5">
              <Label htmlFor="r-loc">Put away in</Label>
              <select
                id="r-loc"
                className={sel}
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
              >
                <option value="">Pick a location</option>
                {(locations.data?.items ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={validate.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || validate.isPending}>
              {validate.isPending ? 'Saving…' : short ? 'Confirm partial receipt' : 'Validate receipt'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
