'use client';

import { CutDelivery, cutBody, cutState, type CutState } from './cut-delivery';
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
import { useValidateDelivery } from '@/lib/api/inventory';
import { formatQty, parseQty } from '@/lib/stocks';
import { EarlyWarning, earlyOk } from './early-delivery';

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
  const [cuts, setCuts] = useState<Record<string, CutState>>(() => Object.fromEntries(delivery.lines.filter((l) => l.cutTo).map((l) => [l.id, cutState(l)])));
  // Cut lines that go out, with what is still missing on each.
  const said = new Map(parsed.filter((p) => p.l.cutTo && (p.q ?? 0) > 0).map((p) => [p.l.id, cutBody(cuts[p.l.id]!)]));
  const ready =
    (!early || earlyOk(reason)) &&
    [...said.values()].every((x) => 'body' in x) &&
    parsed.every((p) => p.q !== null && p.q <= p.l.reserved && (!p.l.cutTo || Number.isInteger(p.q))) && parsed.some((p) => (p.q ?? 0) > 0);
  const short = parsed.some((p) => (p.q ?? 0) < p.l.expected);

  function submit() {
    setError(null);
    validate.mutate(
      {
        id: delivery.id,
        body: { requestId, ...(early ? { earlyReason: reason.trim() } : {}), lines: parsed.map((p) => {
          const c = said.get(p.l.id);
          return { lineId: p.l.id, quantity: p.q ?? 0, ...(c && 'body' in c ? c.body : {}) };
        }) },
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
            aside can go out. Cut pieces are typed in below.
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
              const c = said.get(l.id);
              return (
              <div key={l.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-48 flex-1">
                  <p className="text-sm font-medium break-words">{l.label}</p>
                  <p className="text-muted-foreground text-xs">
                    {l.code} · ordered {formatQty(l.orderedTotal)} {l.unit}
                    {l.deliveredSoFar > 0 && ` · delivered ${formatQty(l.deliveredSoFar)}`} · going
                    out now {formatQty(l.expected)}
                    {!l.cutTo && ` · set aside ${formatQty(l.reserved)}`}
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
                    onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })}
                  />
                  <button
                    type="button"
                    title={l.cutTo ? 'All the pieces' : 'All that is set aside'}
                    className="text-muted-foreground hover:text-foreground w-14 text-left text-sm tabular-nums"
                    onClick={() => setQty({ ...qty, [l.id]: String(l.reserved) })}
                  >
                    / {formatQty(l.reserved)}
                  </button>
                </div>
              </div>
              {l.cutTo && (parsed.find((p) => p.l.id === l.id)?.q ?? 0) > 0 && (
                <>
                  <CutDelivery line={l} state={cuts[l.id]!} onChange={(s) => setCuts({ ...cuts, [l.id]: s })} />
                  {c && 'error' in c && <p className="text-muted-foreground text-xs">{c.error}</p>}
                </>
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
