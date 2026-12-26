'use client';

import { PackSelect, repack } from './pack-unit';
import type { ReturnableDto, ReturnKind } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDebounced } from '@/hooks/use-debounced';
import { ApiError } from '@/lib/api/client';
import { useMasters } from '@/lib/api/inventory';
import { useCreateReturn, useReturnable, useReturnOrders } from '@/lib/api/returns';
import { formatQty, parseQty } from '@/lib/stocks';
import { SearchSelect } from './search-select';

const sel = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm';
export const RETURN_TITLE: Record<ReturnKind, string> = { CUSTOMER: 'Return from customer / project', VENDOR: 'Return to vendor' };

/** Pick a sales or purchase order by number, customer/vendor or project. */
export function ReturnOrderPicker({ kind, value, onPick }: { kind: ReturnKind; value: string; onPick: (id: string, label: string) => void }) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const orders = useReturnOrders(kind, useDebounced(search.trim(), 200), open);
  return (
    <SearchSelect
      id="ret-order"
      value={value}
      placeholder={kind === 'CUSTOMER' ? 'Pick a sales order' : 'Pick a purchase order'}
      search={search}
      onSearch={setSearch}
      onOpenChange={setOpen}
      loading={orders.isFetching}
      options={(orders.data ?? []).map((o) => ({
        id: o.id,
        label: `${o.number} · ${o.partyName}`,
        hint: o.projectName ?? undefined,
      }))}
      onPick={(o) => onPick(o.id, o.label)}
    />
  );
}

interface Row {
  qty: string;
  damaged: string;
  locationId: string;
  /** Quantities are typed in packs. */
  packed?: boolean;
}

