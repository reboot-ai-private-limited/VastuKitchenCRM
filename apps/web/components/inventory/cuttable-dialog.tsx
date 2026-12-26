'use client';

import { sheetSizeFromName, type CutType, type ProductDto, variantBits } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/use-debounced';
import { ApiError } from '@/lib/api/client';
import { useMarkCuttable, useProducts } from '@/lib/api/inventory';
import { SizeInput, sizeReady, type SizeValue } from './size-inputs';

type Variant = ProductDto['variants'][number];
const sizesOf = (p: ProductDto) => p.variants.filter((v) => !v.archived);
const nameOf = (v: Variant) => variantBits(v).join(' · ') || v.code;
/** Boards are usually named with their size ("8*6"), which is the best first guess. */
const sheetFound = (p: ProductDto, v: Variant) => sheetSizeFromName(`${v.size ?? ''} ${v.dimension ?? ''}`) ?? sheetSizeFromName(p.name);
// Only a product whose unit is a sheet: "20*8" on a drawer slide is not a board.
const guessType = (p: ProductDto): CutType => (p.canBeCut ? p.cutType : p.unitCutType === 'SHEET' ? 'SHEET' : 'LENGTH');
const sel = 'border-input bg-background h-8 rounded-md border px-2 text-sm';

/** Tick many products and check the full size of each, so they can be cut. */
export function CuttableDialog({ onClose, initial, onMarked }: { onClose: () => void; initial?: ProductDto[]; onMarked?: () => void }) {
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(typed.trim(), 250);
  const list = useProducts({ page, search, categoryId: null, lowOnly: false, includeArchived: false });
  // The product is kept, so what is ticked stays ticked while searching for more.
  const [ticked, setTicked] = useState(() => new Map((initial ?? []).map((p) => [p.id, p])));
  const [types, setTypes] = useState<Record<string, CutType>>({});
  const [sizes, setSizes] = useState<Record<string, SizeValue>>({});
  const [allType, setAllType] = useState<CutType>('SHEET');
  const [all, setAll] = useState<SizeValue>({ length: null, width: null });
  // Bumped by "Apply to all", so the boxes show the new numbers.
  const [applied, setApplied] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const mark = useMarkCuttable();

  const typeOf = (p: ProductDto) => types[p.id] ?? guessType(p);
  const sizeOf = (p: ProductDto, v: Variant): SizeValue => {
    if (sizes[v.id]) return sizes[v.id]!;
    const found = typeOf(p) === 'SHEET' && p.unitCutType === 'SHEET' && !v.width ? sheetFound(p, v) : null;
    return found ?? { length: v.length, width: v.width };
  };

  function toggle(p: ProductDto) {
    const next = new Map(ticked);
    if (next.has(p.id)) next.delete(p.id);
    else next.set(p.id, p);
    setTicked(next);
  }

  function applyToAll() {
    if (!sizeReady(all, allType === 'SHEET')) return setError(allType === 'SHEET' ? 'Enter both sides.' : 'Enter a length.');
    setError(null);
    const nextTypes = { ...types };
    const nextSizes = { ...sizes };
    for (const p of ticked.values()) {
      nextTypes[p.id] = allType;
      for (const v of sizesOf(p)) nextSizes[v.id] = all;
    }
    setTypes(nextTypes);
    setSizes(nextSizes);
    setApplied((n) => n + 1);
  }

  function save() {
    const picked = [...ticked.values()];
    const missing = picked.find((p) => sizesOf(p).some((v) => !sizeReady(sizeOf(p, v), typeOf(p) === 'SHEET')));
    if (missing) return setError(`Enter the full size of every kind of ${missing.name}.`);
    setError(null);
    mark.mutate(
      {
        items: picked.map((p) => ({
          productId: p.id,
          cutType: typeOf(p),
          lengths: sizesOf(p).map((v) => {
            const s = sizeOf(p, v);
            return { variantId: v.id, length: s.length as number, ...(typeOf(p) === 'SHEET' ? { width: s.width as number } : {}) };
          }),
        })),
      },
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

  const typeOptions = (
    <>
      <option value="SHEET">Sheet</option>
      <option value="LENGTH">By length</option>
    </>
  );

  return (
    <Dialog open onOpenChange={(o) => !mark.isPending && !o && onClose()}>
      <DialogContent className="max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Products that can be cut</DialogTitle>
          <DialogDescription>Tick the products you cut, then check the full size of one sheet or bar. Sizes written in a name, like 8*6, are filled in for you.</DialogDescription>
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
            {ticked.size > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Cutting for all ticked" className={sel} value={allType} onChange={(e) => setAllType(e.target.value as CutType)}>{typeOptions}</select>
                <SizeInput label="All ticked" sheet={allType === 'SHEET'} value={all} onChange={setAll} />
                <Button type="button" variant="outline" size="sm" onClick={applyToAll}>Apply to all ticked</Button>
              </div>
            )}
            {[...ticked.values()].map((p) => (
              <fieldset key={p.id} className="min-w-0 rounded-md border p-3">
                <legend className="px-1 text-sm font-medium break-all">{p.name}</legend>
                <div className="space-y-2">
                  <select aria-label={`Cutting for ${p.name}`} className={sel} value={typeOf(p)} onChange={(e) => setTypes({ ...types, [p.id]: e.target.value as CutType })}>{typeOptions}</select>
                  {sizesOf(p).map((v) => (
                    <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">{nameOf(v)}</span>
                      <SizeInput key={`${applied}-${typeOf(p)}`} label={`${p.name} ${nameOf(v)}`} sheet={typeOf(p) === 'SHEET'} value={sizeOf(p, v)} onChange={(s) => setSizes({ ...sizes, [v.id]: s })} />
                    </div>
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
