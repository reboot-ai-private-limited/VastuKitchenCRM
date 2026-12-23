'use client';

import type { DeliveryDto, ReceiptDto, ReturnKind } from '@vastu/contracts';
import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useMayReturn, useWaiting } from '@/lib/api/returns';
import { useCanEdit } from '@/lib/api/access';
import { DeliveryDialog } from './delivery-dialog';
import { ReceiptDialog } from './receipt-dialog';
import { ReturnDialog, ReturnOrderPicker } from './return-dialog';
import { SearchSelect } from './search-select';

/**
 * "New receipt" / "New delivery". The order path opens what is already waiting on a confirmed order;
 * the return path records goods going the other way.
 */
export function NewEntryDialog({ what, onClose }: { what: 'receipts' | 'deliveries'; onClose: () => void }) {
  const receipt = what === 'receipts';
  const returnKind: ReturnKind = receipt ? 'CUSTOMER' : 'VENDOR';
  const stocks = useCanEdit('stocks');
  const own = useCanEdit(what);
  const mayOrder = stocks || own;
  const mayReturn = useMayReturn()[returnKind];
  const [chosen, setChosen] = useState<'order' | 'return' | null>(null);
  const type = chosen ?? (mayOrder ? 'order' : 'return');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<ReceiptDto | DeliveryDto | null>(null);
  const [returnOrder, setReturnOrder] = useState<string | null>(null);
  const waiting = useWaiting(what, type === 'order');

  if (picked) {
    return 'purchaseOrderId' in picked ? (
      <ReceiptDialog receipt={picked} onClose={onClose} />
    ) : (
      <DeliveryDialog delivery={picked} onClose={onClose} />
    );
  }
  if (returnOrder) return <ReturnDialog kind={returnKind} orderId={returnOrder} onClose={onClose} />;

  const q = search.trim().toLowerCase();
  const rows = (waiting.data?.items ?? [])
    .map((r) => ({
      r,
      id: r.id,
      label: 'purchaseOrderId' in r ? `${r.purchaseOrderNumber} · ${r.vendorName ?? ''}` : `${r.salesOrderNumber} · ${r.customerName ?? ''}`,
      hint: `${r.number} · ${r.lines.map((l) => l.label).join(', ')}`,
      ready: !('availability' in r) || r.availability !== 'WAITING',
    }))
    .filter((o) => o.ready && (!q || `${o.label} ${o.hint}`.toLowerCase().includes(q)));
  const types = [
    ...(mayOrder ? [{ v: 'order' as const, label: receipt ? 'From vendor' : 'To customer' }] : []),
    ...(mayReturn ? [{ v: 'return' as const, label: receipt ? 'Return from customer / project' : 'Return to vendor' }] : []),
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{receipt ? 'New receipt' : 'New delivery'}</DialogTitle>
          <DialogDescription>Every entry belongs to an order.</DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
          <legend className="mb-1 text-sm font-medium">Type</legend>
          {types.map((t) => (
            <label key={t.v} className="flex items-center gap-2 text-sm">
              <input type="radio" name="entry-type" checked={type === t.v} onChange={() => setChosen(t.v)} />
              {t.label}
            </label>
          ))}
        </fieldset>
        {type === 'order' ? (
          <SearchSelect
            value=""
            placeholder={receipt ? 'Pick a purchase order' : 'Pick a sales order'}
            search={search}
            onSearch={setSearch}
            loading={waiting.isFetching}
            options={rows}
            onPick={(o) => setPicked(rows.find((x) => x.id === o.id)?.r ?? null)}
          />
        ) : (
          <ReturnOrderPicker kind={returnKind} value="" onPick={(id) => setReturnOrder(id)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
