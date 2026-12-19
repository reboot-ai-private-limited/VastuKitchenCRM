'use client';

import { salesLineTotals, type DeliveryDto, type SalesOrderDto } from '@vastu/contracts';
import { ArrowLeft, Plus, Printer, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError, api } from '@/lib/api/client';
import { useCreateSo, useSalesOrder, useSoAction, useUpdateSo } from '@/lib/api/inventory';
import { formatINR } from '@/lib/format';
import { formatQty, parseQty } from '@/lib/stocks';
import { DeliveryDialog } from './delivery-dialog';
import { DeliveryStatusBadge, SoStatusBadge } from './po-status-badge';
import { VariantPicker } from './variant-picker';
import { HistoryLink } from './history-link';

interface Row {
  key: string;
  variantId: string;
  label: string;
  unit: string | null;
  quantity: string;
  free: string;
  unitPrice: string;
  discount: string;
  gstPercent: number | null;
  inStock: number | null;
}
let seq = 0;
const blank = (): Row => ({ key: `n${++seq}`, variantId: '', label: '', unit: null, quantity: '1', free: '', unitPrice: '', discount: '', gstPercent: null, inStock: null });

/** `soId` null = a new quotation. A quotation is editable; once confirmed the page is read-only. */
export function SoDetailView({ soId }: { soId: string | null }) {
  const so = useSalesOrder(soId ?? '');
  if (soId === null) return <SoForm order={null} />;
  if (so.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (so.isError) return <ErrorState error={so.error} onRetry={() => so.refetch()} />;
  return <SoForm key={so.data.id + so.data.status} order={so.data} />;
}

function SoForm({ order }: { order: SalesOrderDto | null }) {
  const router = useRouter();
  const editable = order === null || order.status === 'QUOTATION';
  const create = useCreateSo();
  const update = useUpdateSo();
  const action = useSoAction();
  const [name, setName] = useState(order?.customer.name ?? '');
  const [phone, setPhone] = useState(order?.customer.phone ?? '');
  const [address, setAddress] = useState(order?.customer.address ?? '');
  const [date, setDate] = useState(order?.deliveryDate ?? '');
  const [note, setNote] = useState(order?.note ?? '');
  const [rows, setRows] = useState<Row[]>(
    order
      ? order.lines.map((l) => ({
          key: l.id,
          variantId: l.variantId,
          label: l.label,
          unit: l.unit,
          quantity: String(l.quantity),
          free: l.freeQuantity ? String(l.freeQuantity) : '',
          unitPrice: String(l.unitPrice),
          discount: l.discountPercent ? String(l.discountPercent) : '',
          gstPercent: l.gstPercent,
          inStock: l.free,
        }))
      : [blank()],
  );
  const [error, setError] = useState<string | null>(null);
  const [delivering, setDelivering] = useState<DeliveryDto | null>(null);
  const pending = create.isPending || update.isPending || action.isPending;

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const parsed = rows.map((r) => ({
    r,
    q: parseQty(r.quantity),
    f: r.free.trim() === '' ? 0 : parseQty(r.free),
    p: r.unitPrice.trim() === '' ? null : Number(r.unitPrice),
    d: r.discount.trim() === '' ? 0 : Number(r.discount),
  }));
  const linesOk = parsed.every(
    (x) =>
      x.r.variantId && x.q !== null && x.q > 0 && x.f !== null && x.f >= 0 && x.f <= x.q &&
      x.p !== null && Number.isInteger(x.p) && x.p >= 0 && Number.isInteger(x.d) && x.d >= 0 && x.d <= 100,
  );
  const ready = name.trim() !== '' && linesOk && rows.length > 0;
  const live = parsed.map((x) => salesLineTotals(x.q ?? 0, x.f ?? 0, x.p ?? 0, x.d, x.r.gstPercent ?? 0));
  const subtotal = order && !editable ? order.subtotal : live.reduce((n, t) => n + t.gross, 0);
  const discount = order && !editable ? order.discountAmount : live.reduce((n, t) => n + t.discount, 0);
  const tax = order && !editable ? order.taxAmount : live.reduce((n, t) => n + t.tax, 0);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
  const body = () => ({
    customer: { id: order?.customer.id ?? null, name: name.trim(), phone: phone.trim() || null, address: address.trim() || null },
    projectId: order?.projectId ?? null,
    deliveryDate: date || null,
    note: note.trim() || null,
    lines: parsed.map((x) => ({
      variantId: x.r.variantId,
      quantity: x.q ?? 0,
      freeQuantity: x.f ?? 0,
      unitPrice: x.p ?? 0,
      discountPercent: x.d,
      ...(x.r.gstPercent !== null ? { gstPercent: x.r.gstPercent } : {}),
    })),
  });

  function save(then?: 'confirm') {
    setError(null);
    const done = (o: SalesOrderDto) => {
      if (then === 'confirm') {
        action.mutate({ id: o.id, action: 'confirm' }, {
          onSuccess: () => { toast.success('Order confirmed. Stock is set aside.'); router.replace(`/inventory/sales/${o.id}`); },
          onError: fail,
        });
      } else {
        toast.success('Saved');
        if (!order) router.replace(`/inventory/sales/${o.id}`);
      }
    };
    if (order) update.mutate({ id: order.id, body: body() }, { onSuccess: done, onError: fail });
    else create.mutate(body(), { onSuccess: done, onError: fail });
  }

  async function deliver(id: string) {
    try {
      setDelivering(await api<DeliveryDto>(`/inventory/deliveries/${id}`));
    } catch (e) {
      fail(e);
    }
  }

  const waiting = order?.deliveries.filter((d) => d.status === 'READY') ?? [];
  const canCancel = !!order && order.status !== 'DELIVERED' && order.status !== 'CANCELLED';

  return (
    <PageBody>
      <Link href="/inventory/sales" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm print:hidden">
        <ArrowLeft className="size-4" /> Sales
      </Link>
      <div className="print:hidden">
        <PageHeader
          title={order ? order.number : 'New sales quotation'}
          description={order ? undefined : 'Saved as a quotation. Nothing is set aside until you confirm it.'}
          actions={
            <>
              {order && <SoStatusBadge status={order.status} />}
              {order && <HistoryLink search={order.number} />}
              {order && (
                <Button variant="outline" onClick={() => window.print()}>
                  <Printer /> Print / PDF
                </Button>
              )}
              {canCancel && (
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => action.mutate({ id: order.id, action: 'cancel' }, { onSuccess: () => toast.success('Order cancelled'), onError: fail })}
                >
                  Cancel order
                </Button>
              )}
              {editable && (
                <>
                  <Button variant="outline" disabled={!ready || pending} onClick={() => save()}>Save</Button>
                  <Button disabled={!ready || pending} onClick={() => save('confirm')}>Confirm order</Button>
                </>
              )}
              {waiting
                .filter((d) => d.availability !== 'WAITING')
                .map((d) => (
                  <Button key={d.id} onClick={() => void deliver(d.id)}>Deliver {d.number}</Button>
                ))}
            </>
          }
        />
      </div>

      <div className="space-y-5 print:hidden">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="so-name">Customer</Label>
            <Input id="so-name" disabled={!editable} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="so-phone">Phone</Label>
            <Input id="so-phone" disabled={!editable} inputMode="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="so-date">Deliver by</Label>
            <Input id="so-date" type="date" disabled={!editable} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="so-note">Note</Label>
            <Input id="so-note" disabled={!editable} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
            <Label htmlFor="so-addr">Delivery address</Label>
            <Input id="so-addr" disabled={!editable} value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} />
          </div>
        </div>

        <div className="bg-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-64">Product</TableHead>
                <TableHead className="w-24 text-right">Qty</TableHead>
                <TableHead className="w-24 text-right">Free qty</TableHead>
                <TableHead className="w-28 text-right">Price (₹)</TableHead>
                <TableHead className="w-24 text-right">Discount %</TableHead>
                <TableHead className="w-16 text-right">GST</TableHead>
                <TableHead className="w-28 text-right">Total</TableHead>
                {!editable && <TableHead className="w-24 text-right">Delivered</TableHead>}
                {editable && <TableHead className="w-10"><span className="sr-only">Remove</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => {
                const q = parsed[i]?.q ?? 0;
                const short = editable && r.variantId !== '' && r.inStock !== null && q > r.inStock;
                return (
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
                              inStock: v.free,
                              unitPrice: r.unitPrice === '' && v.salePrice !== null ? String(v.salePrice) : r.unitPrice,
                            })
                          }
                        />
                      ) : (
                        <span className="font-medium">{r.label}</span>
                      )}
                      {short && (
                        <span className="text-muted-foreground mt-1 block text-xs">
                          Only {formatQty(r.inStock ?? 0)} free now. The rest waits for stock after you confirm.
                        </span>
                      )}
                    </TableCell>
                    <TableCell><Input aria-label={`Quantity ${i + 1}`} className="text-right" disabled={!editable} inputMode="decimal" value={r.quantity} onChange={(e) => patch(r.key, { quantity: e.target.value })} /></TableCell>
                    <TableCell><Input aria-label={`Free quantity ${i + 1}`} className="text-right" disabled={!editable} inputMode="decimal" value={r.free} onChange={(e) => patch(r.key, { free: e.target.value })} /></TableCell>
                    <TableCell><Input aria-label={`Price ${i + 1}`} className="text-right" disabled={!editable} inputMode="numeric" value={r.unitPrice} onChange={(e) => patch(r.key, { unitPrice: e.target.value })} /></TableCell>
                    <TableCell><Input aria-label={`Discount ${i + 1}`} className="text-right" disabled={!editable} inputMode="numeric" value={r.discount} onChange={(e) => patch(r.key, { discount: e.target.value })} /></TableCell>
                    <TableCell className="text-right tabular-nums">{r.gstPercent ?? 0}%</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(live[i]?.total ?? 0)}</TableCell>
                    {!editable && <TableCell className="text-right tabular-nums">{formatQty(order?.lines[i]?.deliveredQuantity ?? 0)}</TableCell>}
                    {editable && (
                      <TableCell>
                        <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                          <Trash2 />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        {editable && (
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, blank()])}>
            <Plus /> Add line
          </Button>
        )}

        <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{formatINR(subtotal)}</dd></div>
          {discount > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums">−{formatINR(discount)}</dd></div>}
          <div className="flex justify-between"><dt className="text-muted-foreground">GST</dt><dd className="tabular-nums">{formatINR(tax)}</dd></div>
          <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatINR(subtotal - discount + tax)}</dd></div>
        </dl>

        {order && order.deliveries.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-medium">Deliveries</h2>
            <ul className="space-y-1 text-sm">
              {order.deliveries.map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <span className="font-medium">{d.number}</span>
                  <DeliveryStatusBadge status={d.status} availability={d.availability} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>

      {order && <SoPrintSheet order={order} />}
      {delivering && <DeliveryDialog delivery={delivering} onClose={() => setDelivering(null)} />}
    </PageBody>
  );
}

