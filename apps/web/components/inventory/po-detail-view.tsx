'use client';

import { orderLineTotals, poChargeTotals, poPriceSchema, type CatalogVariantDto, type PurchaseOrderDto, type ReceiptDto } from '@vastu/contracts';
import { ArrowLeft, Plus, Printer, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { ProductDescription } from '@/components/common/product-description';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError, api } from '@/lib/api/client';
import {
  useCatalogVariants,
  useCreatePo,
  useMasters,
  usePoAction,
  usePurchaseOrder,
  useUpdatePo,
} from '@/lib/api/inventory';
import { useCustomer } from '@/lib/api/customers';
import { formatINRWithPaise as formatINR } from '@/lib/format';
import { formatQty, parseQty } from '@/lib/stocks';
import { PoStatusBadge } from './po-status-badge';
import { ReceiptDialog } from './receipt-dialog';
import { ReceiptDetails } from './receipt-details';
import { DownloadMenu } from './download-menu';
import { GstSelect } from './gst-select';
import { VariantPicker } from './variant-picker';
import { HistoryLink } from './history-link';
import { OrderReturns } from './order-returns';
import { ChargesEditor, chargeBody, chargesOk, toChargeRows } from './charges';
import { CustomerPicker } from './customer-picker';
import { FromProject } from './project-source';

function parsePrice(text: string): number | null {
  const value = text.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null;
  const price = Number(value);
  return poPriceSchema.safeParse(price).success ? price : null;
}

const sel = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm disabled:opacity-60';

interface Row {
  key: string;
  variantId: string;
  description?: string;
  label: string;
  unit: string | null;
  quantity: string;
  unitPrice: string;
  gstPercent: number | null;
}
let seq = 0;
const blank = (): Row => ({ key: `n${++seq}`, variantId: '', label: '', unit: null, quantity: '1', unitPrice: '', gstPercent: null });

