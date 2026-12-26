'use client';

import { CUT_PIECE_STATUSES, CUT_PIECE_STATUS_LABEL, type CutPieceDto, type CutPieceStatus, formatSize} from '@vastu/contracts';
import { Plus, Ruler, Scissors, Search } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounced } from '@/hooks/use-debounced';
import { useCutPieces, useCuttableSizes, useMayChangePieces } from '@/lib/api/cut-pieces';
import { parseQty } from '@/lib/stocks';
import { AddPieceDialog, PieceActionDialog, PieceHistoryDialog, type PieceAction } from './cut-piece-dialogs';
import { SizeSelect } from './size-select';

const sel = 'border-input bg-card h-9 min-w-0 rounded-md border px-2 text-sm';

export function CutPiecesView() {
  const may = useMayChangePieces();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<CutPieceStatus | ''>('AVAILABLE');
  const [variantId, setVariantId] = useState('');
  const [min, setMin] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState<'CUT' | 'LEFTOVER' | null>(null);
  const [acting, setActing] = useState<{ piece: CutPieceDto; action: PieceAction } | null>(null);
  const [historyOf, setHistoryOf] = useState<CutPieceDto | null>(null);
  const search = useDebounced(text.trim(), 250) || undefined;
  const minLength = useDebounced(parseQty(min) || undefined, 250);
  const sizes = useCuttableSizes();
  const list = useCutPieces({ page, search, status: status || undefined, variantId: variantId || undefined, minLength });
  const rows = list.data?.items ?? [];
  /** A changed filter starts again at the first page. */
  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Cut pieces</h1>
          <p className="text-muted-foreground text-sm">Leftover lengths you can use again.</p>
        </div>
        {may && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setAdding('LEFTOVER')}>
              <Plus /> Add leftover
            </Button>
            <Button onClick={() => setAdding('CUT')}>
              <Scissors /> Cut a bar
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
        <div className="relative w-56 shrink-0">
          <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden />
          <Input aria-label="Search" placeholder="Search code, SO, customer" className="bg-card pl-8" value={text} onChange={(e) => filter(setText)(e.target.value)} />
        </div>
        <select aria-label="Status" className={sel} value={status} onChange={(e) => filter(setStatus)(e.target.value as CutPieceStatus | '')}>
          <option value="">All statuses</option>
          {CUT_PIECE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {CUT_PIECE_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <div className="min-w-56 flex-1">
          <SizeSelect
            value={variantId}
            placeholder="All products"
            options={[{ id: '', label: 'All products' }, ...(sizes.data ?? []).map((s) => ({ id: s.variantId, label: s.label, hint: s.code }))]}
            onPick={filter(setVariantId)}
          />
        </div>
        <Input aria-label="Every side at least this long, in feet" placeholder="Min side (ft)" inputMode="decimal" className="bg-card w-36" value={min} onChange={(e) => filter(setMin)(e.target.value)} />
      </div>

      <div className="bg-card overflow-x-auto rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Ruler} title="No pieces" description="Cut a bar, add a leftover, or save one from a finished delivery." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Piece</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead>Kept in</TableHead>
                <TableHead>From</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id} className={p.status === 'AVAILABLE' ? undefined : 'text-muted-foreground'}>
                  <TableCell>
                    <span className="font-medium">{p.code}</span>
                    {p.status !== 'AVAILABLE' && <span className="block text-xs">{CUT_PIECE_STATUS_LABEL[p.status]}</span>}
                  </TableCell>
                  <TableCell>
                    {p.label}
                    <span className="text-muted-foreground block text-xs">{p.variantCode}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatSize(p)}
                    {(p.length !== p.originalLength || p.width !== p.originalWidth) && <span className="text-muted-foreground block text-xs">was {formatSize({ length: p.originalLength, width: p.originalWidth })}</span>}
                  </TableCell>
                  <TableCell>{p.location}</TableCell>
                  <TableCell className="text-sm">
                    {p.source === 'DELIVERY' || p.source === 'ORDER' ? `${p.orderNumber} · ${p.customerName}` : p.source === 'CUT' ? 'Cut from stock' : p.source === 'SPLIT' ? 'Cut from a piece' : 'Added by hand'}
                    {p.projectName && <span className="text-muted-foreground block text-xs">{p.projectName}</span>}
                    {p.note && <span className="text-muted-foreground block text-xs">{p.note}</span>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => setHistoryOf(p)}>History</Button>
                    {may && p.status === 'AVAILABLE' && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => setActing({ piece: p, action: 'cut' })}>Cut</Button>{' '}
                        <Button size="sm" variant="ghost" onClick={() => setActing({ piece: p, action: 'correct' })}>Correct</Button>
                        <Button size="sm" variant="ghost" onClick={() => setActing({ piece: p, action: 'move' })}>Move</Button>
                        <Button size="sm" variant="ghost" onClick={() => setActing({ piece: p, action: 'damage' })}>Damaged</Button>
                        <Button size="sm" variant="ghost" onClick={() => setActing({ piece: p, action: 'remove' })}>Remove</Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {list.data && list.data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {list.data.page} of {list.data.totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= list.data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      {historyOf && <PieceHistoryDialog piece={historyOf} onClose={() => setHistoryOf(null)} />}
      {adding && <AddPieceDialog source={adding} onClose={() => setAdding(null)} />}
      {acting && <PieceActionDialog piece={acting.piece} action={acting.action} onClose={() => setActing(null)} />}
    </div>
  );
}
