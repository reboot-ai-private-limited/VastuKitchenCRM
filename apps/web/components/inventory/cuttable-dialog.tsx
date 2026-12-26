'use client';

import type { ProductDto } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/use-debounced';
import { ApiError } from '@/lib/api/client';
import { useMarkCuttable, useProducts } from '@/lib/api/inventory';
import { parseQty } from '@/lib/stocks';

type Variant = ProductDto['variants'][number];
const sizesOf = (p: ProductDto) => p.variants.filter((v) => !v.archived);
const nameOf = (v: Variant) => [v.brandName, v.size, v.color, v.dimension].filter(Boolean).join(' · ') || v.code;

/** Tick many products and give the full length of each size, so their bars can be cut. */
export function CuttableDialog({ onClose, initial, onMarked }: { onClose: () => void; initial?: ProductDto[]; onMarked?: () => void }) {
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(typed.trim(), 250);
  const list = useProducts({ page, search, categoryId: null, lowOnly: false, includeArchived: false });
  // The product is kept, so what is ticked stays ticked while searching for more.
  const [ticked, setTicked] = useState(() => new Map((initial ?? []).map((p) => [p.id, p])));
  const [lengths, setLengths] = useState<Record<string, string>>({});
  const [all, setAll] = useState('');
  const [error, setError] = useState<string | null>(null);
  const mark = useMarkCuttable();
  const lengthOf = (v: Variant) => lengths[v.id] ?? (v.length != null ? String(v.length) : '');
  const numberOf = (v: Variant) => parseQty(lengthOf(v)) ?? 0;

  function toggle(p: ProductDto) {
    const next = new Map(ticked);
    if (next.has(p.id)) next.delete(p.id);
    else next.set(p.id, p);
    setTicked(next);
  }

  function applyToAll() {
    if ((parseQty(all) ?? 0) <= 0) return setError('Enter a length above 0.');
    setError(null);
    const next = { ...lengths };
    for (const p of ticked.values()) for (const v of sizesOf(p)) next[v.id] = all;
    setLengths(next);
  }

  function save() {
    const picked = [...ticked.values()];
    const missing = picked.find((p) => sizesOf(p).some((v) => numberOf(v) <= 0));
    if (missing) return setError(`Enter the length of every size of ${missing.name}.`);
    setError(null);
    mark.mutate(
      { items: picked.map((p) => ({ productId: p.id, lengths: sizesOf(p).map((v) => ({ variantId: v.id, length: numberOf(v) })) })) },
      {
        onSuccess: ({ marked }) => {
          toast.success(`${marked} ${marked === 1 ? 'product' : 'products'} can now be cut`);
          onMarked?.();
          onClose();
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !mark.isPending && !o && onClose()}>
      <DialogContent className="max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Products that can be cut</DialogTitle>
          <DialogDescription>Tick the products sold in cut lengths and enter the full length of one bar, in feet.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Search products to mark" placeholder="Search name or code" value={typed} onChange={(e) => { setTyped(e.target.value); setPage(1); }} />
        <ul className="max-h-56 overflow-y-auto rounded-md border">
          {list.data?.items.map((p) => (
            <li key={p.id}>
              <label className="hover:bg-accent flex items-center gap-2 px-3 py-1.5 text-sm">
                <input type="checkbox" checked={ticked.has(p.id)} onChange={() => toggle(p)} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {p.canBeCut && <span className="text-muted-foreground text-xs">Marked</span>}
              </label>
            </li>
          ))}
          {list.data?.items.length === 0 && <li className="text-muted-foreground px-3 py-3 text-sm">No product found</li>}
          {list.isPending && <li className="text-muted-foreground px-3 py-3 text-sm">Loading…</li>}
          {list.isError && <li className="text-destructive px-3 py-3 text-sm">Products could not be loaded.</li>}
        </ul>
        {list.data && list.data.totalPages > 1 && (
          <div className="flex items-center justify-between text-sm">
            <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span className="text-muted-foreground">Page {list.data.page} of {list.data.totalPages}</span>
            <Button type="button" variant="outline" size="sm" disabled={page >= list.data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
        {ticked.size > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Input aria-label="Length for all ticked, in feet" inputMode="decimal" placeholder="Length in ft" className="w-32" value={all} onChange={(e) => setAll(e.target.value)} />
              <Button type="button" variant="outline" size="sm" onClick={applyToAll}>Apply to all ticked</Button>
            </div>
            {[...ticked.values()].map((p) => (
              <fieldset key={p.id} className="rounded-md border p-3">
                <legend className="px-1 text-sm font-medium">{p.name}</legend>
                <div className="space-y-2">
                  {sizesOf(p).map((v) => (
                    <label key={v.id} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">{nameOf(v)}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        <Input aria-label={`Length of ${p.name} ${nameOf(v)} in feet`} inputMode="decimal" className="w-24" value={lengthOf(v)} onChange={(e) => setLengths({ ...lengths, [v.id]: e.target.value })} />
                        ft
                      </span>
                    </label>
                  ))}
                </div>
                <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => toggle(p)}>Untick</Button>
              </fieldset>
            ))}
          </div>
        )}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={mark.isPending} onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={mark.isPending || ticked.size === 0} onClick={save}>
            {mark.isPending ? 'Saving…' : ticked.size > 0 ? `Mark ${ticked.size}` : 'Mark'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
