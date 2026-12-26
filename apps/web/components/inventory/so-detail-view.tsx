'use client';

import { UnitSelect, inStockUnit, openedIn, retype, shownIn, startsIn } from './pack-unit';
import { sizeReady } from './size-inputs';
import { salesLineTotals, type DeliveryDto, type SalesOrderDto, type CutUnit, type UnitChoice } from '@vastu/contracts';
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
import { useCustomer } from '@/lib/api/customers';
import { useCreateSo, useSalesOrder, useSoAction, useUpdateSo } from '@/lib/api/inventory';
import { formatINR } from '@/lib/format';
import { formatQty, parseQty } from '@/lib/stocks';
import { ChargesEditor, chargeBody, chargesOk, liveCharges, toChargeRows } from './charges';
import { CustomerPicker } from './customer-picker';
import { DeliveryDetails } from './delivery-details';
import { DownloadMenu } from './download-menu';
import { GstSelect } from './gst-select';
import { DeliveryDialog } from './delivery-dialog';
import { SentEarly } from './early-delivery';
import { SoStatusBadge } from './po-status-badge';
import { VariantPicker } from './variant-picker';
import { HistoryLink } from './history-link';
import { CutFields } from './cut-fields';
import { OrderReturns } from './order-returns';
import { FromProject } from './project-source';