function SoPrintSheet({ order }: { order: SalesOrderDto }) {
  return (
    <article className="print-sheet hidden bg-white p-8 text-sm text-black print:block">
      <header className="flex items-start justify-between border-b pb-4">
        <div>
          <h1 className="text-xl font-semibold">{order.status === 'QUOTATION' ? 'Quotation' : 'Sales order'}</h1>
          <p className="mt-1 text-base">{order.number}</p>
        </div>
        <div className="text-right">
          <p>Date: {new Date(order.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</p>
          {order.deliveryDate && <p>Deliver by: {order.deliveryDate}</p>}
        </div>
      </header>
      <section className="py-4">
        <p className="font-medium">{order.customer.name}</p>
        {order.customer.phone && <p>{order.customer.phone}</p>}
        {order.customer.address && <p>{order.customer.address}</p>}
      </section>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y text-left">
            <th className="py-2">Item</th>
            <th className="py-2 text-right">Qty</th>
            <th className="py-2 text-right">Price</th>
            <th className="py-2 text-right">Disc.</th>
            <th className="py-2 text-right">GST</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id} className="border-b">
              <td className="py-2">
                {l.label}
                <span className="block text-xs">{l.code}{l.freeQuantity > 0 && ` · ${formatQty(l.freeQuantity)} free`}</span>
              </td>
              <td className="py-2 text-right">{formatQty(l.quantity)} {l.unit}</td>
              <td className="py-2 text-right">{formatINR(l.unitPrice)}</td>
              <td className="py-2 text-right">{l.discountPercent ? `${l.discountPercent}%` : '—'}</td>
              <td className="py-2 text-right">{l.gstPercent}%</td>
              <td className="py-2 text-right">{formatINR(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-4 ml-auto w-64 space-y-1">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(order.subtotal)}</dd></div>
        {order.discountAmount > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>−{formatINR(order.discountAmount)}</dd></div>}
        <div className="flex justify-between"><dt>GST</dt><dd>{formatINR(order.taxAmount)}</dd></div>
        <div className="flex justify-between border-t pt-1 font-semibold"><dt>Total</dt><dd>{formatINR(order.total)}</dd></div>
      </dl>
      {order.note && <p className="mt-6">Note: {order.note}</p>}
    </article>
  );
}
