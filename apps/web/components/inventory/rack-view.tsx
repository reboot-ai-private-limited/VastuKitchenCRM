'use client';

import type { RackBoardDto, RackItemDto } from '@vastu/contracts';
import { ArrowLeftRight, Package, Warehouse } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyPermissions } from '@/lib/api/access';
import { useCanOpen } from '@/lib/api/access';
import { useRackBoard } from '@/lib/api/inventory';
import { holds, isEmpty, matches, rackTree, type RackNode } from '@/lib/racks';
import { formatQty } from '@/lib/stocks';
import { cn } from '@/lib/utils';
import { TransferDialog, type TransferStart } from './transfer-dialog';

type Warehouses = RackBoardDto['warehouses'];
const qty = (i: { quantity: number; unit: string | null }) => `${formatQty(i.quantity)}${i.unit ? ` ${i.unit}` : ''}`;

/** What is where: one tab per warehouse, one card per location directly in it. */
export function RackView() {
  const board = useRackBoard();
  const seesStocks = useCanOpen('stocks');
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [showEmpty, setShowEmpty] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [move, setMove] = useState<TransferStart | null>(null);
  const needle = typed.trim().toLowerCase();

  const warehouses: Warehouses = board.data?.warehouses ?? [];
  const found = (w: Warehouses[number]) => w.locations.reduce((n, l) => n + l.items.filter((i) => matches(i, needle)).length, 0);
  // While searching, a warehouse with no match gives way to the first one that has it.
  const chosen = warehouses.find((w) => w.id === picked) ?? warehouses[0];
  const current = needle && chosen && found(chosen) === 0 ? (warehouses.find((w) => found(w) > 0) ?? chosen) : chosen;
  const cards = current ? rackTree(current.locations).filter((n) => showEmpty || !isEmpty(n)) : [];

  return (
    <PageBody>
      <PageHeader title="Racks" description="What is in which location, warehouse by warehouse." />
      {board.isPending ? (
        <div className="grid gap-3 md:grid-cols-3"><Skeleton className="h-40" /><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
      ) : board.isError ? (
        <ErrorState error={board.error} onRetry={() => board.refetch()} />
      ) : !current ? (
        <EmptyState
          icon={Warehouse}
          title="No warehouses yet"
          description="Add a warehouse and its locations in Masters."
          action={seesStocks ? <Button asChild><Link href="/inventory/masters">Go to Masters</Link></Button> : undefined}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Input aria-label="Search product or code" placeholder="Search product or code" className="max-w-xs" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
              Show empty
            </label>
          </div>
          <div role="tablist" aria-label="Warehouses" className="flex flex-wrap gap-1 border-b">
            {warehouses.map((w) => (
              <button
                key={w.id}
                type="button"
                role="tab"
                aria-selected={w.id === current.id}
                onClick={() => setPicked(w.id)}
                className={cn('-mb-px border-b-2 px-3 py-2 font-medium', w.id === current.id ? 'border-primary' : 'text-muted-foreground border-transparent')}
              >
                {w.name}
                {needle && <span className="bg-primary-soft tabular ml-2 rounded-full px-1.5 text-xs">{found(w)}</span>}
              </button>
            ))}
          </div>
          {needle && warehouses.every((w) => found(w) === 0) && <p className="text-muted-foreground">No location holds “{typed.trim()}”.</p>}
          {cards.length === 0 ? (
            <p className="text-muted-foreground py-6 text-center">{current.locations.length === 0 ? 'This warehouse has no locations yet. Add them in Masters.' : 'Every location here is empty.'}</p>
          ) : (
            <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {cards.map((node) => (
                <section key={node.id} aria-label={node.name} className={cn('bg-card min-w-0 rounded-xl border', needle && (holds(node, needle) ? 'border-primary ring-primary/30 ring-2' : 'opacity-40'))}>
                  <h2 className="flex items-center gap-2 border-b px-3 py-2 font-semibold">
                    <span className="min-w-0 flex-1 truncate">{node.name}</span>
                    <Tags node={node} />
                  </h2>
                  <div className="p-2">
                    <Contents node={node} needle={needle} onOpen={setOpen} top />
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
      {open && <ItemPanel variantId={open} warehouses={warehouses} onClose={() => setOpen(null)} onMove={(start) => { setOpen(null); setMove(start); }} />}
      {move && <TransferDialog start={move} onClose={() => setMove(null)} />}
    </PageBody>
  );
}

const Tags = ({ node }: { node: RackNode }) => (
  <>
    {node.quality && <span className="bg-info-soft text-info rounded-full px-1.5 text-xs font-medium">QC</span>}
    {node.archived && <span className="bg-warning-soft text-warning rounded-full px-1.5 text-xs font-medium">Archived</span>}
  </>
);

/** A location's own stock, then each location inside it. */
function Contents({ node, needle, onOpen, top }: { node: RackNode; needle: string; onOpen: (variantId: string) => void; top?: boolean }) {
  if (node.items.length === 0 && node.children.length === 0) return <p className="text-muted-foreground px-1 py-1 text-xs">Empty</p>;
  return (
    <div className="space-y-1">
      {top && node.children.length > 0 && node.items.length > 0 && <p className="text-muted-foreground px-1 text-xs">Directly here</p>}
      {node.items.length > 0 && (
        <ul>
          {node.items.map((i) => (
            <li key={i.variantId}>
              <button
                type="button"
                onClick={() => onOpen(i.variantId)}
                className={cn('hover:bg-muted flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left', needle && matches(i, needle) && 'bg-primary-soft')}
              >
                <Picture item={i} />
                <span className="min-w-0 flex-1 truncate" title={`${i.label} (${i.code})`}>{i.label}</span>
                <span className="tabular shrink-0 text-right">
                  {qty(i)}
                  {i.reserved > 0 && <span className="text-muted-foreground block text-xs">{formatQty(i.reserved)} reserved</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {node.children.map((c) => (
        <details key={c.id} open className="border-t pt-1">
          <summary className="flex cursor-pointer items-center gap-2 px-1 py-1 text-xs font-semibold">
            {c.name}
            <Tags node={c} />
          </summary>
          <div className="pl-3">
            <Contents node={c} needle={needle} onOpen={onOpen} />
          </div>
        </details>
      ))}
    </div>
  );
}

const Picture = ({ item }: { item: RackItemDto }) =>
  item.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={item.image} alt="" className="size-8 shrink-0 rounded object-cover" />
  ) : (
    <span aria-hidden className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded"><Package className="size-4" /></span>
  );

/** Every place one item is, with a way to move it. */
function ItemPanel({ variantId, warehouses, onClose, onMove }: { variantId: string; warehouses: Warehouses; onClose: () => void; onMove: (start: TransferStart) => void }) {
  const perms = useMyPermissions().data;
  const canMove = perms?.stocks?.level === 'EDIT' || perms?.warehouse?.level === 'EDIT';
  const seesStocks = useCanOpen('stocks');
  const places = warehouses.flatMap((w) => w.locations.flatMap((l) => l.items.filter((i) => i.variantId === variantId).map((item) => ({ l, item }))));
  const item = places[0]?.item;
  if (!item) return null;
  const total = places.reduce((n, p) => n + p.item.quantity, 0);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{item.label}</SheetTitle>
          <SheetDescription>{item.code} · {qty({ quantity: total, unit: item.unit })} in all</SheetDescription>
        </SheetHeader>
        <ul className="space-y-3 px-4">
          {places.map(({ l, item: here }) => (
            <li key={l.id} className="rounded-lg border p-3">
              <p className="font-medium break-words">{l.path}</p>
              <p className="tabular text-muted-foreground text-xs">
                On hand {qty(here)} · reserved {formatQty(here.reserved)} · free {formatQty(here.quantity - here.reserved)}
              </p>
              {canMove && !l.archived && here.quantity > here.reserved && (
                <Button variant="outline" size="sm" className="mt-2" onClick={() => onMove({ fromLocationId: l.id, variantId, label: here.label, free: here.quantity - here.reserved })}>
                  <ArrowLeftRight /> Move
                </Button>
              )}
            </li>
          ))}
        </ul>
        {seesStocks && (
          <Button variant="link" asChild className="self-start px-4">
            <Link href={`/inventory/products/${item.productId}`}>Open product</Link>
          </Button>
        )}
      </SheetContent>
    </Sheet>
  );
}