interface Row {
  key: string;
  variantId: string;
  cutLength: number | null;
  cutWidth: number | null;
  /** null sells full units. */
  cutUnit: CutUnit | null;
  barLength: number | null;
  /** Set for sheets. */
  barWidth: number | null;
  label: string;
  unit: string | null;
  quantity: string;
  /** Stock units the price is for. */
  per: number;
  perName: string | null;
  /** Other units the quantity can be typed in, and the one it is typed in. */
  choices: UnitChoice[];
  entry: UnitChoice | null;
  free: string;
  unitPrice: string;
  discount: string;
  gstPercent: number | null;
  inStock: number | null;
}
let seq = 0;
const blank = (): Row => ({ key: `n${++seq}`, variantId: '', cutLength: null, cutWidth: null, cutUnit: null, barLength: null, barWidth: null, label: '', unit: null, per: 1, perName: null, choices: [], entry: null, quantity: '1', free: '', unitPrice: '', discount: '', gstPercent: null, inStock: null });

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
  const [customerId, setCustomerId] = useState(order?.customer.id ?? '');
  const [name, setName] = useState(order?.customer.name ?? '');
  const [phone, setPhone] = useState(order?.customer.phone ?? '');
  const [address, setAddress] = useState(order?.customer.address ?? '');
  const [projectId, setProjectId] = useState(order?.projectId ?? '');
  const [tried, setTried] = useState(false);
  const customer = useCustomer(customerId, editable && customerId !== '');
  const projects = customer.data?.projects ?? [];
  const [date, setDate] = useState(order?.deliveryDate ?? '');
  const [note, setNote] = useState(order?.note ?? '');
  const [rows, setRows] = useState<Row[]>(
    order
      ? order.lines.map((l) => ({
          key: l.id,
          variantId: l.variantId,
          cutLength: l.cutLength,
          cutUnit: l.cutLength ? l.cutUnit : null,
          barLength: l.barLength,
          cutWidth: l.cutWidth,
          barWidth: l.barWidth,
          label: l.label,
          unit: l.unit,
          per: l.per,
          perName: l.perName,
          choices: l.choices,
          ...((entry) => ({
            entry,
            quantity: shownIn(l.quantity, entry),
            free: l.freeQuantity ? shownIn(l.freeQuantity, entry) : '',
          }))(openedIn(l.entry, l.quantity, l.freeQuantity)),
          unitPrice: String(l.unitPrice),
          discount: l.discountPercent ? String(l.discountPercent) : '',
          gstPercent: l.gstPercent,
          inStock: l.free,
        }))
      : [blank()],
  );
  const [chargeRows, setChargeRows] = useState(() => toChargeRows(order?.charges ?? []));
  const [error, setError] = useState<string | null>(null);
  const [delivering, setDelivering] = useState<DeliveryDto | null>(null);
  const pending = create.isPending || update.isPending || action.isPending;

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const parsed = rows.map((r) => ({
    r,
    // In stock units from here on.
    q: inStockUnit(parseQty(r.quantity), r.entry),
    f: r.free.trim() === '' ? 0 : inStockUnit(parseQty(r.free), r.entry),
    p: r.unitPrice.trim() === '' ? null : Number(r.unitPrice),
    d: r.discount.trim() === '' ? 0 : Number(r.discount),
  }));
  const lineError = (x: (typeof parsed)[number]): { product?: string; cut?: string; qty?: string; price?: string } => ({
    ...(x.r.variantId ? {} : { product: 'Pick a product.' }),
    ...(x.r.cutUnit && !sizeReady({ length: x.r.cutLength, width: x.r.cutWidth }, !!x.r.barWidth) ? { cut: x.r.barWidth ? 'Enter both sides of the cut.' : 'Enter the cut length.' } : {}),
    ...(x.q !== null && x.q > 0 ? {} : { qty: 'Enter a quantity above 0.' }),
    ...(x.p === null || (Number.isInteger(x.p) && x.p >= 0) ? {} : { price: 'Whole rupees, 0 or more.' }),
    ...(Number.isInteger(x.d) && x.d >= 0 && x.d <= 100 ? {} : { price: 'Discount is 0 to 100.' }),
  });
  const customerError = customerId === '' && !order ? 'Pick a customer.' : name.trim() === '' ? 'Pick a customer.' : null;
  const linesOk = parsed.every((x) => Object.keys(lineError(x)).length === 0);
  const ready = customerError === null && linesOk && rows.length > 0 && chargesOk(chargeRows);
  const live = parsed.map((x) => salesLineTotals(x.q ?? 0, x.f ?? 0, x.p ?? 0, x.d, x.r.gstPercent ?? 0, x.r.per));
  const extra = liveCharges(chargeRows);
  const subtotal = order && !editable ? order.subtotal : live.reduce((n, t) => n + t.gross, 0);
  const discount = order && !editable ? order.discountAmount : live.reduce((n, t) => n + t.discount, 0);
  const tax = order && !editable ? order.taxAmount : live.reduce((n, t) => n + t.tax, 0) + extra.tax;
  const charged = order && !editable ? order.chargesAmount : extra.amount;

  const chargeLines = order && !editable ? order.charges : chargeBody(chargeRows).filter((c) => c.label !== '' && Number.isInteger(c.amount) && c.amount >= 0);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
  const body = () => ({
    customer: { id: customerId || null, name: name.trim(), phone: phone.trim() || null, address: address.trim() || null },
    projectId: projectId || null,
    deliveryDate: date || null,
    note: note.trim() || null,
    charges: chargeBody(chargeRows),
    lines: parsed.map((x) => ({
      variantId: x.r.variantId,
      cutLength: x.r.cutLength,
      cutWidth: x.r.cutWidth,
      ...(x.r.cutUnit ? { cutUnit: x.r.cutUnit } : {}),
      entry: x.r.cutLength ? null : x.r.entry,
      quantity: x.q ?? 0,
      freeQuantity: x.f ?? 0, // lines saved earlier may still carry one; new free items are their own line at price 0
      unitPrice: x.p ?? 0,
      discountPercent: x.d,
      ...(x.r.gstPercent !== null ? { gstPercent: x.r.gstPercent } : {}),
    })),
  });

  function save(then?: 'confirm') {
    setError(null);
    setTried(true);
    if (!ready) return;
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

  const sentEarly = order?.deliveries.filter((d) => d.early) ?? [];
  const waiting = order?.deliveries.filter((d) => d.status === 'READY') ?? [];
  const canCancel = !!order && order.status !== 'DELIVERED' && order.status !== 'CLOSED_SHORT' && order.status !== 'CANCELLED';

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
              {order && <DownloadMenu path={`/inventory/sales-orders/${order.id}/download`} name={order.number.replace(/\W+/g, '-')} />}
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
                  <Button variant="outline" disabled={pending} onClick={() => save()}>Save</Button>
                  <Button disabled={pending} onClick={() => save('confirm')}>Confirm order</Button>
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
        <section aria-label="Order details" className="bg-card grid gap-4 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="so-customer">Customer *</Label>
            {editable ? (
              <CustomerPicker
                id="so-customer"
                value={name}
                invalid={tried && customerError !== null}
                onPick={(c) => {
                  setCustomerId(c.id);
                  setName(c.name);
                  setPhone(c.phone);
                  if (!address.trim() && c.address) setAddress(c.address.slice(0, 300));
                  setProjectId('');
                }}
              />
            ) : order?.customer.id ? (
              <Link href={`/customers/${order.customer.id}`} className="text-primary block pt-1.5 text-sm font-medium underline-offset-2 hover:underline">{name}</Link>
            ) : (
              <p className="pt-1.5 text-sm font-medium">{name}</p>
            )}
            {tried && customerError && <p role="alert" className="text-destructive text-xs">{customerError}</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Phone</Label>
            <p className="text-muted-foreground pt-1.5 text-sm">{phone || '—'}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="so-project">Project (optional)</Label>
            {editable && order?.source !== 'BOQ' ? (
              <select
                id="so-project"
                className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm disabled:opacity-60"
                disabled={customerId === ''}
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">{customerId === '' ? 'Pick a customer first' : 'No project'}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            ) : order?.projectId ? (
              <Link href={`/projects/${order.projectId}`} className="text-primary block pt-1.5 text-sm font-medium underline-offset-2 hover:underline">{order.projectName ?? 'Open project'}</Link>
            ) : (
              <p className="text-muted-foreground pt-1.5 text-sm">—</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="so-date">Deliver by</Label>
            <Input id="so-date" type="date" disabled={!editable} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="so-addr">Delivery address</Label>
            <Input id="so-addr" disabled={!editable} value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="so-note">Note</Label>
            <Input id="so-note" disabled={!editable} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </div>
        </section>

        {order?.source === 'BOQ' && <FromProject projectId={order.projectId} projectName={order.projectName} customerName={order.customer.name} />}

        {order && !editable && order.status !== 'CANCELLED' && (
          <p className="text-muted-foreground text-sm">
            {formatQty(order.lines.reduce((n, l) => n + l.deliveredQuantity, 0))} of {formatQty(order.lines.reduce((n, l) => n + l.quantity, 0))} delivered
            {' · '}
            {formatQty(order.lines.reduce((n, l) => n + Math.max(0, l.quantity - l.deliveredQuantity), 0))} {order.status === 'CLOSED_SHORT' ? 'not delivered (closed)' : 'still to go'}
          </p>
        )}
        {sentEarly.map((d) => (
          <p key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
            <SentEarly early={d.early} />
            <span>
              {d.number} · {d.early!.by}: {d.early!.reason}
            </span>
          </p>
        ))}
        <div className="bg-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-64">Product</TableHead>
                <TableHead className="w-28 text-right">{editable ? 'Qty' : 'Ordered'}</TableHead>
                <TableHead className="w-28 text-right">Price (₹)</TableHead>
                <TableHead className="w-24 text-right">Discount %</TableHead>
                <TableHead className="w-24 text-right">GST %</TableHead>
                <TableHead className="w-28 text-right">Total</TableHead>
                {!editable && <><TableHead className="w-24 text-right">Delivered</TableHead><TableHead className="w-24 text-right">Remaining</TableHead></>}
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
                              cutLength: null,
                              cutWidth: null,
                              cutUnit: null,
                              barLength: v.barLength ?? null,
                              barWidth: v.barWidth ?? null,
                              label: v.label,
                              unit: v.unit,
                              per: v.per ?? 1,
                              perName: v.perName ?? null,
                              choices: v.choices ?? [],
                              entry: startsIn(v),
                              gstPercent: v.gstPercent,
                              inStock: v.free,
                              unitPrice: r.unitPrice === '' && v.salePrice !== null ? String(v.salePrice) : r.unitPrice,
                            })
                          }
                        />
                      ) : (
                        <span className="font-medium">{r.label}</span>
                      )}
                      {tried && lineError(parsed[i]!).product && <span role="alert" className="text-destructive mt-1 block text-xs">{lineError(parsed[i]!).product}</span>}
                      {tried && lineError(parsed[i]!).cut && <span role="alert" className="text-destructive mt-1 block text-xs">{lineError(parsed[i]!).cut}</span>}
                      {editable && !!r.barLength && !!r.cutUnit && (
                        <CutFields
                          key={r.cutUnit}
                          cutUnit={r.cutUnit}
                          index={i}
                          variantId={r.variantId}
                          sheet={!!r.barWidth}
                          cut={{ length: r.cutLength, width: r.cutWidth }}
                          quantity={q}
                          onCut={(s) => patch(r.key, { cutLength: s.length, cutWidth: s.width })}
                          onSize={(size) => patch(r.key, { variantId: size.variantId, label: size.label, barLength: size.barLength, barWidth: size.barWidth, unitPrice: size.salePrice !== null ? String(size.salePrice) : r.unitPrice })}
                        />
                      )}
                      {short && !r.cutLength && (
                        <span className="text-muted-foreground mt-1 block text-xs">
                          Only {formatQty(r.inStock ?? 0)} free now. The rest waits for stock after you confirm.
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Input aria-label={`Quantity ${i + 1}`} aria-invalid={tried && !!lineError(parsed[i]!).qty} className="text-right" disabled={!editable} inputMode="decimal" value={r.quantity} onChange={(e) => patch(r.key, { quantity: e.target.value })} />
                      {editable && r.variantId !== '' &&
                        (r.barLength ? (
                          <select
                            aria-label={`Unit ${i + 1}`}
                            className="border-input bg-background mt-1 block h-8 w-full rounded-md border px-1 text-xs"
                            value={r.cutUnit ?? ''}
                            onChange={(e) => {
                              const cutUnit = (e.target.value || null) as CutUnit | null;
                              // Another length unit keeps the same length; full units have none.
                              patch(r.key, { cutUnit, cutLength: cutUnit ? r.cutLength : null, cutWidth: cutUnit ? r.cutWidth : null });
                            }}
                          >
                            <option value="">{r.unit && r.unit !== 'pieces' ? r.unit : 'Full'}</option>
                            <option value="ft">Cut, ft in</option>
                            <option value="m">Cut, m</option>
                            <option value="in">Cut, in</option>
                          </select>
                        ) : r.choices.length > 0 || r.entry ? (
                          <UnitSelect label={`Unit ${i + 1}`} unit={r.unit} choices={r.choices} entry={r.entry} disabled={!editable} onChange={(entry) => patch(r.key, { entry, quantity: retype(r.quantity, r.entry, entry), free: retype(r.free, r.entry, entry) })} />
                        ) : (
                          <span className="text-muted-foreground mt-1 block text-right text-xs">{r.unit}</span>
                        ))}
                      {editable && r.entry && <span className="text-muted-foreground mt-1 block text-right text-xs">= {formatQty(inStockUnit(parseQty(r.quantity), r.entry) ?? 0)} {r.unit}</span>}
                      {tried && lineError(parsed[i]!).qty && <span role="alert" className="text-destructive mt-1 block text-xs">{lineError(parsed[i]!).qty}</span>}
                    </TableCell>
                    <TableCell>
                      <Input aria-label={`Price ${i + 1}`} aria-invalid={tried && !!lineError(parsed[i]!).price} className="text-right" disabled={!editable} inputMode="numeric" value={r.unitPrice} onChange={(e) => patch(r.key, { unitPrice: e.target.value })} />
                      {(r.per !== 1 || r.entry) && <span className="text-muted-foreground mt-1 block text-right text-xs">per {r.per !== 1 ? (r.perName ?? 'pack') : r.unit}</span>}
                      {tried && lineError(parsed[i]!).price && <span role="alert" className="text-destructive mt-1 block text-xs">{lineError(parsed[i]!).price}</span>}
                    </TableCell>
                    <TableCell><Input aria-label={`Discount ${i + 1}`} className="text-right" disabled={!editable} inputMode="numeric" value={r.discount} onChange={(e) => patch(r.key, { discount: e.target.value })} /></TableCell>
                    <TableCell className="text-right tabular-nums">
                      {editable ? <GstSelect label={`GST ${i + 1}`} value={r.gstPercent} onChange={(g) => patch(r.key, { gstPercent: g })} /> : `${r.gstPercent ?? 0}%`}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(live[i]?.total ?? 0)}</TableCell>
                    {!editable && (
                      <>
                        <TableCell className="text-right tabular-nums">{formatQty(order?.lines[i]?.deliveredQuantity ?? 0)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {(order?.lines[i]?.quantity ?? 0) - (order?.lines[i]?.deliveredQuantity ?? 0) > 0 ? (
                            <span className={order?.status === 'CLOSED_SHORT' ? 'text-muted-foreground' : 'font-medium text-amber-600'}>
                              {formatQty((order?.lines[i]?.quantity ?? 0) - (order?.lines[i]?.deliveredQuantity ?? 0))}{order?.status === 'CLOSED_SHORT' && ' not delivered'}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">✓</span>
                          )}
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

        <ChargesEditor rows={chargeRows} onChange={setChargeRows} editable={editable} showErrors={tried} />

        <dl className="bg-card ml-auto w-full max-w-xs space-y-1 rounded-xl border p-4 text-sm">
          {order?.status === 'CLOSED_SHORT' ? (
            <>
              <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal delivered</dt><dd className="tabular-nums">{formatINR(order.deliveredSubtotal)}</dd></div>
              {order.deliveredDiscountAmount > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums">−{formatINR(order.deliveredDiscountAmount)}</dd></div>}
              {order.charges.map((c, i) => (
                <div key={i} className="flex justify-between gap-4"><dt className="text-muted-foreground">{c.label}</dt><dd className="tabular-nums">{formatINR(order.deliveredChargesAmount > 0 ? c.amount : 0)}</dd></div>
              ))}
              <div className="flex justify-between"><dt className="text-muted-foreground">GST</dt><dd className="tabular-nums">{formatINR(order.deliveredTaxAmount)}</dd></div>
              <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Delivered</dt><dd className="tabular-nums">{formatINR(order.deliveredTotal)}</dd></div>
              <div className="text-muted-foreground flex justify-between text-xs"><dt>Ordered</dt><dd className="tabular-nums">{formatINR(order.total)}</dd></div>
            </>
          ) : (
            <>
              <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{formatINR(subtotal)}</dd></div>
              {discount > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums">−{formatINR(discount)}</dd></div>}
              {chargeLines.map((c, i) => (
                <div key={i} className="flex justify-between gap-4"><dt className="text-muted-foreground">{c.label}</dt><dd className="tabular-nums">{formatINR(c.amount)}</dd></div>
              ))}
              <div className="flex justify-between"><dt className="text-muted-foreground">GST</dt><dd className="tabular-nums">{formatINR(tax)}</dd></div>
              <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatINR(subtotal - discount + charged + tax)}</dd></div>
            </>
          )}
        </dl>

        {order && order.deliveries.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-medium">Deliveries</h2>
            <ul className="max-w-xl space-y-2 text-sm">
              {order.deliveries.map((d) => (
                <DeliveryDetails
                  key={d.id}
                  id={d.id}
                  number={d.number}
                  status={d.status}
                  availability={d.availability}
                  action={d.status === 'READY' && d.availability !== 'WAITING' ? <Button size="sm" variant="outline" onClick={() => void deliver(d.id)}>Deliver</Button> : undefined}
                />
              ))}
            </ul>
          </div>
        )}
        {order && <OrderReturns kind="CUSTOMER" orderId={order.id} />}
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
        {order.charges.map((c, i) => (
          <div key={i} className="flex justify-between gap-4"><dt>{c.label}</dt><dd>{formatINR(c.amount)}</dd></div>
        ))}
        <div className="flex justify-between"><dt>GST</dt><dd>{formatINR(order.taxAmount)}</dd></div>
        <div className="flex justify-between border-t pt-1 font-semibold"><dt>Total</dt><dd>{formatINR(order.total)}</dd></div>
      </dl>
      {order.note && <p className="mt-6">Note: {order.note}</p>}
    </article>
  );
}
