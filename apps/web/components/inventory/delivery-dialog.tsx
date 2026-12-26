'use client';

import { SizeInput } from './size-inputs';
import type { DeliveryDto } from '@vastu/contracts';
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
import { ApiError } from '@/lib/api/client';
import { useValidateDelivery, useOffcutPreview} from '@/lib/api/inventory';
import { formatQty, parseQty } from '@/lib/stocks';
import { EarlyWarning, earlyOk } from './early-delivery';

type Offcut = { key: string; length: number | null; width: number | null; locationId: string; location: string };

/** Say what is going out. It starts at what is set aside; less leaves a backorder delivery for the rest. */
export function DeliveryDialog({
  delivery,
  onClose,
}: {
  delivery: DeliveryDto;
  onClose: () => void;
}) {
  const [qty, setQty] = useState<Record<string, string>>(
    Object.fromEntries(delivery.lines.map((l) => [l.id, String(l.reserved)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const validate = useValidateDelivery();
  const [reason, setReason] = useState('');
  const early = !!delivery.beforeDispatch;
  const parsed = delivery.lines.map((l) => ({ l, q: parseQty(qty[l.id] ?? '') }));
  // Sheets: what will be left is suggested by the server, and corrected here when the cut went differently.
  const sheets = parsed.filter((p) => p.l.cutWidth && p.q && Number.isInteger(p.q) && p.q <= p.l.reserved);
  const preview = useOffcutPreview(delivery.id, sheets.map((p) => ({ lineId: p.l.id, quantity: p.q as number })));
  const [edits, setEdits] = useState<Record<string, Offcut[]>>({});
  const offcutsOk = Object.values(edits).every((list) => list.every((o) => o.length && o.width));
  const ready =
    (!early || earlyOk(reason)) &&
    offcutsOk &&
    parsed.every((p) => p.q !== null && p.q <= p.l.reserved) && parsed.some((p) => (p.q ?? 0) > 0);
  const short = parsed.some((p) => (p.q ?? 0) < p.l.expected);

  function submit() {
    setError(null);
    validate.mutate(
      {
        id: delivery.id,
        body: { requestId, ...(early ? { earlyReason: reason.trim() } : {}), lines: parsed.map((p) => ({
          lineId: p.l.id,
          quantity: p.q ?? 0,
          ...(edits[p.l.id] ? { offcuts: edits[p.l.id]!.map((o) => ({ length: o.length as number, width: o.width as number, locationId: o.locationId })) } : {}),
        })) },
      },
      {
        onSuccess: () => {
          toast.success('Delivery done');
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
          <DialogTitle>Deliver {delivery.number}</DialogTitle>
          <DialogDescription>
            {delivery.salesOrderNumber}
            {delivery.customerName ? ` · ${delivery.customerName}` : ''}. Only stock that is set
            aside can go out.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !validate.isPending) submit();
          }}
        >
          <div className="space-y-2">
            {delivery.lines.map((l) => {
              const suggested = preview.data?.find((x) => x.lineId === l.id)?.offcuts;
              const shown: Offcut[] | undefined = edits[l.id] ?? suggested?.map((o, i) => ({ ...o, key: `s${i}` }));
              const change = (list: Offcut[]) => setEdits({ ...edits, [l.id]: list });
              return (
              <div key={l.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-48 flex-1">
                  <p className="text-sm font-medium break-words">{l.label}</p>
                  <p className="text-muted-foreground text-xs">
                    {l.code} · ordered {formatQty(l.orderedTotal)} {l.unit}
                    {l.deliveredSoFar > 0 && ` · delivered ${formatQty(l.deliveredSoFar)}`} · going
                    out now {formatQty(l.expected)} · set aside {formatQty(l.reserved)}
                    {l.from.length > 0 &&
                      ` (${l.from.map((f) => `${f.location} ${formatQty(f.quantity)}`).join(', ')})`}
                  </p>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <Input
                    aria-label={`Delivered ${l.code}`}
                    aria-invalid={(parsed.find((p) => p.l.id === l.id)?.q ?? 0) > l.reserved}
                    className="w-20 text-right"
                    inputMode="decimal"
                    value={qty[l.id] ?? ''}
                    onChange={(e) => {
                      setQty({ ...qty, [l.id]: e.target.value });
                      // Another quantity leaves other pieces over.
                      setEdits(Object.fromEntries(Object.entries(edits).filter(([id]) => id !== l.id)));
                    }}
                  />
                  <button
                    type="button"
                    title="All that is set aside"
                    className="text-muted-foreground hover:text-foreground w-14 text-left text-sm tabular-nums"
                    onClick={() => {
                      setQty({ ...qty, [l.id]: String(l.reserved) });
                      setEdits(Object.fromEntries(Object.entries(edits).filter(([id]) => id !== l.id)));
                    }}
                  >
                    / {formatQty(l.reserved)}
                  </button>
                </div>
              </div>
              {!!l.cutWidth && sheets.some((s) => s.l.id === l.id) && shown && (
                <div className="bg-muted space-y-1.5 rounded-md p-3">
                  <p className="text-xs font-medium">{shown.length ? 'Left over, to keep. Change it if the cut went differently.' : 'Nothing is left over.'}</p>
                  {shown.map((o, i) => (
                    <div key={o.key} className="flex flex-wrap items-center gap-2">
                      <SizeInput label={`Leftover ${i + 1} of ${l.code}`} sheet value={o} onChange={(s) => change(shown.map((x) => (x.key === o.key ? { ...x, ...s } : x)))} />
                      <span className="text-muted-foreground text-xs">{o.location}</span>
                      <Button type="button" variant="ghost" size="sm" onClick={() => change(shown.filter((x) => x.key !== o.key))}>Waste</Button>
                    </div>
                  ))}
                  {!!suggested?.length && (
                    <Button type="button" size="sm" variant="outline" onClick={() => change([...shown, { key: `a${Date.now()}`, length: null, width: null, locationId: suggested[0]!.locationId, location: suggested[0]!.location }])}>
                      Another piece
                    </Button>
                  )}
                </div>
              )}
              </div>
              );
            })}
          </div>
          {early && <EarlyWarning reason={reason} onChange={setReason} />}
          {short && ready && (
            <p className="text-muted-foreground text-sm">
              Less than ordered: the rest stays open as a new delivery and fills itself when stock
              arrives.
            </p>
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
              {validate.isPending ? 'Saving…' : early ? 'Deliver anyway' : 'Validate delivery'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
