'use client';

import { CutFields, unitsOf, unitsOk } from '@/components/inventory/cut-fields';
import { blankDims, boxOf, dimsOf, type DimsValue } from '@/components/inventory/size-inputs';
import {
  BOQ_GROUPS,
  BOQ_GROUP_LABEL,
  type BoqDto,
  type BoqGroup,
  type BoqLineDto,
  type CatalogVariantDto, boxKey } from '@vastu/contracts';
import { FileDown, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/common/error-state';
import { useDebounced } from '@/hooks/use-debounced';
import { ApiError } from '@/lib/api/client';
import { openBoqPdf, useBoq, useBoqProducts, useCreateBoqOrders, useSaveBoq } from '@/lib/api/boq';
import { formatQty } from '@/lib/stocks';

/** The fields of a line the user edits; the rest (stock, vendor …) is read from the server. */
type Row = Pick<BoqLineDto, 'variantId' | 'code' | 'label' | 'unit' | 'group' | 'quantity' | 'discountPercent' | 'freeQuantity' | 'note'> &
  Partial<Pick<BoqLineDto, 'free' | 'incoming' | 'status' | 'shortfall'>> & {
    key: string;
    /** Set when the line is cut; the quantity then counts pieces. */
    cut: DimsValue | null;
    units: string;
  };

let seq = 0;
const withKey = ({ cutTo, cutUnits, ...l }: BoqLineDto): Row => ({ ...l, key: `${l.variantId}:${boxKey(cutTo)}`, cut: cutTo ? dimsOf(cutTo) : null, units: cutUnits != null ? String(cutUnits) : '' });
const rowOk = (r: Row) => r.quantity > 0 && (!r.cut || (Number.isInteger(r.quantity) && !!boxOf(r.cut) && unitsOk(r.units)));

const CHIP = {
  AVAILABLE: { label: 'Available', cls: 'bg-success-soft text-success' },
  PARTIAL: { label: 'Partial', cls: 'bg-warning-soft text-warning' },
  NONE: { label: 'None', cls: 'bg-danger-soft text-danger' },
} as const;

const fail = (e: unknown, fallback: string) => toast.error(e instanceof ApiError ? e.message : fallback);
const SELECT = 'border-input bg-card h-8 rounded-md border px-1.5 text-xs';

/** The project's bill of quantities: catalog products with live stock. Opens inside the BOQ to-do. */
export function BoqPanel({ projectId }: { projectId: string }) {
  const q = useBoq(projectId);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-32 w-full rounded-xl" />;
  return <Editor key={q.dataUpdatedAt} projectId={projectId} boq={q.data} />;
}

function Editor({ projectId, boq }: { projectId: string; boq: BoqDto }) {
  const save = useSaveBoq(projectId);
  const orders = useCreateBoqOrders(projectId);
  const [rows, setRows] = useState<Row[]>(() => boq.lines.map(withKey));
  const editable = boq.canEdit;
  const dirty = JSON.stringify(rows.map(strip)) !== JSON.stringify(boq.lines.map((l) => strip(withKey(l))));

  const change = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = (v: CatalogVariantDto) =>
    setRows((rs) =>
      // The same product may be listed again once the first line is cut to a size.
      rs.some((r) => r.variantId === v.variantId && !r.cut)
        ? rs
        : [...rs, { key: `new-${++seq}`, variantId: v.variantId, code: v.code, label: v.label, unit: v.unit, group: 'MATERIAL', quantity: 1, discountPercent: 0, freeQuantity: 0, note: null, cut: null, units: '' }],
    );

  function persist() {
    save.mutate(
      {
        lines: rows.map((r) => ({
          variantId: r.variantId,
          cutTo: r.cut ? boxOf(r.cut) : null,
          cutUnits: r.cut ? unitsOf(r.units) : null,
          group: r.group,
          quantity: r.quantity,
          discountPercent: r.discountPercent,
          freeQuantity: Math.min(r.freeQuantity, r.quantity),
          note: r.note,
        })),
      },
      { onSuccess: () => toast.success('BOQ saved'), onError: (e) => fail(e, 'Couldn’t save the BOQ.') },
    );
  }

  return (
    <section aria-label="BOQ" className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Products needed</h3>
        {boq.locked && <Badge variant="secondary">Locked: reopen the to-do to change</Badge>}
        {editable && <ProductAdder projectId={projectId} onPick={add} />}
      </div>

      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">No products yet. Add what this project needs from the catalog.</p>
      ) : (
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.key} className={r.cut ? 'grid gap-2 py-2 text-sm' : 'grid gap-2 py-2 text-sm sm:grid-cols-[1fr_auto]'}>
              <div className="min-w-0">
                <p className="truncate font-medium">{r.label}</p>
                <p className="text-muted-foreground text-xs">
                  {r.code}
                  {r.free !== undefined && (
                    <>
                      {' · '}
                      {formatQty(r.free)} free
                      {r.incoming ? `, ${formatQty(r.incoming)} on order` : ''}
                    </>
                  )}
                </p>
                {r.cut && (
                  <CutFields label={`Cut ${r.label}`} cut={r.cut} units={r.units} unit={r.unit} disabled={!editable} onCut={(p) => change(r.key, { cut: { ...r.cut!, ...p } })} onUnits={(units) => change(r.key, { units })} />
                )}
                {editable && (
                  <button type="button" className="text-primary mt-1 text-xs underline" onClick={() => change(r.key, r.cut ? { cut: null, units: '' } : { cut: blankDims() })}>
                    {r.cut ? 'Not cut' : 'Cut to size'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {r.status && !dirty && (
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CHIP[r.status].cls}`}>
                    {CHIP[r.status].label}
                    {r.status === 'PARTIAL' ? `, ${formatQty(r.shortfall ?? 0)} short` : ''}
                  </span>
                )}
                <select aria-label="Group" className={SELECT} disabled={!editable} value={r.group} onChange={(e) => change(r.key, { group: e.target.value as BoqGroup })}>
                  {BOQ_GROUPS.map((g) => (
                    <option key={g} value={g}>{BOQ_GROUP_LABEL[g]}</option>
                  ))}
                </select>
                <Input aria-label="Quantity" type="number" min={0.001} step="any" className="h-8 w-20" disabled={!editable} value={r.quantity} onChange={(e) => change(r.key, { quantity: Number(e.target.value) })} />
                <span className="text-muted-foreground text-xs">{r.cut ? 'pieces' : (r.unit ?? '')}</span>
                <Input aria-label="Discount %" type="number" min={0} max={100} className="h-8 w-16" disabled={!editable} value={r.discountPercent} onChange={(e) => change(r.key, { discountPercent: Math.round(Number(e.target.value)) })} />
                <span className="text-muted-foreground text-xs">% off</span>
                {editable && (
                  <Button size="icon" variant="ghost" aria-label={`Remove ${r.label}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editable && (
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={!dirty || save.isPending || !rows.every(rowOk)} onClick={persist}>
            Save BOQ
          </Button>
          {dirty && <span className="text-muted-foreground text-xs">Unsaved changes</span>}
        </div>
      )}
      {rows.length > 0 && !dirty && (
        <Button size="sm" variant="outline" onClick={() => openBoqPdf(projectId).catch((e) => fail(e, 'Couldn’t make the PDF.'))}>
          <FileDown /> Download PDF
        </Button>
      )}

      {boq.withoutVendor.length > 0 && !boq.orders && (
        <p className="text-warning text-xs">Needs a preferred vendor on the product before ordering: {boq.withoutVendor.join(', ')}.</p>
      )}

      {boq.orders ? (
        <div className="bg-muted/50 space-y-1 rounded-lg p-2 text-sm">
          <p className="font-medium">Orders made</p>
          {boq.orders.salesOrder && (
            <p>
              Sales: <Link className="text-primary underline" href={`/inventory/sales/${boq.orders.salesOrder.id}`}>{boq.orders.salesOrder.number}</Link>{' '}
              <span className="text-muted-foreground text-xs">{boq.orders.salesOrder.status}</span>
            </p>
          )}
          {boq.orders.purchaseOrders.map((p) => (
            <p key={p.id}>
              Purchase: <Link className="text-primary underline" href={`/inventory/purchase/${p.id}`}>{p.number}</Link> · {p.vendorName}{' '}
              <span className="text-muted-foreground text-xs">{p.status}</span>
            </p>
          ))}
        </div>
      ) : (
        boq.canOrder &&
        !dirty && (
          <div className="space-y-1">
            <Button size="sm" variant="outline" disabled={orders.isPending || boq.withoutVendor.length > 0} onClick={() => orders.mutate(undefined, { onSuccess: () => toast.success('Quotations made. Nothing is confirmed yet.'), onError: (e) => fail(e, 'Couldn’t make the orders.') })}>
              Create orders
            </Button>
            <p className="text-muted-foreground text-xs">Makes a sales quotation for the customer, and a purchase quotation per vendor for what is short. You confirm them in Inventory.</p>
          </div>
        )
      )}
    </section>
  );
}

const strip = (r: Row) => ({ v: r.variantId, c: r.cut, u: r.units, g: r.group, q: r.quantity, d: r.discountPercent, f: r.freeQuantity, n: r.note });

function ProductAdder({ projectId, onPick }: { projectId: string; onPick: (v: CatalogVariantDto) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const search = useDebounced(text.trim(), 200);
  const products = useBoqProducts(projectId, search, open);
  const items = products.data ?? [];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" className="ml-auto">
          <Plus /> Add product
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(28rem,90vw)] p-2" align="end">
        <Input autoFocus aria-label="Search products" placeholder="Search name or code" value={text} onChange={(e) => setText(e.target.value)} />
        <ul role="listbox" className="mt-2 max-h-64 overflow-y-auto">
          {items.length === 0 && <li className="text-muted-foreground px-2 py-3 text-center text-sm">{products.isPending ? 'Searching…' : 'No product found'}</li>}
          {items.map((i) => (
            <li key={i.variantId} role="option" aria-selected={false}>
              <button type="button" className="hover:bg-accent flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm" onClick={() => { onPick(i); setOpen(false); setText(''); }}>
                <span className="min-w-0 truncate">{i.label}<span className="text-muted-foreground ml-2 text-xs">{i.code}</span></span>
                <span className="text-muted-foreground shrink-0 text-xs">{formatQty(i.free)} free</span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
