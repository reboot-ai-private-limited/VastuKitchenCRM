'use client';

import { auditPriority } from '@vastu/contracts';
import { ScrollText } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Fragment, useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuditLog } from '@/lib/api/inventory';
import { useDebounced } from '@/hooks/use-debounced';
import { cn } from '@/lib/utils';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** "purchase_order.confirm" → "Purchase order · confirm". */
const actionLabel = (a: string) => {
  const [what = '', verb = ''] = a.split('.');
  const w = what.replace(/_/g, ' ');
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} · ${verb.replace(/_/g, ' ')}`;
};

export function AuditLogView() {
  const [page, setPage] = useState(1);
  const initial = useSearchParams().get('search') ?? '';
  const [typed, setTyped] = useState(initial);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [important, setImportant] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const search = useDebounced(typed.trim(), 250);
  const log = useAuditLog({
    page,
    ...(search ? { search } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(important ? { priority: 'true' as const } : {}),
  });
  const rows = log.data?.items ?? [];

  return (
    <PageBody>
      <PageHeader
        title="Audit log"
        description="Who did what, and when. Only a Super admin can see this; nothing here can be edited."
      />
      <div className="flex flex-wrap items-end gap-2">
        <Input
          aria-label="Search the log"
          placeholder="Search person, record or action"
          className="max-w-xs"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setPage(1);
          }}
        />
        <label className="text-muted-foreground text-xs">
          From
          <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        </label>
        <label className="text-muted-foreground text-xs">
          To
          <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </label>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={important} onChange={(e) => { setImportant(e.target.checked); setPage(1); }} />
          High priority only
        </label>
      </div>

      <div className="bg-card overflow-hidden rounded-xl border">
        {log.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : log.isError ? (
          <ErrorState error={log.error} onRetry={() => log.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={ScrollText} title={important ? 'No damage or recounts' : 'Nothing logged yet'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Record</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const priority = auditPriority(r);
                return (
                <Fragment key={r.id}>
                  <TableRow
                    className={cn('cursor-pointer', priority === 'DAMAGE' && 'bg-red-500/10 hover:bg-red-500/15', priority === 'RECOUNT' && 'bg-amber-500/10 hover:bg-amber-500/15')}
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                  >
                    <TableCell className="whitespace-nowrap">{when(r.at)}</TableCell>
                    <TableCell>{r.actor ? `${r.actor.name} (${r.actor.role})` : 'System'}</TableCell>
                    <TableCell>
                      {actionLabel(r.action)}
                      {priority && (
                        <span className={cn('ml-2 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', priority === 'DAMAGE' ? 'bg-red-600 text-white' : 'bg-amber-500 text-black')}>
                          High priority · {priority === 'DAMAGE' ? 'Damage' : 'Recount'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>{r.entityLabel ?? r.entityId ?? '—'}</TableCell>
                  </TableRow>
                  {open === r.id && (
                    <TableRow key={`${r.id}-d`}>
                      <TableCell colSpan={4} className="bg-muted/40">
                        <div className="grid gap-3 text-xs sm:grid-cols-2">
                          <div>
                            <p className="mb-1 font-medium">Before</p>
                            <pre className="overflow-x-auto whitespace-pre-wrap">
                              {r.before ? JSON.stringify(r.before, null, 2) : '—'}
                            </pre>
                          </div>
                          <div>
                            <p className="mb-1 font-medium">After</p>
                            <pre className="overflow-x-auto whitespace-pre-wrap">
                              {r.after ? JSON.stringify(r.after, null, 2) : '—'}
                            </pre>
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
      {log.data && log.data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {log.data.page} of {log.data.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= log.data.totalPages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </PageBody>
  );
}
