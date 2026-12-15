'use client';

import { Inbox, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { NotFoundView } from '@/components/common/not-found-view';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Pager } from '@/components/hr/profile/pager';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useBulkAssignLeads, useLeadPool } from '@/lib/api/leads';
import { useAuth } from '@/lib/auth';
import { relativeAge } from '@/lib/format';
import { PRODUCT_OF_INTEREST_LABEL, SOURCE_LABEL, formatPhone, leadPermissions } from '@/lib/leads';
import { LeadsTabs } from './leads-tabs';

/** Leads nobody owns yet. A Sales leader or Admin ticks some and gives them to a sales person. */
export function LeadsPool() {
  const { user } = useAuth();
  const allowed = leadPermissions(user?.role, user?.isLead).pool;
  const [page, setPage] = useState(1);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [to, setTo] = useState('');
  const q = useLeadPool(page, search);
  const assign = useBulkAssignLeads();

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [text]);

  if (!allowed) return <NotFoundView />;
  const items = q.data?.items ?? [];
  const everyone = items.length > 0 && items.every((l) => picked.has(l.id));
  const toggle = (id: string, on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const who = q.data?.salespeople.find((s) => s.id === to)?.name;

  function run() {
    assign.mutate(
      { leadIds: [...picked], userId: to },
      {
        onSuccess: (r) => {
          toast.success(`${r.assigned} ${r.assigned === 1 ? 'lead' : 'leads'} assigned to ${who}${r.skipped ? ` · ${r.skipped} already taken` : ''}`);
          setPicked(new Set());
        },
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <PageBody>
      <LeadsTabs active="pool" poolCount={q.data?.total} />
      <PageHeader
        title="Leads pool"
        description={q.data ? `${q.data.total} unassigned ${q.data.total === 1 ? 'lead' : 'leads'}. Tick the ones to hand out.` : undefined}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden />
          <Input type="search" aria-label="Search the pool" placeholder="Search name, phone or city" className="pl-8" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-sm">{picked.size} selected</span>
          <Select value={to} onValueChange={setTo}>
            <SelectTrigger aria-label="Assign to" className="w-48">
              <SelectValue placeholder="Assign to…" />
            </SelectTrigger>
            <SelectContent>
              {q.data?.salespeople.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={run} disabled={!picked.size || !to || assign.isPending}>
            {assign.isPending ? 'Assigning…' : `Assign ${picked.size || ''}`.trim()}
          </Button>
        </div>
      </div>

      <div className="bg-card shadow-card overflow-hidden rounded-xl border">
        {q.isError && !q.data ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={Inbox} title={search ? 'No lead matches' : 'The pool is empty'} description={search ? 'Try another name or phone.' : 'Every lead has an owner.'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Select all on this page"
                    checked={everyone}
                    onCheckedChange={(c) => setPicked((p) => {
                      const n = new Set(p);
                      for (const l of items) {
                        if (c === true) n.add(l.id);
                        else n.delete(l.id);
                      }
                      return n;
                    })}
                  />
                </TableHead>
                <TableHead>Lead</TableHead>
                <TableHead className="hidden md:table-cell">Source</TableHead>
                <TableHead className="hidden lg:table-cell">City</TableHead>
                <TableHead className="hidden sm:table-cell">Added</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((l) => (
                <TableRow key={l.id} data-state={picked.has(l.id) ? 'selected' : undefined}>
                  <TableCell>
                    <Checkbox aria-label={`Select ${l.name}`} checked={picked.has(l.id)} onCheckedChange={(c) => toggle(l.id, c === true)} />
                  </TableCell>
                  <TableCell>
                    <span className="font-semibold">{l.name}</span>
                    <span className="tabular text-muted-foreground block text-xs">{formatPhone(l.phone)}</span>
                    {l.productsOfInterest.length > 0 && (
                      <span className="text-muted-foreground block text-xs">{l.productsOfInterest.map((p) => PRODUCT_OF_INTEREST_LABEL[p]).join(', ')}</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">{SOURCE_LABEL[l.source]}</span>
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden lg:table-cell">{l.city ?? '—'}</TableCell>
                  <TableCell className="text-muted-foreground hidden sm:table-cell">{relativeAge(l.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <Pager page={page} total={q.data?.total ?? 0} size={20} onPage={setPage} />
    </PageBody>
  );
}
