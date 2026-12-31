'use client';

import { LEAD_PRIORITIES, LEAD_SOURCES, LEAD_STATUSES, type LeadDto } from '@vastu/contracts';
import {
  Archive,
  Clock,
  Columns3,
  ExternalLink,
  FileText,
  FileUp,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { MultiSelectFilter } from '@/components/common/multi-select-filter';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { ApiError } from '@/lib/api/client';
import {
  PAGE_SIZE,
  useAssignOptions,
  useBulkAssignLeads,
  useLeads,
  useUnassignedCount,
} from '@/lib/api/leads';
import { useAuth } from '@/lib/auth';
import { relativeAge } from '@/lib/format';
import {
  DEFAULT_FILTERS,
  PRIORITY_LABEL,
  SOURCE_LABEL,
  STATUS_LABEL,
  filtersToSearch,
  formatPhone,
  leadPermissions,
  leadRowActions,
  parseFilters,
  type LeadFilters,
  FOLLOW_UP_FILTERS,
  FOLLOW_UP_FILTER_LABEL,
  statusesFor,
  type FollowUpFilter,
  followUpOf,
} from '@/lib/leads';
import { PriorityBadge } from './priority';
import { useProductTypes } from '@/lib/api/product-types';
import { cn } from '@/lib/utils';
import { AddLeadDialog } from './add-lead-dialog';
import { FollowUpCell } from './follow-up';
import { ImportDialog } from './import-dialog';
import { LeadQuickActions } from './quick-actions';
import { UploadDocumentsDialog } from './upload-documents-dialog';
import { AssignDialog, StatusDialog } from './lead-dialogs';
import { LeadsBoard } from './leads-board';

const ALL = '__all__';

type Dialog = { kind: 'status' | 'assign' | 'upload' | 'followup'; lead: LeadDto } | null;

export function LeadsView() {
  const productTypes = useProductTypes();
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const can = leadPermissions(user?.role, user?.isLead);
  const filters = useMemo(() => parseFilters(params), [params]);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkTo, setBulkTo] = useState('');

  const setFilters = useCallback(
    (patch: Partial<LeadFilters>) => {
      // Any filter change goes back to page 1; only paging keeps the page.
      const next = { ...filters, page: 1, ...patch };
      setPicked(new Set());
      router.replace(`/leads${filtersToSearch(next)}`, { scroll: false });
    },
    [filters, router],
  );

  const clearFilters = () =>
    router.replace(`/leads${filtersToSearch({ ...DEFAULT_FILTERS, view: filters.view })}`, {
      scroll: false,
    });

  // The search box types freely and updates the URL after a short pause. The draft only counts
  // while the URL still holds the value it was typed over, so Clear or back/forward win.
  const [draft, setDraft] = useState<{ value: string; from: string } | null>(null);
  const text = draft && draft.from === filters.search ? draft.value : filters.search;
  useEffect(() => {
    if (!draft || draft.from !== filters.search || draft.value.trim() === filters.search) return;
    const t = setTimeout(() => setFilters({ search: draft.value.trim() }), 350);
    return () => clearTimeout(t);
  }, [draft, filters.search, setFilters]);

  const limited = user?.role === 'MEASUREMENT' || user?.role === 'DESIGNER';
  const board = !limited && filters.view === 'board';
  const leads = useLeads(
    limited ? { ...DEFAULT_FILTERS, search: filters.search, page: filters.page } : filters,
    !board,
  );
  const options = useAssignOptions(can.assign);
  const salespeople = { data: options.data?.salespeople };
  // Admin always; a Sales leader only while the setting lets them handle unassigned leads.
  const seesUnassigned = can.assign && options.data?.seesUnassigned === true;
  const unassigned = useUnassignedCount(seesUnassigned);
  const bulk = useBulkAssignLeads();
  const onlyUnassigned = filters.assignedTo === 'unassigned';
  function runBulk() {
    const who = salespeople.data?.find((s) => s.id === bulkTo)?.name;
    bulk.mutate(
      { leadIds: [...picked], userId: bulkTo },
      {
        onSuccess: (r) => {
          toast.success(
            `${r.assigned} ${r.assigned === 1 ? 'lead' : 'leads'} assigned to ${who}${r.skipped ? ` · ${r.skipped} skipped` : ''}`,
          );
          setPicked(new Set());
        },
        onError: (e) =>
          toast.error(
            e instanceof ApiError ? e.message : 'Something went wrong. Please try again.',
          ),
      },
    );
  }
  const data = leads.data;
  if (limited) return (
    <PageBody>
      <PageHeader title={user?.role === 'DESIGNER' ? 'Design leads' : 'Assigned measurements'} />
      <Input aria-label="Search assigned leads" placeholder="Search name or phone" value={text}
        onChange={(event) => setDraft({ value: event.target.value, from: filters.search })} />
      {leads.isPending ? <p>Loading leads…</p> : leads.isError ? (
        <ErrorState error={leads.error} onRetry={() => leads.refetch()} />
      ) : data && (
        <>
          <div className="divide-y rounded-lg border">
            {!data.items.length && <p className="p-4">No assigned leads found.</p>}
            {data.items.map((item) => (
              <Link key={item.id} href={`/leads/${item.id}`} className="hover:bg-muted block p-4">
                <div className="font-medium">{item.name}</div>
                <div className="text-muted-foreground text-sm">{[item.phone, item.address, item.city].filter(Boolean).join(' · ')}</div>
              </Link>
            ))}
          </div>
          <Pager page={data.page} totalPages={data.totalPages} total={data.total} onPage={(page) => setFilters({ page })} />
        </>
      )}
    </PageBody>
  );
  const filtered =
    JSON.stringify({ ...filters, page: 1, view: 'table' }) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <PageBody>
      <PageHeader
        title="Leads"
        description={
          data && !board
            ? `${data.total} ${data.total === 1 ? 'lead' : 'leads'}${filtered ? ' match your filters' : ''}`
            : undefined
        }
        actions={
          <>
            <div
              role="group"
              aria-label="View"
              className="bg-card shadow-card inline-flex rounded-lg border p-0.5"
            >
              {(['table', 'board'] as const).map((v) => (
                <Button
                  key={v}
                  variant={filters.view === v ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={filters.view === v}
                  onClick={() => setFilters({ view: v })}
                >
                  {v === 'table' ? <Rows3 /> : <Columns3 />} {v === 'table' ? 'Table' : 'Board'}
                </Button>
              ))}
            </div>
            {can.importCsv && (
              <Button variant="outline" onClick={() => setImporting(true)}>
                <FileUp /> Import CSV
              </Button>
            )}
            {can.add && (
              <Button onClick={() => setAdding(true)}>
                <Plus /> Add lead
              </Button>
            )}
          </>
        }
      />

      {/* People who hand leads out see everyone's, so they can narrow to their own. */}
      {can.assign && (
        <div
          role="group"
          aria-label="Whose leads"
          className="bg-card shadow-card inline-flex w-fit rounded-lg border p-0.5"
        >
          {(
            [
              ['me', 'My leads'],
              [null, 'All leads'],
            ] as const
          ).map(([value, label]) => {
            const active =
              value === 'me' ? filters.assignedTo === 'me' : filters.assignedTo !== 'me';
            return (
              <Button
                key={label}
                variant={active ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={active}
                onClick={() => setFilters({ assignedTo: value })}
              >
                {label}
              </Button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search leads"
            placeholder="Search name, phone or city"
            className="pl-8"
            value={text}
            onChange={(e) => setDraft({ value: e.target.value, from: filters.search })}
          />
        </div>
        {!board && (
          <MultiSelectFilter
            label="Status"
            allLabel="All statuses"
            className="w-40"
            options={LEAD_STATUSES.map((v) => ({ value: v, label: STATUS_LABEL[v] }))}
            value={filters.status}
            onChange={(status) => setFilters({ status })}
          />
        )}
        <MultiSelectFilter
          label="Source"
          allLabel="All sources"
          className="w-40"
          options={LEAD_SOURCES.map((v) => ({ value: v, label: SOURCE_LABEL[v] }))}
          value={filters.source}
          onChange={(source) => setFilters({ source })}
        />
        <MultiSelectFilter
          label="Product of interest"
          allLabel="All products"
          className="w-48"
          options={productTypes
            .options()
            .map(({ key }) => ({ value: key, label: productTypes.label(key) }))}
          value={filters.product}
          onChange={(product) => setFilters({ product })}
        />
        <MultiSelectFilter
          label="Priority"
          allLabel="All priorities"
          className="w-40"
          options={LEAD_PRIORITIES.map((v) => ({ value: v, label: PRIORITY_LABEL[v] }))}
          value={filters.priority}
          onChange={(priority) => setFilters({ priority })}
        />
        {seesUnassigned && (
          <Button
            variant={onlyUnassigned ? 'secondary' : 'outline'}
            aria-pressed={onlyUnassigned}
            onClick={() => setFilters({ assignedTo: onlyUnassigned ? null : 'unassigned' })}
            title={unassigned.data ? `${unassigned.data} unassigned` : 'Leads nobody owns yet'}
          >
            Unassigned
            {!!unassigned.data && (
              <span
                className="relative -mt-2 flex size-2"
                role="status"
                aria-label={`${unassigned.data} unassigned leads`}
              >
                <span className="absolute inline-flex size-2 rounded-full bg-red-500" />
              </span>
            )}
          </Button>
        )}
        {can.filterByAssignee && (
          <Select
            value={filters.assignedTo ?? ALL}
            onValueChange={(v) => setFilters({ assignedTo: v === ALL ? null : v })}
          >
            <SelectTrigger aria-label="Assigned to" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Everyone</SelectItem>
              <SelectItem value="me">Assigned to me</SelectItem>
              <SelectItem value="unassigned">Unassigned</SelectItem>
              {salespeople.data?.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select
          value={filters.followUp ?? ALL}
          onValueChange={(v) => setFilters({ followUp: v === ALL ? null : (v as FollowUpFilter) })}
        >
          <SelectTrigger aria-label="Follow-up" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any follow-up</SelectItem>
            {FOLLOW_UP_FILTERS.map((f) => (
              <SelectItem key={f} value={f}>
                {FOLLOW_UP_FILTER_LABEL[f]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!board && filters.status.length === 0 && !filters.search && (
          <Button
            variant={filters.showLost ? 'secondary' : 'outline'}
            aria-pressed={filters.showLost}
            onClick={() => setFilters({ showLost: !filters.showLost })}
          >
            <Archive /> Show closed (won, lost, invalid)
          </Button>
        )}
        {filtered && (
          <Button variant="ghost" onClick={() => clearFilters()}>
            Clear
          </Button>
        )}
      </div>

      {board ? (
        <LeadsBoard filters={filters} can={can} />
      ) : (
        <div className="bg-card shadow-card overflow-hidden rounded-xl border">
          {leads.isError && !data ? (
            <ErrorState error={leads.error} onRetry={() => leads.refetch()} />
          ) : leads.isPending ? (
            <div className="space-y-3 p-4" aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : data && data.items.length === 0 ? (
            <EmptyState
              icon={Users}
              title={filtered ? 'No leads match these filters' : 'No leads yet'}
              description={
                filtered
                  ? 'Try clearing a filter or searching for something else.'
                  : 'Add your first lead to start the pipeline.'
              }
              action={
                filtered ? (
                  <Button variant="outline" onClick={() => clearFilters()}>
                    Clear filters
                  </Button>
                ) : can.add ? (
                  <Button onClick={() => setAdding(true)}>
                    <Plus /> Add lead
                  </Button>
                ) : undefined
              }
            />
          ) : data ? (
            <>
              {can.assign && picked.size > 0 && (
                <div className="bg-secondary/60 flex flex-wrap items-center gap-2 border-b px-3 py-2 text-sm">
                  <span className="font-medium">{picked.size} selected</span>
                  <Select value={bulkTo} onValueChange={setBulkTo}>
                    <SelectTrigger aria-label="Assign selected to" className="w-48">
                      <SelectValue placeholder="Assign to…" />
                    </SelectTrigger>
                    <SelectContent>
                      {salespeople.data?.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" onClick={runBulk} disabled={!bulkTo || bulk.isPending}>
                    {bulk.isPending ? 'Assigning…' : 'Assign'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
                    Clear
                  </Button>
                </div>
              )}
              <Table className={cn(leads.isPlaceholderData && 'opacity-60 transition-opacity')}>
                <TableHeader>
                  <TableRow>
                    {can.assign && (
                      <TableHead className="w-10">
                        <Checkbox
                          aria-label="Select all on this page"
                          checked={
                            data.items.length > 0 && data.items.every((l) => picked.has(l.id))
                          }
                          onCheckedChange={(c) =>
                            setPicked((p) => {
                              const n = new Set(p);
                              for (const l of data.items) {
                                if (c === true) n.add(l.id);
                                else n.delete(l.id);
                              }
                              return n;
                            })
                          }
                        />
                      </TableHead>
                    )}
                    <TableHead>Lead</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden md:table-cell">Source</TableHead>
                    <TableHead className="hidden lg:table-cell">Assigned to</TableHead>
                    <TableHead className="hidden sm:table-cell">Status changed</TableHead>
                    <TableHead className="hidden 2xl:table-cell">Created</TableHead>
                    <TableHead className="w-px whitespace-nowrap">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((lead) => (
                    <LeadRow
                      key={lead.id}
                      lead={lead}
                      can={can}
                      selected={can.assign ? picked.has(lead.id) : undefined}
                      onSelect={(on) =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (on) n.add(lead.id);
                          else n.delete(lead.id);
                          return n;
                        })
                      }
                      onAction={(kind) => setDialog({ kind, lead })}
                    />
                  ))}
                </TableBody>
              </Table>
              <Pager
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                onPage={(page) => setFilters({ page })}
              />
            </>
          ) : null}
        </div>
      )}

      <AddLeadDialog open={adding} onOpenChange={setAdding} />
      {can.importCsv && <ImportDialog open={importing} onOpenChange={setImporting} />}
      {dialog?.kind === 'status' && (
        <StatusDialog lead={dialog.lead} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'followup' && (
        <StatusDialog lead={dialog.lead} initial="FOLLOW_UP" onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'upload' && (
        <UploadDocumentsDialog
          leadId={dialog.lead.id}
          leadName={dialog.lead.name}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'assign' && (
        <AssignDialog lead={dialog.lead} onClose={() => setDialog(null)} />
      )}
    </PageBody>
  );
}

function LeadRow({
  lead,
  can,
  selected,
  onSelect,
  onAction,
}: {
  lead: LeadDto;
  can: ReturnType<typeof leadPermissions>;
  /** Undefined when the person cannot assign: no tick box. */
  selected?: boolean | undefined;
  onSelect?: (on: boolean) => void;
  onAction: (kind: 'status' | 'assign' | 'upload' | 'followup') => void;
}) {
  const productTypes = useProductTypes();
  const router = useRouter();
  const role = useAuth().user?.role;
  const href = `/leads/${lead.id}`;
  const actions = leadRowActions(can, lead.status);
  // The whole row opens the lead; the name stays a real link (keyboard, middle-click) and the
  // action links stop the click so they do not also navigate.
  return (
    <TableRow
      className="cursor-pointer"
      data-state={selected ? 'selected' : undefined}
      onClick={() => router.push(href)}
    >
      {selected !== undefined && (
        <TableCell onClick={(e) => e.stopPropagation()}>
          <Checkbox
            aria-label={`Select ${lead.name}`}
            checked={selected}
            onCheckedChange={(c) => onSelect?.(c === true)}
          />
        </TableCell>
      )}
      <TableCell>
        <Link
          href={href}
          onClick={(e) => e.stopPropagation()}
          className="focus-visible:ring-ring block rounded-sm outline-none focus-visible:ring-2"
        >
          <span className="font-semibold">{lead.name}</span>
        </Link>
        <span className="tabular text-muted-foreground block text-xs">
          {formatPhone(lead.phone)}
        </span>
        {lead.productsOfInterest.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-1">
            {lead.productsOfInterest.slice(0, 2).map((p) => (
              <span
                key={p}
                className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[0.6875rem] font-medium"
              >
                {productTypes.label(p)}
              </span>
            ))}
            {lead.productsOfInterest.length > 2 && (
              <span className="text-muted-foreground text-[0.6875rem]">
                +{lead.productsOfInterest.length - 2}
              </span>
            )}
          </span>
        )}
      </TableCell>
      <TableCell>
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge kind="lead" value={lead.status} />
          <PriorityBadge value={lead.priority} />
        </span>
        {followUpOf(lead) && (
          // The tag opens the follow-up, not the lead.
          <span className="mt-1 block" onClick={(e) => e.stopPropagation()}>
            <FollowUpCell
              lead={lead}
              tag
              onEdit={
                actions.includes('status') && statusesFor(role).includes('FOLLOW_UP')
                  ? () => onAction('followup')
                  : undefined
              }
            />
          </span>
        )}
      </TableCell>
      <TableCell className="hidden md:table-cell">
        <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
          {SOURCE_LABEL[lead.source]}
        </span>
      </TableCell>
      <TableCell className="text-muted-foreground hidden lg:table-cell">
        {lead.assignedTo?.name ?? 'Unassigned'}
      </TableCell>
      <TableCell className="text-muted-foreground hidden sm:table-cell">
        {relativeAge(lead.statusChangedAt)}
      </TableCell>
      <TableCell className="text-muted-foreground hidden 2xl:table-cell">
        {relativeAge(lead.createdAt)}
      </TableCell>
      <TableCell onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
          {actions.includes('proposal') && (
            <>
              <Link
                href={`${href}?brochure=1`}
                className="text-primary hover:bg-primary/10 rounded-md px-2 py-1 text-sm font-medium"
              >
                Send brochure
              </Link>
              <Link
                href={`/proposals/new?leadId=${lead.id}`}
                className="text-primary hover:bg-primary/10 hidden rounded-md px-2 py-1 text-sm font-medium 2xl:inline"
              >
                Create proposal
              </Link>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${lead.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem asChild>
                <Link href={href}>
                  <ExternalLink /> Open lead
                </Link>
              </DropdownMenuItem>
              {actions.includes('status') && (
                <DropdownMenuItem onSelect={() => onAction('status')}>
                  <RefreshCw /> Change status
                </DropdownMenuItem>
              )}
              {actions.includes('assign') && (
                <DropdownMenuItem onSelect={() => onAction('assign')}>
                  <UserPlus /> Assign
                </DropdownMenuItem>
              )}
              {can.edit && <LeadQuickActions lead={lead} onUpload={() => onAction('upload')} />}
              {actions.includes('proposal') && (
                <>
                  <DropdownMenuSeparator className="2xl:hidden" />
                  <DropdownMenuItem asChild className="2xl:hidden">
                    <Link href={`/proposals/new?leadId=${lead.id}`}>
                      <FileText /> Create proposal
                    </Link>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  );
}

function Pager({
  page,
  totalPages,
  total,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (p: number) => void;
}) {
  if (totalPages <= 1) return null;
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  return (
    <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5">
      <p className="text-muted-foreground tabular text-xs">
        {from}–{to} of {total}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
