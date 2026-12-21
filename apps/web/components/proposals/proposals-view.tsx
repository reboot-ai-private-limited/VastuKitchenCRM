'use client';

import type { LeadDto, ProposalDto, ProposalKind } from '@vastu/contracts';
import { FileText, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDebounced } from '@/hooks/use-debounced';
import { useLeads } from '@/lib/api/leads';
import { useProductTypes } from '@/lib/api/product-types';
import { PROPOSAL_PAGE_SIZE, useProposals } from '@/lib/api/proposals';
import { useAuth } from '@/lib/auth';
import { formatINR, relativeAge } from '@/lib/format';
import { DEFAULT_FILTERS, STATUS_LABEL, formatPhone } from '@/lib/leads';
import { proposalChip } from '@/lib/proposals';
import { DeleteProposalDialog } from './delete-proposal-dialog';
import { cn } from '@/lib/utils';

const ALL = '__all__';

/** Brochures (template, no pricing) and Proposals (files + quoted amount) share this list. */
export const KIND_TEXT = {
  BROCHURE: { one: 'brochure', many: 'brochures', title: 'Brochures', base: '/brochures' },
  FILES: { one: 'proposal', many: 'proposals', title: 'Proposals', base: '/proposals' },
} as const;

export function ProposalChipBadge({
  p,
}: {
  p: Pick<ProposalDto, 'status' | 'firstSeenAt' | 'convertedAt'>;
}) {
  const c = p.convertedAt ? ({ tone: 'success', label: 'Won' } as const) : proposalChip(p);
  return <StatusBadge kind="tone" tone={c.tone} label={c.label} />;
}