/** `poId` null = a new quotation. A quotation is editable; once confirmed the page is read-only. */
export function PoDetailView({ poId }: { poId: string | null }) {
  const po = usePurchaseOrder(poId ?? '');
  const params = useSearchParams();
  const code = poId === null ? (params.get('code') ?? '') : '';
  const seedQty = Number(params.get('qty') ?? '');
  const seed = useCatalogVariants(code, code !== '');
  if (poId === null) {
    // Coming from "Order" on a product: start with that product and the suggested quantity.
    if (code !== '' && seed.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
    const hit = seed.data?.find((v) => v.code === code);
    return <PoForm order={null} vendor={params.get('vendor') ?? ''} seed={hit ? { v: hit, quantity: Number.isFinite(seedQty) && seedQty > 0 ? seedQty : 1 } : null} />;
  }
  if (po.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (po.isError) return <ErrorState error={po.error} onRetry={() => po.refetch()} />;
  return <PoForm key={po.data.id + po.data.status} order={po.data} />;
}

function Remaining({ left, closed }: { left: number; closed: boolean }) {
  if (left <= 0) return <span className="text-muted-foreground">✓</span>;
  // On a closed order the rest will not come.
  return <span className={closed ? 'text-muted-foreground' : 'font-medium text-amber-600'}>{closed ? `${formatQty(left)} not received` : formatQty(left)}</span>;
}

function PoForm({ order, seed = null, vendor = '' }: { order: PurchaseOrderDto | null; vendor?: string; seed?: { v: CatalogVariantDto; quantity: number } | null }) {
  const router = useRouter();
  const editable = order === null || order.status === 'QUOTATION';
  const vendors = useMasters('vendor');
  const units = useMasters('unit');
  const unitOptions = units.data?.items ?? [];
  const create = useCreatePo();
  const update = useUpdatePo();
  const action = usePoAction();
  const [vendorId, setVendorId] = useState(order?.vendor.id ?? vendor);
  const [expected, setExpected] = useState(order?.expectedDate ?? '');
  const [note, setNote] = useState(order?.note ?? '');
  const fromBoq = order?.source === 'BOQ';
  const [buyer, setBuyer] = useState(order?.customer ?? null);
  const [projectId, setProjectId] = useState(order?.projectId ?? '');
  const linkable = editable && !fromBoq;
  const customer = useCustomer(buyer?.id ?? '', linkable && buyer !== null);
  const projects = customer.data?.projects ?? [];
  const [rows, setRows] = useState<Row[]>(
    order
      ? order.lines.map((l) => ({
          key: l.id,
          variantId: l.variantId,
          description: l.description,
          label: l.label,
          unit: l.unit,
          quantity: String(l.quantity),
          unitPrice: l.unitPrice.toFixed(2),
          gstPercent: l.gstPercent,
        }))
      : seed
        ? [{ ...blank(), variantId: seed.v.variantId, label: seed.v.label, unit: seed.v.unit, gstPercent: seed.v.gstPercent, quantity: String(seed.quantity), unitPrice: seed.v.costPrice != null ? seed.v.costPrice.toFixed(2) : '' }]
        : [blank()],
  );
  const [chargeRows, setChargeRows] = useState(() => toChargeRows(order?.charges ?? []));
  const [error, setError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState<ReceiptDto | null>(null);
  const pending = create.isPending || update.isPending || action.isPending;

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const parsed = rows.map((r) => ({ r, q: parseQty(r.quantity), p: parsePrice(r.unitPrice) }));
  const [tried, setTried] = useState<'save' | 'confirm' | null>(null);
  // Saving a quotation needs only a vendor and a product on each line; quantity and price can wait until it is confirmed.
  const rowError = (x: (typeof parsed)[number]) => {
    const confirming = tried === 'confirm';
    return {
      product: x.r.variantId ? null : 'Pick a product.',
      qty: x.r.quantity.trim() !== '' && (x.q === null || x.q < 0) ? 'Enter a number.' : confirming && !(x.q !== null && x.q > 0) ? 'Needed to confirm.' : null,
      price: x.r.unitPrice.trim() !== '' && x.p === null ? 'Enter a price with up to 2 decimal places.' : confirming && !(x.p !== null && x.p > 0) ? 'Needed to confirm.' : null,
    };
  };
  const vendorError = vendorId === '' ? 'Pick a vendor.' : null;
  const live = parsed.map((x) => orderLineTotals(x.q ?? 0, x.p ?? 0, x.r.gstPercent ?? 0));
  const extra = poChargeTotals(chargeBody(chargeRows).filter((c) => Number.isInteger(c.amount) && c.amount >= 0));
  const subtotal = order && !editable ? order.subtotal : live.reduce((n, t) => n + t.amount, 0);
  const tax = order && !editable ? order.taxAmount : live.reduce((n, t) => n + t.tax, 0) + extra.tax;
  const charged = order && !editable ? order.chargesAmount : extra.amount;

  const chargeLines = order && !editable ? order.charges : chargeBody(chargeRows).filter((c) => c.label !== '' && Number.isInteger(c.amount) && c.amount >= 0);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
  const body = () => ({
    vendorId,
    expectedDate: expected || null,
    note: note.trim() || null,
    customer: buyer,
    projectId: projectId || null,
    charges: chargeBody(chargeRows),
    lines: parsed.map((x) => ({
      variantId: x.r.variantId,
      unit: x.r.unit || undefined,
      description: x.r.description?.trim() || undefined,
      quantity: x.q ?? 0,
      unitPrice: x.p ?? 0,
      ...(x.r.gstPercent !== null ? { gstPercent: x.r.gstPercent } : {}),
    })),
  });

  function save(then?: 'confirm') {
    setError(null);
    setTried(then ?? 'save');
    const confirming = then === 'confirm';
    const bad = parsed.some((x) => {
      const e = rowError(x);
      return e.product !== null || (x.r.quantity.trim() !== '' && (x.q === null || x.q < 0)) || (x.r.unitPrice.trim() !== '' && x.p === null) ||
        (confirming && !(x.q !== null && x.q > 0 && x.p !== null && x.p > 0));
    });
    if (vendorError !== null || bad || !chargesOk(chargeRows)) return;
    const done = (o: PurchaseOrderDto) => {
      if (then === 'confirm') {
        action.mutate({ id: o.id, action: 'confirm' }, {
          onSuccess: () => { toast.success('Order confirmed'); router.replace(`/inventory/purchase/${o.id}`); },
          onError: fail,
        });
      } else {
        toast.success('Saved');
        if (!order) router.replace(`/inventory/purchase/${o.id}`);
      }
    };
    if (order) update.mutate({ id: order.id, body: body() }, { onSuccess: done, onError: fail });
    else create.mutate(body(), { onSuccess: done, onError: fail });
  }

  async function receive(id: string) {
    try {
      setReceiving(await api<ReceiptDto>(`/inventory/receipts/${id}`));
    } catch (e) {
      fail(e);
    }
  }

  const closedShort = order?.status === 'CLOSED_SHORT';
  const waiting = order?.receipts.filter((r) => r.status === 'READY') ?? [];
  const canCancel = !!order && order.status !== 'RECEIVED' && order.status !== 'CLOSED_SHORT' && order.status !== 'CANCELLED';

  return (
    <PageBody>
      <Link href="/inventory/purchase" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm print:hidden">
        <ArrowLeft className="size-4" /> Purchase
      </Link>
      <div className="print:hidden">
        <PageHeader
          title={order ? order.number : 'New quotation'}
          description={order ? undefined : 'Saved as a quotation. Nothing is counted until you confirm it.'}
          actions={
            <>
              {order && <PoStatusBadge status={order.status} />}
              {order && <HistoryLink search={order.number} />}
              {order && <DownloadMenu path={`/inventory/purchase-orders/${order.id}/download`} name={order.number.replace(/\W+/g, '-')} />}
              {order && (
                <Button variant="outline" onClick={() => window.print()}>
                  <Printer /> Print / PDF
                </Button>
              )}
              {canCancel && (
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    action.mutate({ id: order.id, action: 'cancel' }, { onSuccess: () => toast.success('Order cancelled'), onError: fail })
                  }
                >
                  Cancel order
                </Button>
              )}
              {editable && (
                <>
                  <Button variant="outline" disabled={pending} onClick={() => save()}>
                    Save
                  </Button>
                  <Button disabled={pending} onClick={() => save('confirm')}>
                    Confirm order
                  </Button>
                </>
              )}
              {waiting.map((r) => (
                <Button key={r.id} onClick={() => void receive(r.id)}>
                  Receive {r.number}
                </Button>
              ))}
            </>
          }
        />
      </div>

      <div className="space-y-5 print:hidden">
        <section aria-label="Order details" className="bg-card grid gap-4 rounded-xl border p-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="po-vendor">Vendor</Label>
            <select id="po-vendor" className={sel} disabled={!editable} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">Pick a vendor</option>
              {(vendors.data?.items ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
              {order && !vendors.data?.items.some((v) => v.id === order.vendor.id) && (
                <option value={order.vendor.id}>{order.vendor.name}</option>
              )}
            </select>
            {tried && vendorError && <p role="alert" className="text-destructive text-xs">{vendorError}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-date">Expected on</Label>
            <Input id="po-date" type="date" disabled={!editable} value={expected} onChange={(e) => setExpected(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-note">Note</Label>
            <Input id="po-note" disabled={!editable} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-customer">Customer (optional)</Label>
            {linkable ? (
              <div className="flex items-center gap-1">
                <CustomerPicker
                  id="po-customer"
                  value={buyer?.name ?? ''}
                  onPick={(c) => {
                    setBuyer({ id: c.id, name: c.name, phone: c.phone });
                    setProjectId('');
                  }}
                />
                {buyer && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove customer"
                    onClick={() => {
                      setBuyer(null);
                      setProjectId('');
                    }}
                  >
                    <X className="size-4" />
                  </Button>
                )}
              </div>
            ) : (
              <p className="pt-1.5 text-sm font-medium">{buyer?.name ?? '—'}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-project">Project (optional)</Label>
            {linkable ? (
              <select id="po-project" className={sel} disabled={buyer === null} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">{buyer === null ? 'Pick a customer first' : 'No project'}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            ) : order?.projectId ? (
              <Link href={`/projects/${order.projectId}`} className="text-primary block pt-1.5 text-sm font-medium underline-offset-2 hover:underline">
                {order.projectName ?? 'Open project'}
              </Link>
            ) : (
              <p className="text-muted-foreground pt-1.5 text-sm">—</p>
            )}
          </div>
        </section>

        {fromBoq && <FromProject projectId={order.projectId} projectName={order.projectName} customerName={order.customer?.name ?? order.directTo?.customerName ?? null} />}

        {order?.directTo && (
          <p className="text-muted-foreground text-sm">
            Bought for {order.directTo.customerName} ·{' '}
            <Link href={`/inventory/sales/${order.directTo.salesOrderId}`} className="text-primary underline-offset-2 hover:underline">{order.directTo.salesOrderNumber}</Link>
            . When it arrives you can send it straight to them.
          </p>
        )}
        {order && !editable && order.status !== 'CANCELLED' && (
          <p className="text-muted-foreground text-sm">
            {formatQty(order.lines.reduce((n, l) => n + l.receivedQuantity, 0))} of {formatQty(order.lines.reduce((n, l) => n + l.quantity, 0))} received
            {' · '}
            {formatQty(order.lines.reduce((n, l) => n + Math.max(0, l.quantity - l.receivedQuantity), 0))} {order.status === 'CLOSED_SHORT' ? 'not received (closed)' : 'still to come'}
          </p>
        )}
        <div className="bg-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-64">Product</TableHead>
                <TableHead className="w-28 text-right">{editable ? 'Qty' : 'Ordered'}</TableHead>
                <TableHead className="min-w-28">Unit</TableHead>
                <TableHead className="w-32 text-right">Price (₹)</TableHead>
                <TableHead className="w-24 text-right">GST %</TableHead>
                <TableHead className="w-32 text-right">Total</TableHead>
                {!editable && <><TableHead className="w-24 text-right">Received</TableHead><TableHead className="w-24 text-right">Remaining</TableHead></>}
                {editable && <TableHead className="w-10"><span className="sr-only">Remove</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={r.key}>
                  <TableCell>
                    {editable ? (
                      <VariantPicker
                        label={`Product ${i + 1}`}
                        value={r.label}
                        onPick={(v) =>
                          patch(r.key, {
                            variantId: v.variantId,
                            label: v.label,
                            unit: v.unit,
                            gstPercent: v.gstPercent,
                          })
                        }
                      />
                    ) : (
                      <span className="font-medium">{r.label}</span>
                    )}
                    {editable ? (
                      <ProductDescription
                        index={i}
                        value={r.description ?? ''}
                        onChange={(description) => patch(r.key, { description })}
                      />
                    ) : r.description && (
                      <p className="text-muted-foreground whitespace-pre-wrap break-words text-xs">{r.description}</p>
                    )}
                    {tried && rowError(parsed[i]!).product && <span role="alert" className="text-destructive mt-1 block text-xs">{rowError(parsed[i]!).product}</span>}
                  </TableCell>
                  <TableCell>
                    <Input aria-label={`Quantity ${i + 1}`} aria-invalid={tried !== null && !!rowError(parsed[i]!).qty} className="text-right" disabled={!editable} inputMode="decimal" value={r.quantity} onChange={(e) => patch(r.key, { quantity: e.target.value })} />
                    {tried && rowError(parsed[i]!).qty && <span role="alert" className="text-destructive mt-1 block text-xs">{rowError(parsed[i]!).qty}</span>}
                  </TableCell>
                  <TableCell>
                    {editable ? (
                      <select
                        aria-label={`Unit ${i + 1}`}
                        className={sel}
                        disabled={!r.variantId}
                        value={r.unit ?? ''}
                        onChange={(e) => patch(r.key, { unit: e.target.value })}
                      >
                        {!r.unit && <option value="" disabled>Pick unit</option>}
                        {r.unit && !unitOptions.some((u) => (u.shortName || u.name) === r.unit) && (
                          <option value={r.unit}>{r.unit}</option>
                        )}
                        {unitOptions.map((u) => (
                          <option key={u.id} value={u.shortName || u.name}>{u.name}</option>
                        ))}
                      </select>
                    ) : (r.unit ?? '—')}
                  </TableCell>
                  <TableCell>
                    <Input aria-label={`Price ${i + 1}`} aria-invalid={tried !== null && !!rowError(parsed[i]!).price} className="text-right" disabled={!editable} inputMode="decimal" placeholder="0.00" value={r.unitPrice}
                      onBlur={(e) => {
                        const price = parsePrice(e.target.value);
                        if (price !== null) patch(r.key, { unitPrice: price.toFixed(2) });
                      }} onChange={(e) => patch(r.key, { unitPrice: e.target.value })} />
                    {tried && rowError(parsed[i]!).price && <span role="alert" className="text-destructive mt-1 block text-xs">{rowError(parsed[i]!).price}</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {editable ? (
                      <GstSelect label={`GST ${i + 1}`} value={r.gstPercent} onChange={(g) => patch(r.key, { gstPercent: g })} />
                    ) : (
                      `${r.gstPercent ?? 0}%`
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(live[i]?.total ?? 0)}</TableCell>
                  {!editable && (
                    <>
                      <TableCell className="text-right tabular-nums">{formatQty(order?.lines[i]?.receivedQuantity ?? 0)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Remaining left={(order?.lines[i]?.quantity ?? 0) - (order?.lines[i]?.receivedQuantity ?? 0)} closed={order?.status === 'CLOSED_SHORT'} />
                      </TableCell>
                    </>
                  )}
                  {editable && (
                    <TableCell>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                        <Trash2 />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {editable && (
          <p className="text-muted-foreground text-xs">
            Changing the PO unit does not convert quantities. Stock is received in the product’s original unit.
          </p>
        )}
        {editable && (
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, blank()])}>
            <Plus /> Add line
          </Button>
        )}

        <ChargesEditor rows={chargeRows} onChange={setChargeRows} editable={editable} showErrors={tried !== null} />

        <dl className="bg-card ml-auto w-full max-w-xs space-y-1 rounded-xl border p-4 text-sm">
          {closedShort && order ? (
            <>
              <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal received</dt><dd className="tabular-nums">{formatINR(order.receivedSubtotal)}</dd></div>
              {order.charges.map((c, i) => (
                <div key={i} className="flex justify-between gap-4"><dt className="text-muted-foreground">{c.label}</dt><dd className="tabular-nums">{formatINR(order.receivedChargesAmount > 0 ? c.amount : 0)}</dd></div>
              ))}
              <div className="flex justify-between"><dt className="text-muted-foreground">GST</dt><dd className="tabular-nums">{formatINR(order.receivedTaxAmount)}</dd></div>
              <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Received</dt><dd className="tabular-nums">{formatINR(order.receivedTotal)}</dd></div>
              <div className="text-muted-foreground flex justify-between text-xs"><dt>Ordered</dt><dd className="tabular-nums">{formatINR(order.total)}</dd></div>
            </>
          ) : (
            <>
              <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{formatINR(subtotal)}</dd></div>
              {chargeLines.map((c, i) => (
                <div key={i} className="flex justify-between gap-4"><dt className="text-muted-foreground">{c.label}</dt><dd className="tabular-nums">{formatINR(c.amount)}</dd></div>
              ))}
              <div className="flex justify-between"><dt className="text-muted-foreground">GST</dt><dd className="tabular-nums">{formatINR(tax)}</dd></div>
              <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatINR(subtotal + charged + tax)}</dd></div>
            </>
          )}
        </dl>

        {order && order.receipts.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-medium">Receipts</h2>
            <ul className="max-w-xl space-y-2 text-sm">
              {order.receipts.map((r) => (
                <ReceiptDetails
                  key={r.id}
                  id={r.id}
                  number={r.number}
                  status={r.status}
                  action={r.status === 'READY' && order.status !== 'CANCELLED' ? <Button size="sm" variant="outline" onClick={() => void receive(r.id)}>Receive</Button> : undefined}
                />
              ))}
            </ul>
          </div>
        )}
        {order && <OrderReturns kind="VENDOR" orderId={order.id} />}
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
      </div>

      {order && <PoPrintSheet order={order} />}
      {receiving && <ReceiptDialog receipt={receiving} onClose={() => setReceiving(null)} />}
    </PageBody>
  );
}

/** What prints (and saves as PDF): only this sheet, on a clean page. */
function PoPrintSheet({ order }: { order: PurchaseOrderDto }) {
  return (
    <article className="print-sheet hidden bg-white p-8 text-sm text-black print:block">
      <header className="flex items-start justify-between border-b pb-4">
        <div>
          <h1 className="text-xl font-semibold">{order.status === 'QUOTATION' ? 'Request for quotation' : 'Purchase order'}</h1>
          <p className="mt-1 text-base">{order.number}</p>
        </div>
        <div className="text-right">
          <p>Date: {new Date(order.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</p>
          {order.expectedDate && <p>Expected: {order.expectedDate}</p>}
        </div>
      </header>
      <section className="py-4">
        <p className="font-medium">{order.vendor.name}</p>
        {order.vendor.address && <p>{order.vendor.address}</p>}
        {order.vendor.gstin && <p>GSTIN: {order.vendor.gstin}</p>}
      </section>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y text-left">
            <th className="py-2">Item</th>
            <th className="py-2 text-right">Qty</th>
            <th className="py-2 text-right">Price</th>
            <th className="py-2 text-right">GST</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id} className="border-b">
              <td className="py-2">
                {l.label}
                {l.description && <div className="whitespace-pre-wrap break-words text-xs">{l.description}</div>}
                <span className="block text-xs">{l.code}</span>
              </td>
              <td className="py-2 text-right">{formatQty(l.quantity)} {l.unit}</td>
              <td className="py-2 text-right">{formatINR(l.unitPrice)}</td>
              <td className="py-2 text-right">{l.gstPercent}%</td>
              <td className="py-2 text-right">{formatINR(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-4 ml-auto w-64 space-y-1">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(order.subtotal)}</dd></div>
        {order.charges.map((c, i) => (
          <div key={i} className="flex justify-between gap-4"><dt>{c.label}</dt><dd>{formatINR(c.amount)}</dd></div>
        ))}
        <div className="flex justify-between"><dt>GST</dt><dd>{formatINR(order.taxAmount)}</dd></div>
        <div className="flex justify-between border-t pt-1 font-semibold"><dt>Total</dt><dd>{formatINR(order.total)}</dd></div>
        {order.status === 'CLOSED_SHORT' && <div className="flex justify-between"><dt>Received</dt><dd>{formatINR(order.receivedTotal)}</dd></div>}
      </dl>
      {order.note && <p className="mt-6">Note: {order.note}</p>}
    </article>
  );
}
