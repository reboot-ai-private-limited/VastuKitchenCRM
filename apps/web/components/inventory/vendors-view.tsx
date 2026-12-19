'use client';

import type { MasterDto } from '@vastu/contracts';
import { Archive, ArchiveRestore, Pencil, Plus, Truck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useMasters, useUpdateMaster } from '@/lib/api/inventory';
import { cn } from '@/lib/utils';
import { MasterDialog } from './masters-view';

/** Who we buy from. Each vendor opens to its own page: orders, products and the prices paid. */
export function VendorsView() {
  const [typed, setTyped] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<MasterDto | 'new' | null>(null);
  const list = useMasters('vendor', { includeArchived: showArchived });
  const update = useUpdateMaster();
  const q = typed.trim().toLowerCase();
  const rows = (list.data?.items ?? []).filter(
    (v) => q === '' || [v.name, v.phone, v.gstin].some((x) => x?.toLowerCase().includes(q)),
  );

  function toggleArchive(m: MasterDto) {
    update.mutate(
      { id: m.id, body: { archived: !m.archived } },
      {
        onSuccess: () => toast.success(m.archived ? 'Restored' : 'Archived'),
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save.'),
      },
    );
  }

  return (
    <PageBody>
      <PageHeader
        title="Vendors"
        description="Who you buy from. Open one to see its orders and the prices you paid."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add vendor
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <Input aria-label="Search vendors" placeholder="Search name, phone or GSTIN" className="max-w-xs" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <label className="text-muted-foreground flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      </div>
      <div className="bg-card overflow-hidden rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Truck}
            title={q ? 'No vendor matches' : 'No vendors yet'}
            action={
              q ? undefined : (
                <Button onClick={() => setEditing('new')}>
                  <Plus /> Add vendor
                </Button>
              )
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>GSTIN</TableHead>
                <TableHead className="w-24 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((v) => (
                <TableRow key={v.id} className={cn(v.archived && 'text-muted-foreground')}>
                  <TableCell className="font-medium">
                    <Link href={`/inventory/vendors/${v.id}`} className="hover:underline">
                      {v.name}
                    </Link>
                    {v.archived && <span className="ml-2 text-xs">(archived)</span>}
                  </TableCell>
                  <TableCell>{v.phone ?? '—'}</TableCell>
                  <TableCell>{v.gstin ?? '—'}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" aria-label={`Edit ${v.name}`} onClick={() => setEditing(v)}>
                      <Pencil />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`${v.archived ? 'Restore' : 'Archive'} ${v.name}`} disabled={update.isPending} onClick={() => toggleArchive(v)}>
                      {v.archived ? <ArchiveRestore /> : <Archive />}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {editing && (
        <MasterDialog key={editing === 'new' ? 'new-vendor' : editing.id} kind="vendor" master={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </PageBody>
  );
}