export function ProposalsView({ kind = 'FILES' }: { kind?: ProposalKind }) {
  const T = KIND_TEXT[kind];
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const status =
    (['DRAFT', 'SENT', 'WON'] as const).find((s) => s === params.get('status')) ?? null;
  const type = params.get('type');
  const from = params.get('from');
  const to = params.get('to');
  const range = from && to ? { from, to } : null;
  const filtered = !!(status || type || range);
  const productTypes = useProductTypes();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState<ProposalDto | null>(null);
  // Admin can delete anything (a sent one also disappears for the customer); the person who made a draft can delete it.
  const canDelete = (p: ProposalDto) =>
    user?.role === 'ADMIN' || (p.status === 'DRAFT' && p.createdBy?.id === user?.id);
  const [text, setText] = useState('');
  const search = useDebounced(text.trim(), 300);
  const q = useProposals({
    page,
    status: status === 'WON' ? null : status,
    won: status === 'WON',
    type,
    from,
    to,
    kind,
    search,
  });
  const data = q.data;

  /** Changes some filters in the URL and goes back to the first page unless one is given. */
  const go = (next: Partial<Record<'status' | 'type' | 'from' | 'to' | 'page', string | null>>) => {
    const p = new URLSearchParams(params);
    p.delete('page');
    for (const [key, value] of Object.entries(next)) {
      if (value) p.set(key, value);
      else p.delete(key);
    }
    router.replace(`${T.base}${p.size ? `?${p}` : ''}`, { scroll: false });
  };

  return (
    <PageBody>
      <PageHeader
        title={T.title}
        description={data ? `${data.total} ${data.total === 1 ? T.one : T.many}` : undefined}
        actions={
          <>
            <Button onClick={() => setPicking(true)}>
              <Plus /> New {T.one}
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-sm">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            aria-label={`Search ${T.many}`}
            placeholder={`Search ${T.many}…`}
            className="pl-8"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (page > 1) go({});
            }}
          />
        </div>
        <Select
          value={status ?? ALL}
          onValueChange={(v) => go({ status: v === ALL ? null : v })}
        >
          <SelectTrigger aria-label="Status" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All {T.many}</SelectItem>
            <SelectItem value="DRAFT">Drafts</SelectItem>
            <SelectItem value="SENT">Sent</SelectItem>
            {kind === 'FILES' && <SelectItem value="WON">Won</SelectItem>}
          </SelectContent>
        </Select>
        {kind === 'FILES' && (
          <Select value={type ?? ALL} onValueChange={(v) => go({ type: v === ALL ? null : v })}>
            <SelectTrigger aria-label="Type" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All types</SelectItem>
              {productTypes.types.map((t) => (
                <SelectItem key={t.key} value={t.key}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <DateRangePicker
          value={range}
          placeholder={status === 'WON' ? 'Won on any date' : 'Made on any date'}
          onChange={(r) => go({ from: r.from, to: r.to })}
        />
        {range && (
          <Button variant="ghost" size="sm" onClick={() => go({ from: null, to: null })}>
            Clear dates
          </Button>
        )}
      </div>

      <div className="bg-card shadow-card overflow-hidden rounded-xl border">
        {q.isError && !data ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isPending ? (
          <div className="space-y-3 p-4" aria-hidden>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={filtered || search ? `No ${T.many} here` : `No ${T.many} yet`}
            description={
              kind === 'FILES'
                ? 'Make one from a lead: add the design images, videos and PDFs, then send it on WhatsApp.'
                : 'Make one from a lead with a template, then send it on WhatsApp.'
            }
            action={
              <Button onClick={() => setPicking(true)}>
                <Plus /> New {T.one}
              </Button>
            }
          />
        ) : data ? (
          <>
            <Table className={cn(q.isPlaceholderData && 'opacity-60 transition-opacity')}>
              <TableHeader>
                <TableRow>
                  <TableHead className="capitalize">{T.one}</TableHead>
                  {kind === 'FILES' && <TableHead className="text-right">Quoted</TableHead>}
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Sent</TableHead>
                  <TableHead className="hidden lg:table-cell">Seen</TableHead>
                  <TableHead className="hidden lg:table-cell">Owner</TableHead>
                  <TableHead className="w-px whitespace-nowrap">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((p) => (
                  <TableRow
                    key={p.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/proposals/${p.id}`)}
                  >
                    <TableCell>
                      <Link
                        href={`/proposals/${p.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="focus-visible:ring-ring rounded-sm font-semibold outline-none focus-visible:ring-2"
                      >
                        <span className="tabular">{p.number}</span>
                      </Link>
                      <span className="text-muted-foreground block text-xs">
                        {[p.title, p.customer.name, ...p.productTypes.map(productTypes.label)].join(' · ')}
                      </span>
                    </TableCell>
                    {kind === 'FILES' && (
                      <TableCell className="tabular text-right font-medium">
                        {p.quotedAmount === null ? '—' : formatINR(p.quotedAmount)}
                      </TableCell>
                    )}
                    <TableCell>
                      <ProposalChipBadge p={p} />
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden md:table-cell">
                      {p.sentAt ? relativeAge(p.sentAt) : '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden lg:table-cell">
                      {p.firstSeenAt
                        ? `${relativeAge(p.firstSeenAt)} · ${p.seenCount}×`
                        : p.sentAt
                          ? 'Not yet'
                          : '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden lg:table-cell">
                      {p.createdBy?.name ?? '—'}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      {canDelete(p) && (
                        <button
                          type="button"
                          onClick={() => setDeleting(p)}
                          className="text-danger cursor-pointer text-sm hover:underline focus-visible:underline focus-visible:outline-none"
                        >
                          Delete
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5">
                <p className="text-muted-foreground tabular text-xs">
                  {(data.page - 1) * PROPOSAL_PAGE_SIZE + 1}–
                  {Math.min(data.page * PROPOSAL_PAGE_SIZE, data.total)} of {data.total}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.page <= 1}
                    onClick={() => go({ page: data.page > 2 ? String(data.page - 1) : null })}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.page >= data.totalPages}
                    onClick={() => go({ page: String(data.page + 1) })}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
      <LeadPicker kind={kind} open={picking} onOpenChange={setPicking} />
      {deleting && (
        <DeleteProposalDialog
          proposal={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => setDeleting(null)}
        />
      )}
    </PageBody>
  );
}

/** A proposal belongs to a lead, so "New proposal" starts by choosing one. */
function LeadPicker({
  open,
  onOpenChange,
  kind,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  kind: ProposalKind;
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const search = text.trim();
  const filters = useMemo(() => ({ ...DEFAULT_FILTERS, search }), [search]);
  const leads = useLeads(filters, open);
  const items: LeadDto[] = leads.data?.items ?? [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Which lead is it for?</DialogTitle>
          <DialogDescription>Search by name, phone or city.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            autoFocus
            aria-label="Search leads"
            className="pl-8"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
          {leads.isPending ? (
            <li className="p-3">
              <Skeleton className="h-8 w-full" />
            </li>
          ) : items.length === 0 ? (
            <li className="text-muted-foreground p-4 text-center text-sm">No leads found.</li>
          ) : (
            items.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  className="hover:bg-primary-soft/50 focus-visible:bg-primary-soft/50 flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left outline-none"
                  onClick={() =>
                    router.push(
                      kind === 'BROCHURE'
                        ? `/leads/${l.id}?brochure=1`
                        : `/proposals/new?leadId=${l.id}`,
                    )
                  }
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{l.name}</span>
                    <span className="tabular text-muted-foreground text-xs">
                      {formatPhone(l.phone)}
                    </span>
                  </span>
                  <span className="text-muted-foreground shrink-0 text-xs">
                    {STATUS_LABEL[l.status]}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