function ReturnForm({ data, onClose }: { data: ReturnableDto; onClose: () => void }) {
  const customer = data.kind === 'CUSTOMER';
  const locations = useMasters('location', { enabled: customer });
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [reason, setReason] = useState('');
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const create = useCreateReturn();

  const lines = data.lines.map((l) => {
    const row = rows[l.variantId] ?? { qty: '', damaged: '', locationId: l.racks.length === 1 ? l.racks[0]!.locationId : '' };
    const size = row.packed ? (l.packSize ?? 1) : 1;
    // In pieces from here on.
    const inPieces = (text: string) => {
      const n = text.trim() === '' ? 0 : parseQty(text);
      return n === null ? null : n * size;
    };
    const q = inPieces(row.qty);
    const damaged = inPieces(row.damaged);
    const rackFree = l.racks.find((r) => r.locationId === row.locationId)?.free ?? 0;
    const tooMany = q !== null && (q > l.returnable || (!customer && row.locationId !== '' && q > rackFree));
    const valid = q !== null && damaged !== null && !tooMany && damaged <= q && (q === damaged || row.locationId !== '');
    return { l, row, q: q ?? 0, damaged: damaged ?? 0, tooMany, valid };
  });
  const filled = lines.filter((x) => x.row.qty.trim() !== '' && x.q > 0);
  const ready = filled.length > 0 && lines.every((x) => x.row.qty.trim() === '' || x.valid);
  const set = (variantId: string, row: Row) => setRows({ ...rows, [variantId]: row });

  function submit() {
    setError(null);
    create.mutate(
      {
        kind: data.kind,
        orderId: data.id,
        reason: reason.trim() || null,
        expectReplacement: replace,
        requestId,
        lines: filled.map((x) => ({
          variantId: x.l.variantId,
          quantity: x.q,
          damaged: x.damaged,
          locationId: x.q > x.damaged ? x.row.locationId : null,
        })),
      },
      {
        onSuccess: (r) => {
          toast.success(r.replacementNumber ? `${r.number} saved. Waiting for ${r.replacementNumber}.` : `${r.number} saved`);
          onClose();
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !create.isPending) submit();
      }}
    >
      {data.lines.length === 0 && <p className="text-muted-foreground text-sm">Nothing on this order has moved yet.</p>}
      <div className="space-y-4">
        {lines.map(({ l, row, tooMany }) => (
          <div key={l.variantId} className="space-y-2 border-b pb-3 last:border-b-0">
            <div>
              <p className="text-sm font-medium break-words">{l.label}</p>
              <p className="text-muted-foreground text-xs">
                {l.code} · {customer ? 'delivered' : 'received'} {formatQty(l.shipped)} {l.unit}
                {l.returned > 0 && ` · returned ${formatQty(l.returned)}`} · can return {formatQty(l.returnable)}
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">
                Quantity
                <Input
                  aria-label={`Return ${l.code}`}
                  aria-invalid={tooMany}
                  className="w-24 text-right"
                  inputMode="decimal"
                  disabled={l.returnable <= 0}
                  value={row.qty}
                  onChange={(e) => set(l.variantId, { ...row, qty: e.target.value })}
                />
              </label>
              {!!l.packSize && (
                <div className="w-36">
                  <PackSelect label={`Unit ${l.code}`} per={l.packSize} packName={l.packName ?? null} unit={l.unit} packed={!!row.packed} onChange={(packed) => set(l.variantId, { ...row, packed, qty: repack(row.qty, l.packSize!, packed), damaged: repack(row.damaged, l.packSize!, packed) })} />
                </div>
              )}
              {customer && (
                <label className="text-xs">
                  Of it damaged
                  <Input
                    aria-label={`Damaged ${l.code}`}
                    className="w-24 text-right"
                    inputMode="decimal"
                    disabled={l.returnable <= 0}
                    value={row.damaged}
                    onChange={(e) => set(l.variantId, { ...row, damaged: e.target.value })}
                  />
                </label>
              )}
              <label className="min-w-40 flex-1 text-xs">
                {customer ? 'Put into' : 'Take from'}
                <select
                  aria-label={`Location for ${l.code}`}
                  className={sel}
                  disabled={l.returnable <= 0}
                  value={row.locationId}
                  onChange={(e) => set(l.variantId, { ...row, locationId: e.target.value })}
                >
                  <option value="">{!customer && l.racks.length === 0 ? 'No free stock anywhere' : 'Pick a location'}</option>
                  {customer
                    ? (locations.data?.items ?? []).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.fullName}
                        </option>
                      ))
                    : l.racks.map((r) => (
                        <option key={r.locationId} value={r.locationId}>
                          {r.name} ({formatQty(r.free)} free)
                        </option>
                      ))}
                </select>
              </label>
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ret-reason">Reason (optional)</Label>
        <Input id="ret-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        <span>
          Expect replacement
          <span className="text-muted-foreground block text-xs">
            Opens a new waiting {customer ? 'delivery' : 'receipt'} on the same order.
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={create.isPending} onClick={onClose}>
          Close
        </Button>
        <Button type="submit" disabled={!ready || create.isPending}>
          {create.isPending ? 'Saving…' : 'Save return'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Record goods coming back from a customer, or going back to a vendor, against their order. */
export function ReturnDialog({ kind, orderId, onClose }: { kind: ReturnKind; orderId?: string; onClose: () => void }) {
  const [picked, setPicked] = useState<{ id: string; label: string } | null>(null);
  const id = orderId ?? picked?.id ?? null;
  const data = useReturnable(kind, id);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-x-hidden overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{RETURN_TITLE[kind]}</DialogTitle>
          <DialogDescription>
            {data.data
              ? `${data.data.number} · ${data.data.partyName}${data.data.projectName ? ` · ${data.data.projectName}` : ''}. Stock changes as soon as you save.`
              : 'Pick the order the goods belong to.'}
          </DialogDescription>
        </DialogHeader>
        {!orderId && <ReturnOrderPicker kind={kind} value={picked?.label ?? ''} onPick={(id, label) => setPicked({ id, label })} />}
        {data.isError && (
          <p role="alert" className="text-destructive text-sm">
            {data.error instanceof ApiError ? data.error.message : 'Could not load the order.'}
          </p>
        )}
        {id && data.isPending && <p className="text-muted-foreground text-sm">Loading…</p>}
        {data.data && <ReturnForm key={data.data.id} data={data.data} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}
