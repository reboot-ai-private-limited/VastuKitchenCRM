'use client';

import { History } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuditLog } from '@/lib/api/inventory';
import { useAuth } from '@/lib/auth';
import { AuditEntries } from './audit-entries';

/** "History": the audit log of this record in a side panel. Admins only (the log itself is Super admin only). */
export function HistoryLink({ search }: { search: string }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (user?.role !== 'ADMIN') return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <History /> History
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-lg">
          <SheetHeader className="p-0">
            <SheetTitle>History of {search}</SheetTitle>
            <SheetDescription>Who did what, and when. Newest first.</SheetDescription>
          </SheetHeader>
          {open && <HistoryBody search={search} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function HistoryBody({ search }: { search: string }) {
  const [page, setPage] = useState(1);
  const log = useAuditLog({ page, pageSize: 20, search });
  if (log.isPending) return <Skeleton className="h-40 w-full" />;
  if (log.isError) return <ErrorState error={log.error} onRetry={() => log.refetch()} />;
  const { items, totalPages } = log.data;
  return (
    <div className="space-y-3">
      {items.length === 0 ? <p className="text-muted-foreground text-sm">Nothing logged for this yet.</p> : <AuditEntries entries={items} />}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {page} of {totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      <Link href={`/audit-log?search=${encodeURIComponent(search)}`} className="text-primary text-sm underline-offset-2 hover:underline">
        Open the full audit log
      </Link>
    </div>
  );
}
