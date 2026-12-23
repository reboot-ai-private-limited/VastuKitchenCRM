'use client';

import type { ReturnKind } from '@vastu/contracts';
import { Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMayReturn, useReturnable, useReturns } from '@/lib/api/returns';
import { formatQty } from '@/lib/stocks';
import { ReturnDialog } from './return-dialog';

/** On an order: what came back on it, and the button to record more. Shows nothing until goods have moved. */
export function OrderReturns({ kind, orderId }: { kind: ReturnKind; orderId: string }) {
  const may = useMayReturn()[kind];
  const list = useReturns({ kind, orderId, page: 1 });
  const returnable = useReturnable(kind, orderId);
  const [open, setOpen] = useState(false);
  const rows = (list.data?.items ?? []).filter((r) => r.status === 'DONE');
  const canReturn = may && (returnable.data?.lines.some((l) => l.returnable > 0) ?? false);
  if (rows.length === 0 && !canReturn) return null;
  return (
    <div className="bg-card space-y-2 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Returns</h2>
        {canReturn && (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            <Undo2 /> {kind === 'CUSTOMER' ? 'Customer return' : 'Return to vendor'}
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing returned.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={kind === 'CUSTOMER' ? '/warehouse/receipts?type=return' : '/warehouse/deliveries?type=return'} className="font-medium hover:underline">
                {r.number}
              </Link>{' '}
              · Returned {r.lines.map((l) => `${l.label} × ${formatQty(l.quantity)}${l.damaged ? ` (${formatQty(l.damaged)} damaged)` : ''}`).join(', ')}
              {r.replacementNumber && <span className="text-muted-foreground"> · replacement {r.replacementNumber}</span>}
            </li>
          ))}
        </ul>
      )}
      {open && <ReturnDialog kind={kind} orderId={orderId} onClose={() => setOpen(false)} />}
    </div>
  );
}
