'use client';

import { brochureEngagement, sentBrochure, staffPreviewHash, type ProposalDto } from '@vastu/contracts';
import { copyLink } from '@/components/proposals/send-flow';
import { useLeadBrochures } from '@/lib/api/proposals';
import { NumberWithChat } from '@/components/whatsapp/number-with-chat';
import { measurementProgress, type LeadDto, LEAD_WORK_KINDS, suggestProjectTypes, type LeadDesignDto, type LeadWorkKind } from '@vastu/contracts';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  FolderPlus,
  MapPin,
  MessageCircle,
  Palette,
  Pencil,
  Phone,
  Calculator,
  Plus,
  CalendarClock,
  MoreHorizontal,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { SendBrochureDialog } from '@/components/leads/send-brochure-dialog';
import { useWhatsappLink } from '@/components/whatsapp/open-chat-button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ErrorState } from '@/components/common/error-state';
import { NotFoundView } from '@/components/common/not-found-view';
import { PageBody } from '@/components/common/page-header';
import { TimelineThread } from '@/components/common/timeline-thread';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError } from '@/lib/api/client';
import { toast } from 'sonner';
import {
  useChangeLeadStatus,
  useUpdateCoordinates,
  useUpdateLead,
  useLead,
  useLeadCalls,
  useLeadDesigns,
  useMeasurementDeletion,
  useLeadTimeline,
  useFeature,
  useLeadVisits,
} from '@/lib/api/leads';
import { useMyPermissions } from '@/lib/api/access';
import { useProjectTypes } from '@/lib/api/project-types';
import { useLeadProjects } from '@/lib/api/projects';
import { useProposals } from '@/lib/api/proposals';
import { ProposalChipBadge } from '@/components/proposals/proposals-view';
import { useAuth } from '@/lib/auth';
import { formatDate, formatDuration, formatINR, formatTime, relativeAge } from '@/lib/format';
import {
  SOURCE_LABEL,
  formatPhone,
  canAddWork,
  canFinalWork,
  canSetEstimators,
  VISIT_PURPOSE_LABEL,
  leadPermissions,
  telUrl,
} from '@/lib/leads';
import { useProductTypes } from '@/lib/api/product-types';
import { CompleteDesignDialog } from './complete-design-dialog';
import { EditLeadDialog } from './edit-lead-dialog';
import { NewProjectDialog } from '@/components/projects/new-project-dialog';
import { EstimatorsDialog } from './estimators-card';
import { LeadDocuments } from './lead-documents';
import { LeadQuickActions } from './quick-actions';
import { UploadDocumentsDialog } from './upload-documents-dialog';
import { countryName } from './country-select';
import { PriorityBadge, PrioritySelect } from './priority';
import { TeamCard } from './team-card';
import { AssignDialog, StatusDialog } from './lead-dialogs';
import { RecordVisitDialog } from './record-visit-dialog';

/** Underline tabs: roomy, one line, the active one marked with the brand colour. */
const tabCls =
  'h-10 flex-none rounded-none px-3.5 text-sm after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-transparent data-active:text-primary data-active:after:bg-primary';

export function LeadDetail({ id }: { id: string }) {
  const { user } = useAuth();
  if (!user) return <ListSkeleton />;
  return user.role === 'MEASUREMENT' || user.role === 'DESIGNER' ? <TeamLeadDetail id={id} /> : <FullLeadDetail id={id} />;
}

function LocationLink({ lead }: { lead: LeadDto }) {
  if (!lead.coordinates) return null;
  const { latitude, longitude } = lead.coordinates;
  return (
    <a className="block text-sm text-primary underline" target="_blank" rel="noreferrer"
      href={`https://www.google.com/maps?q=${latitude},${longitude}`}>
      {latitude.toFixed(6)}, {longitude.toFixed(6)}
    </a>
  );
}

function TeamLeadDetail({ id }: { id: string }) {
  const { user } = useAuth();
  const perms = useMyPermissions();
  const query = useLead(id);
  const update = useUpdateCoordinates(id);
  const [locating, setLocating] = useState(false);
  function captureLocation() {
    if (!navigator.geolocation) return toast.error('Location is unavailable on this device.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => {
        setLocating(false);
        update.mutate({ latitude, longitude }, {
          onSuccess: () => toast.success('Lead location updated.'),
          onError: (error) => toast.error(error.message),
        });
      },
      () => {
        setLocating(false);
        toast.error('Check location permission and try again.');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  if (query.isPending) return <ListSkeleton />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const lead = query.data;
  const phones = [lead.phone, lead.altPhone, ...lead.otherPhones.map((item) => item.phone)];
  return (
    <PageBody>
      <section className="space-y-2 rounded-lg border p-5">
        <h1 className="text-xl font-semibold">{lead.name}</h1>
        {lead.contactName && <p>{lead.contactName}</p>}
        <div className="flex flex-wrap gap-4">
          {phones.map((phone, index) => phone && (
            <a key={index} className="text-primary" href={telUrl(phone)}>{formatPhone(phone)}</a>
          ))}
        </div>
        <p>{[lead.address, lead.city].filter(Boolean).join(', ')}</p>
        <LocationLink lead={lead} />
        {lead.status !== 'WON' && perms.data?.leads.level === 'EDIT' && (
          <Button variant="outline" size="sm" disabled={locating || update.isPending} onClick={captureLocation}>
            {locating || update.isPending ? 'Updating location…' : 'Use current location'}
          </Button>
        )}
        {lead.measurementAt && <p>Measurement · {formatDate(lead.measurementAt)}, {formatTime(lead.measurementAt)}</p>}
      </section>
      <Panel>
        <Designs id={id} kind={user?.role === 'DESIGNER' ? 'DESIGN' : 'MEASUREMENT'} active
          canAdd={lead.status !== 'WON' && perms.data?.leads.level === 'EDIT'}
          canFinal={!!user?.isLead && perms.data?.leads.level === 'EDIT'} />
      </Panel>
    </PageBody>
  );
}

function SalesMeasurement({ lead, open }: { lead: LeadDto; open: () => void }) {
  const timeline = useLeadTimeline(lead.id);
  const progress = timeline.data && measurementProgress(lead, timeline.data);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div className="text-sm">
        <strong>Measurement · {progress?.label ?? (timeline.isError ? 'Unavailable' : 'Loading…')}</strong>
        {progress?.at && <p>{formatDate(progress.at)}, {formatTime(progress.at)}</p>}
        {progress?.by && <p>Recorded by {progress.by}</p>}
      </div>
      <Button variant="outline" size="sm" onClick={open}>View measurements</Button>
    </div>
  );
}

function FullLeadDetail({ id }: { id: string }) {
  const productTypes = useProductTypes();
  const { user } = useAuth();
  const can = leadPermissions(user?.role, user?.isLead);
  const lead = useLead(id);
  const changeStatus = useChangeLeadStatus();
  const updateLead = useUpdateLead(id);
  const projects = useLeadProjects(id, lead.data?.status === 'WON');
  const searchParams = useSearchParams();
  const [dialog, setDialog] = useState<
    'status' | 'assign' | 'edit' | 'estimators' | 'upload' | null
  >(null);
  const [tab, setTab] = useState(() => searchParams.get('tab') ?? 'timeline');
  // false: closed; true: open; a type id: open with that kind of project preselected.
  const [creatingProject, setCreatingProject] = useState<boolean | string>(false);
  const projectTypes = useProjectTypes(lead.data?.status === 'WON');
  const [brochureOpen, setBrochureOpen] = useState(() => searchParams.get('brochure') === '1');
  const whatsapp = useWhatsappLink(lead.data?.phone, lead.data?.name);
  // Office has no call or visit log access; those tabs are for Admin and Sales.
  const seesLogs = user?.role === 'ADMIN' || user?.role === 'SALES';
  const proposals = seesLogs;
  // Brochures and proposals are different things with their own numbers: two lists, two tabs.
  const brochures = useLeadBrochures(id, proposals);
  const quotes = useProposals({ page: 1, status: null, leadId: id, kind: 'FILES' });
  const perms = useMyPermissions();
  const canLogVisit = user?.role === 'ADMIN' || perms.data?.visits.level === 'EDIT';
  const callLogging = useFeature('callLogging');
  const canMarkEstimateDone =
    user?.role === 'ADMIN' ||
    user?.role === 'SALES' ||
    user?.role === 'DESIGNER' ||
    user?.role === 'ESTIMATION';

  if (lead.isError && lead.error instanceof ApiError && lead.error.isNotFound)
    return <NotFoundView />;
  if (lead.isError) return <ErrorState error={lead.error} onRetry={() => lead.refetch()} />;
  if (lead.isPending) {
    return (
      <PageBody>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </PageBody>
    );
  }
  const l = lead.data;
  const locked = l.status === 'WON';
  // What the lead was interested in suggests the kinds of project to open; those already opened drop out.
  const opened = new Set((projects.data?.items ?? []).map((p) => p.projectTypeId ?? 'default'));
  const openable = suggestProjectTypes(l.productsOfInterest, projectTypes.data ?? []).filter(
    (s) => !opened.has(s.projectTypeId),
  );
  const canEditEstimators =
    canSetEstimators(user?.role, user?.isLead) &&
    !l.teamLeadsCannotAssign.includes(user?.role ?? '') &&
    !locked;

  return (
    <PageBody>
      <div>
        <Link
          href="/leads"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> Leads
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">{l.name}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge kind="lead" value={l.status} />
              {can.edit && !locked ? (
                <PrioritySelect
                  className="h-7 w-40 text-xs"
                  value={l.priority}
                  disabled={updateLead.isPending}
                  onChange={(priority) =>
                    updateLead.mutate(
                      { priority },
                      {
                        onError: (er) =>
                          toast.error(
                            er instanceof ApiError ? er.message : 'Could not set the priority',
                          ),
                      },
                    )
                  }
                />
              ) : (
                <PriorityBadge value={l.priority} />
              )}
            </div>
            {l.contactName && (
              <p className="text-muted-foreground text-sm">Contact: {l.contactName}</p>
            )}
            <a
              href={l.phone ? telUrl(l.phone) : undefined}
              className="tabular text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
            >
              <Phone className="size-3.5" aria-hidden /> {formatPhone(l.phone)}
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!locked &&
              (['DESIGN', 'ESTIMATE', 'MEASUREMENT'] as const).filter(
                (k) =>
                  user?.role !== 'ADMIN' && user?.role !== 'SALES' && canAddWork(user?.role, k),
              )
                .slice(0, 1)
                .map((k) => (
                  <Button key={k} onClick={() => setTab(k.toLowerCase())}>
                    <CheckCircle2 /> Add {WORK_TAB[k].toLowerCase()}
                  </Button>
                ))}
            {can.assign && (
              <Button variant="outline" onClick={() => setDialog('assign')}>
                <UserPlus /> Assign
              </Button>
            )}
            {proposals && (
              <Button
                className="bg-emerald-700 text-white hover:bg-emerald-800"
                onClick={() => setBrochureOpen(true)}
              >
                <BookOpen /> Send brochure
              </Button>
            )}
            {proposals && (
              <Button variant="outline" asChild>
                <Link href={`/proposals/new?leadId=${l.id}`}>
                  <FileText /> Create proposal
                </Link>
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {canEditEstimators && (
                  <DropdownMenuItem onSelect={() => setDialog('estimators')}>
                    <Calculator /> {l.estimators.length ? 'Change estimators' : 'Assign estimator'}
                  </DropdownMenuItem>
                )}
                {can.edit && !locked && (
                  <DropdownMenuItem onSelect={() => setDialog('edit')}>
                    <Pencil /> Edit lead
                  </DropdownMenuItem>
                )}
                {can.edit && <LeadQuickActions lead={l} onUpload={() => setDialog('upload')} />}
                {can.changeStatus && (
                  <DropdownMenuItem disabled={locked} onSelect={() => setDialog('status')}>
                    <RefreshCw /> Change status
                  </DropdownMenuItem>
                )}
                {user?.role === 'ADMIN' && (
                  <DropdownMenuItem onSelect={() => setCreatingProject(true)}>
                    <FolderPlus /> Create project
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {l.phone && (
                  <DropdownMenuItem asChild>
                    <a href={telUrl(l.phone)}>
                      <Phone /> Call
                    </a>
                  </DropdownMenuItem>
                )}
                {whatsapp && (
                  <DropdownMenuItem asChild>
                    {whatsapp.external ? (
                      <a href={whatsapp.href} target="_blank" rel="noopener noreferrer">
                        <MessageCircle /> WhatsApp
                      </a>
                    ) : (
                      <Link href={whatsapp.href}>
                        <MessageCircle /> WhatsApp
                      </Link>
                    )}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {user?.role === 'SALES' && <SalesMeasurement lead={l} open={() => setTab('measurement')} />}
      <TeamCard lead={l} locked={locked} />

      {l.status === 'DESIGN_ESTIMATE_SCHEDULED' && canMarkEstimateDone && (
        <div className="bg-violet-soft/60 border-violet/30 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5">
          <p className="text-sm font-medium">Estimate pending</p>
          <Button
            size="sm"
            disabled={changeStatus.isPending}
            onClick={() =>
              changeStatus.mutate(
                { id: l.id, status: 'DESIGN_ESTIMATE_DONE' },
                {
                  onSuccess: () => toast.success('Estimate marked done'),
                  onError: (er) =>
                    toast.error(er instanceof ApiError ? er.message : 'Could not update status'),
                },
              )
            }
          >
            <CheckCircle2 /> {changeStatus.isPending ? 'Updating…' : 'Mark estimate done'}
          </Button>
        </div>
      )}

      {l.status === 'DESIGN_ESTIMATE_DONE' && proposals && (
        <div className="bg-success-soft/70 border-success/30 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5">
          <p className="text-success text-sm font-medium">Ready to send proposal</p>
          <Button size="sm" asChild>
            <Link href={`/proposals/new?leadId=${l.id}`}>
              <MessageCircle /> Send WhatsApp proposal
            </Link>
          </Button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Tabs value={tab} onValueChange={setTab} className="min-w-0">
          <TabsList
            variant="line"
            className="h-auto w-full justify-start gap-1 overflow-x-auto overflow-y-hidden border-b pb-0"
          >
            <TabsTrigger value="timeline" className={tabCls}>
              Timeline
            </TabsTrigger>
            {proposals && (
              <TabsTrigger value="brochures" className={tabCls}>
                Brochures{brochures.data ? ` (${brochures.data.total})` : ''}
              </TabsTrigger>
            )}
            {proposals && (
              <TabsTrigger value="proposals" className={tabCls}>
                Proposals{quotes.data ? ` (${quotes.data.total})` : ''}
              </TabsTrigger>
            )}
            {seesLogs && (
              <TabsTrigger value="calls" className={tabCls}>
                Calls
              </TabsTrigger>
            )}
            {can.viewVisits && (
              <TabsTrigger value="visits" className={tabCls}>
                Visits
              </TabsTrigger>
            )}
            <TabsTrigger value="documents" className={tabCls}>
              Documents
            </TabsTrigger>
            {LEAD_WORK_KINDS.map((k) => (
              <TabsTrigger key={k} value={k.toLowerCase()} className={tabCls}>
                {WORK_TAB[k]}
              </TabsTrigger>
            ))}
            <TabsTrigger value="details" className={tabCls}>
              Details
            </TabsTrigger>
          </TabsList>
          <TabsContent value="timeline">
            <Panel>
              <Timeline id={id} brochures={proposals ? brochures.data?.items : undefined} />
            </Panel>
          </TabsContent>
          {proposals && (
            <TabsContent value="brochures">
              <Panel>
                <LeadProposals
                  kind="BROCHURE"
                  query={brochures}
                  onSendBrochure={() => setBrochureOpen(true)}
                />
              </Panel>
            </TabsContent>
          )}
          {proposals && (
            <TabsContent value="proposals">
              <Panel>
                <LeadProposals kind="FILES" query={quotes} leadId={id} />
              </Panel>
            </TabsContent>
          )}
          {seesLogs && (
            <TabsContent value="calls">
              <Panel>
                <Calls id={id} active={tab === 'calls'} comingSoon={callLogging !== 'on'} />
              </Panel>
            </TabsContent>
          )}
          {can.viewVisits && (
            <TabsContent value="visits">
              <Panel>
                <Visits id={id} active={tab === 'visits'} canLog={canLogVisit && !locked} />
              </Panel>
            </TabsContent>
          )}
          {LEAD_WORK_KINDS.map((k) => (
            <TabsContent key={k} value={k.toLowerCase()}>
              <Panel>
                <Designs
                  id={id}
                  kind={k}
                  canSend={proposals && !locked && perms.data?.proposals.level === 'EDIT'}
                  active={tab === k.toLowerCase()}
                  canAdd={canAddWork(user?.role, k) && !locked}
                  canFinal={perms.data?.leads.level === 'EDIT' && canFinalWork(
                    user?.role,
                    user?.isLead,
                    k,
                    l.assignedTo?.id === user?.id,
                  )}
                />
              </Panel>
            </TabsContent>
          ))}
          <TabsContent value="documents">
            <LeadDocuments leadId={id} canEdit={can.edit} />
          </TabsContent>
          <TabsContent value="details">
            <Panel>
              <dl className="grid gap-x-6 gap-y-5 p-5 sm:grid-cols-2">
                <Field label="Phone">
                  <NumberWithChat phone={l.phone} name={l.name} />
                </Field>
                <Field label="Alternate phone">
                  {l.altPhone ? <NumberWithChat phone={l.altPhone} name={l.name} /> : null}
                </Field>
                {(l.otherPhones ?? []).map((p) => (
                  <Field key={p.phone} label={p.label}>
                    <NumberWithChat phone={p.phone} name={l.name} />
                  </Field>
                ))}
                <Field label="Email">{l.email}</Field>
                <Field label="City">{l.city}</Field>
                <Field label="Country">{countryName(l.country)}</Field>
                <Field label="Address" wide>
                  {l.address}
                  <LocationLink lead={l} />
                </Field>
                <Field label="Point of contact">{l.contactName}</Field>
                <Field label="Product of interest" wide>
                  {l.productsOfInterest.length > 0 ? (
                    <span className="flex flex-wrap gap-1.5 pt-0.5">
                      {l.productsOfInterest.map((p) => (
                        <span
                          key={p}
                          className="bg-secondary text-secondary-foreground rounded-full px-2.5 py-0.5 text-xs font-medium"
                        >
                          {productTypes.label(p)}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </Field>
                <Field label="Notes" wide>
                  {l.notes}
                </Field>
              </dl>
            </Panel>
          </TabsContent>
        </Tabs>

        <aside className="bg-card shadow-card h-fit rounded-xl border p-4">
          <h2 className="mb-4 text-base font-semibold">Lead details</h2>
          <dl className="space-y-4 text-sm">
            <Field label="Status">
              <StatusBadge kind="lead" value={l.status} />
            </Field>
            <Field label="Source">{SOURCE_LABEL[l.source]}</Field>
            <Field label="Assigned to">
              {l.assignedTo ? (
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden
                    className="bg-primary-soft text-primary grid size-6 place-items-center rounded-full text-[0.6875rem] font-semibold"
                  >
                    {l.assignedTo.name
                      .split(/\s+/)
                      .map((w) => w[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                  </span>
                  {l.assignedTo.name}
                </span>
              ) : (
                'Unassigned'
              )}
            </Field>
            <Field label="Product interest">
              {l.productsOfInterest.length > 0 ? (
                <span className="flex flex-wrap gap-1.5 pt-0.5">
                  {l.productsOfInterest.map((p) => (
                    <span
                      key={p}
                      className="bg-secondary text-secondary-foreground rounded-full px-2.5 py-0.5 text-xs font-medium"
                    >
                      {productTypes.label(p)}
                    </span>
                  ))}
                </span>
              ) : null}
            </Field>
            <Field label="Created">
              {formatDate(l.createdAt)}, {formatTime(l.createdAt)}
            </Field>
            <Field label="Last update">{relativeAge(l.statusChangedAt)}</Field>
            {l.measurementAt && (
              <Field label="Measurement">
                {formatDate(l.measurementAt)}, {formatTime(l.measurementAt)}
              </Field>
            )}
            {l.estimateAt && <Field label="Estimate on">{formatDate(l.estimateAt)}</Field>}
            <Field label="Next follow-up">
              {l.nextFollowUpAt ? (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="text-muted-foreground size-4" aria-hidden />
                  {formatDate(l.nextFollowUpAt)}
                  {l.nextAction ? (
                    <span className="text-muted-foreground">· {l.nextAction}</span>
                  ) : null}
                </span>
              ) : null}
            </Field>
          </dl>
          {l.lostReason && (
            <div className="bg-danger-soft text-danger mt-4 rounded-lg p-3 text-xs">
              <p className="font-semibold">Lost because</p>
              <p className="mt-0.5">{l.lostReason}</p>
            </div>
          )}
          {locked && projects.data && projects.data.items.length > 0 && (
            <div className="mt-3 space-y-1">
              <p className="text-muted-foreground text-xs font-medium">Project</p>
              {projects.data.items.map((pr) => (
                <Link
                  key={pr.id}
                  href={`/projects/${pr.id}`}
                  className="text-primary block truncate text-sm font-semibold underline"
                >
                  {pr.name}
                </Link>
              ))}
            </div>
          )}
          {locked && openable.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <p className="text-muted-foreground text-xs font-medium">Open a project for</p>
              <div className="flex flex-wrap gap-1.5">
                {openable.map((s) => (
                  <Button
                    key={s.projectTypeId}
                    size="sm"
                    variant="outline"
                    onClick={() => setCreatingProject(s.projectTypeId)}
                  >
                    {s.name}
                  </Button>
                ))}
              </div>
              <p className="text-muted-foreground text-xs">
                From what {l.name} was interested in. Use “New project” for anything else.
              </p>
            </div>
          )}
          {l.customerId && (
            <p className="text-success bg-success-soft mt-3 rounded-md p-2 text-xs">
              Customer account created. Won leads are locked.
            </p>
          )}
        </aside>
      </div>

      {dialog === 'status' && <StatusDialog lead={l} onClose={() => setDialog(null)} />}
      {creatingProject !== false && (
        <NewProjectDialog
          open
          onOpenChange={(o) => !o && setCreatingProject(false)}
          initial={{ kind: 'lead', lead: l }}
          {...(creatingProject !== true ? { initialTypeId: creatingProject } : {})}
        />
      )}
      {brochureOpen && <SendBrochureDialog lead={l} open onOpenChange={setBrochureOpen} />}
      {dialog === 'estimators' && <EstimatorsDialog lead={l} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <EditLeadDialog lead={l} onClose={() => setDialog(null)} />}
      {dialog === 'upload' && (
        <UploadDocumentsDialog leadId={l.id} leadName={l.name} onClose={() => setDialog(null)} />
      )}
      {dialog === 'assign' && <AssignDialog lead={l} onClose={() => setDialog(null)} />}
    </PageBody>
  );
}

const Panel = ({ children }: { children: ReactNode }) => (
  <div className="bg-card shadow-card mt-3 overflow-hidden rounded-xl border">{children}</div>
);

/** A label over its value; an empty value reads as a soft "Not added" instead of a bare dash. */
export const Field = ({
  label,
  children,
  wide,
}: {
  label: string;
  children?: ReactNode;
  wide?: boolean;
}) => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <dt className="text-muted-foreground text-[0.6875rem] font-semibold tracking-wider uppercase">
      {label}
    </dt>
    <dd className="mt-0.5 min-w-0 break-words">
      {children ? children : <span className="text-muted-foreground/70">Not added</span>}
    </dd>
  </div>
);

function BrochureActivity({ p }: { p: ProposalDto }) {
  const url = p.publicUrl;
  return (
    <div className="mt-2 space-y-1 text-sm">
      <p className={p.seenCount ? 'text-success' : 'text-warning'}>
        {brochureEngagement(p, relativeAge)}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-primary font-medium">
        {url && (
          <a href={url + staffPreviewHash} target="_blank" rel="noopener noreferrer">
            Customer preview
          </a>
        )}
        <Link href={`/brochures/${p.id}`}>View details</Link>
        {url && (
          <button type="button" onClick={() => void copyLink(url)}>
            Copy link
          </button>
        )}
      </div>
    </div>
  );
}

export function Timeline({ id, brochures = [] }: { id: string; brochures?: ProposalDto[] }) {
  const q = useLeadTimeline(id);
  if (q.isPending) return <ListSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.data.length === 0) return <EmptyState icon={Clock} title="Nothing here yet" />;
  return <TimelineThread items={q.data} afterActivity={(a) => {
    const p = sentBrochure(a, brochures);
    return p && <BrochureActivity p={p} />;
  }} />;
}

function Calls({ id, active, comingSoon }: { id: string; active: boolean; comingSoon: boolean }) {
  const q = useLeadCalls(id, active);
  if (q.isPending) return <ListSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const soon = comingSoon && (
    <p className="text-muted-foreground border-b px-4 py-2.5 text-xs">
      <span className="bg-secondary mr-1.5 rounded-full px-2 py-0.5 font-medium">Coming soon</span>
      Calls will be added from the phone app by themselves. Use a note or a status change for now.
    </p>
  );
  if (q.data.length === 0)
    return (
      <>
        {soon}
        <EmptyState icon={Phone} title="No calls logged" />
      </>
    );
  return (
    <>
      {soon}
      <ul className="divide-y">
        {q.data.map((c) => (
          <li key={c.id} className="flex gap-3 px-4 py-3">
            <Phone
              className={
                c.answered
                  ? 'text-success mt-0.5 size-4 shrink-0'
                  : 'text-muted-foreground mt-0.5 size-4 shrink-0'
              }
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {c.answered ? `Answered, ${formatDuration(c.durationSec)}` : 'Not answered'}
              </p>
              <p className="text-muted-foreground text-xs">
                {c.user.name}
                {c.outcome ? ` · ${c.outcome.replace('_', ' ').toLowerCase()}` : ''}
                {c.note ? ` · ${c.note}` : ''}
              </p>
            </div>
            <time dateTime={c.startedAt} className="text-muted-foreground shrink-0 text-xs">
              {formatDate(c.startedAt)}, {formatTime(c.startedAt)}
            </time>
          </li>
        ))}
      </ul>
    </>
  );
}

function Visits({ id, active, canLog }: { id: string; active: boolean; canLog: boolean }) {
  const q = useLeadVisits(id, active);
  const [adding, setAdding] = useState(false);

  if (q.isPending) return <ListSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <>
      {q.data.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title="No visits logged"
          description={
            canLog
              ? 'Log a measurement or site visit with photos and videos.'
              : 'Measurement photos and videos will appear here once logged.'
          }
          action={
            canLog ? (
              <Button onClick={() => setAdding(true)}>
                <Plus /> Log visit
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div>
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <span className="text-muted-foreground text-xs font-medium">
              {q.data.length} {q.data.length === 1 ? 'visit' : 'visits'}
            </span>
            {canLog && (
              <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                <Plus /> Log visit
              </Button>
            )}
          </div>
          <ul className="divide-y">
            {q.data.map((v) => (
              <li key={v.id} className="flex gap-3 px-4 py-3">
                <MapPin className="text-violet mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {v.user.name}
                        {v.purpose && (
                          <span className="bg-secondary text-secondary-foreground ml-2 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium">
                            {VISIT_PURPOSE_LABEL[v.purpose]}
                          </span>
                        )}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {v.note ?? 'No note'}
                        {' · '}
                        {v.latitude != null && v.longitude != null ? (
                          <a
                            className="underline"
                            target="_blank"
                            rel="noopener noreferrer"
                            href={`https://www.google.com/maps?q=${v.latitude},${v.longitude}`}
                          >
                            Map{v.accuracyM != null ? ` (±${Math.round(v.accuracyM)} m)` : ''}
                          </a>
                        ) : (
                          'No location'
                        )}
                      </p>
                    </div>
                    <time dateTime={v.at} className="text-muted-foreground shrink-0 text-xs">
                      {formatDate(v.at)}, {formatTime(v.at)}
                    </time>
                  </div>
                  {(v.media.length > 0 || v.photoUrl) && (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {v.media.map((m) =>
                        m.kind === 'VIDEO' ? (
                          <video
                            key={m.publicId}
                            src={m.url}
                            poster={m.thumbUrl}
                            controls
                            preload="metadata"
                            className="bg-secondary aspect-video w-full rounded-lg border object-cover"
                          />
                        ) : (
                          <a
                            key={m.publicId}
                            href={m.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="bg-secondary block aspect-video overflow-hidden rounded-lg border"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={m.thumbUrl}
                              alt="Visit photo"
                              className="size-full object-cover transition-transform hover:scale-105"
                            />
                          </a>
                        ),
                      )}
                      {v.photoUrl && (
                        <a
                          href={v.photoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="bg-secondary block aspect-video overflow-hidden rounded-lg border"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={v.photoUrl}
                            alt="Visit photo"
                            className="size-full object-cover transition-transform hover:scale-105"
                          />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <RecordVisitDialog leadId={id} open={adding} onOpenChange={setAdding} />
    </>
  );
}

const WORK_TAB: Record<LeadWorkKind, string> = {
  MEASUREMENT: 'Measurement',
  DESIGN: 'Design',
  ESTIMATE: 'Estimate',
};

/** Measurement, design or estimate entries, newest first; anyone of that team adds one. */
function Designs({
  id,
  kind,
  active,
  canSend,
  canAdd: canComplete,
  canFinal,
}: {
  id: string;
  kind: LeadWorkKind;
  active: boolean;
  canSend?: boolean;
  canAdd: boolean;
  canFinal: boolean;
}) {
  const { user } = useAuth();
  const admin = user?.role === 'ADMIN';
  const noun = WORK_TAB[kind].toLowerCase();
  const plural = `${noun}s`;
  const [trash, setTrash] = useState(false);
  const deleted = admin && trash;
  const q = useLeadDesigns(id, active, kind, deleted);
  const change = useMeasurementDeletion(id, kind);
  const toggle = admin && (
    <div className="flex justify-end border-b px-4 py-2">
      <Button size="sm" variant="outline" onClick={() => setTrash(!trash)}>
        {deleted ? `Back to ${plural}` : `Deleted ${plural}`}
      </Button>
    </div>
  );
  function changeEntry(d: LeadDesignDto) {
    const action = deleted ? 'Restore' : 'Delete';
    const label = d.final ? `final ${noun}` : `draft ${noun}`;
    const detail = deleted ? 'The original files will be visible again.' : 'An admin can restore it with its files. Lead history stays unchanged.';
    if (!window.confirm(`${action} ${d.user.name}’s ${label} from ${formatDate(d.at)}? ${detail}`)) return;
    change.mutate({ id: d.id, deleted: !deleted }, {
      onSuccess: () => toast.success(deleted ? `${WORK_TAB[kind]} restored` : `${WORK_TAB[kind]} deleted`),
      onError: (e) => toast.error(e instanceof ApiError ? e.message : `Could not update ${noun}.`),
    });
  }
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<LeadDesignDto | null>(null);

  if (q.isPending) return <>{toggle}<ListSkeleton /></>;
  if (q.isError) return <>{toggle}<ErrorState error={q.error} onRetry={() => q.refetch()} /></>;

  return (
    <>
      {toggle}
      {deleted && q.data.length === 0 ? (
        <p className="text-muted-foreground p-4 text-sm">No deleted {plural}.</p>
      ) : q.data.length === 0 ? (
        <EmptyState
          icon={Palette}
          title={`No ${noun} added yet`}
          description={
            canComplete
              ? 'Add drafts as you go; tick “final” on the finished one.'
              : `The ${noun} will appear here once the team adds it.`
          }
          action={
            canComplete ? (
              <Button onClick={() => setOpen(true)}>
                <Plus /> Add {noun}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div>
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <span className="text-muted-foreground text-xs font-medium">
              {q.data.length} {q.data.length === 1 ? 'submission' : 'submissions'}{deleted && ` in deleted ${plural}`}
            </span>
            {canComplete && !deleted && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus /> Add {noun}
              </Button>
            )}
          </div>
          <ul className="divide-y">
            {q.data.map((d) => (
              <li key={d.id} className="flex gap-3 px-4 py-3">
                <Palette className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {d.user.name}
                        <span
                          className={
                            d.final
                              ? 'bg-success-soft text-success ml-2 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium'
                              : 'bg-secondary text-secondary-foreground ml-2 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium'
                          }
                        >
                          {d.final ? 'Final' : 'Draft'}
                        </span>
                      </p>
                      {deleted && d.deletedAt && (
                        <p className="text-muted-foreground text-xs">
                          Deleted by {d.deletedBy} · {formatDate(d.deletedAt)}, {formatTime(d.deletedAt)}
                        </p>
                      )}
                      {canComplete && !deleted && (!d.final || canFinal) && (
                        <Button size="sm" variant="outline" onClick={() => { setEditing(d); setOpen(true); }}>
                          Edit {noun}
                        </Button>
                      )}
                      {canComplete && (admin || (!d.final && d.user.id === user?.id)) && (
                        <Button size="sm" variant="ghost" className={deleted ? '' : 'text-destructive'}
                          disabled={change.isPending} onClick={() => changeEntry(d)}>
                          {deleted ? `Restore ${noun}` : `Delete ${noun}`}
                        </Button>
                      )}
                      {d.note && <p className="text-muted-foreground text-xs">{d.note}</p>}
                    </div>
                    <time dateTime={d.at} className="text-muted-foreground shrink-0 text-xs">
                      {formatDate(d.at)}, {formatTime(d.at)}
                    </time>
                  </div>
                  {canSend && kind === 'ESTIMATE' && d.final && !deleted && d.media.length > 0 && (
                    <Button size="sm" asChild>
                      <Link href={`/proposals/new?leadId=${id}&estimateId=${d.id}`}>
                        <MessageCircle /> Send estimate to client
                      </Link>
                    </Button>
                  )}
                  {d.media.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {d.media.map((m) =>
                        m.kind === 'VIDEO' ? (
                          <video
                            key={m.publicId}
                            src={m.url}
                            poster={m.thumbUrl ?? undefined}
                            controls
                            preload="metadata"
                            className="bg-secondary aspect-video w-full rounded-lg border object-cover"
                          />
                        ) : m.kind === 'IMAGE' ? (
                          <a
                            key={m.publicId}
                            href={m.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="bg-secondary block aspect-video overflow-hidden rounded-lg border"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={m.thumbUrl ?? m.url}
                              alt={m.fileName ?? 'Design render'}
                              className="size-full object-cover transition-transform hover:scale-105"
                            />
                          </a>
                        ) : (
                          <a
                            key={m.publicId}
                            href={m.downloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="bg-secondary hover:bg-secondary/80 flex aspect-video flex-col items-center justify-center gap-1.5 rounded-lg border p-3 text-center transition-colors"
                          >
                            <FileText className="text-primary size-6" aria-hidden />
                            <span className="line-clamp-2 text-xs font-medium break-all">
                              {m.fileName ?? 'Design file'}
                            </span>
                            <span className="text-muted-foreground inline-flex items-center gap-1 text-[0.6875rem]">
                              <Download className="size-3" aria-hidden /> Download
                            </span>
                          </a>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <CompleteDesignDialog
        key={editing?.id ?? 'new'}
        editing={editing}
        leadId={id}
        kind={kind}
        canFinal={!editing && canFinal}
        open={open}
        onOpenChange={(value) => { setOpen(value); if (!value) setEditing(null); }}
      />
    </>
  );
}

const ListSkeleton = () => (
  <div className="space-y-3 p-4" aria-hidden>
    {Array.from({ length: 4 }, (_, i) => (
      <Skeleton key={i} className="h-9 w-full" />
    ))}
  </div>
);

function LeadProposals({
  kind,
  query: q,
  leadId,
  onSendBrochure,
}: {
  kind: 'BROCHURE' | 'FILES';
  query: ReturnType<typeof useProposals>;
  leadId?: string;
  onSendBrochure?: () => void;
}) {
  const brochure = kind === 'BROCHURE';
  if (q.isPending) return <ListSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.data.items.length === 0) {
    return (
      <EmptyState
        icon={brochure ? BookOpen : FileText}
        title={brochure ? 'No brochures sent yet' : 'No proposals yet'}
        action={
          brochure ? (
            <Button onClick={onSendBrochure}>
              <BookOpen /> Send brochure
            </Button>
          ) : (
            <Button asChild>
              <Link href={`/proposals/new?leadId=${leadId}`}>
                <Plus /> New proposal
              </Link>
            </Button>
          )
        }
      />
    );
  }
  return (
    <ul className="divide-y">
      {q.data.items.map((p) => (
        <li key={p.id}>
          <Link
            href={`/${brochure ? 'brochures' : 'proposals'}/${p.id}`}
            className="hover:bg-primary-soft/50 flex items-center gap-3 px-4 py-3"
          >
            <span className="tabular font-semibold">{p.number}</span>
            <ProposalChipBadge p={p} />
            <span className="tabular ml-auto font-medium">
              {!brochure && p.quotedAmount !== null ? formatINR(p.quotedAmount) : ''}
            </span>
            {(!brochure || !p.sentAt) && <span className="text-muted-foreground hidden shrink-0 text-xs sm:inline">
              {p.firstSeenAt
                ? `Seen ${relativeAge(p.firstSeenAt)}`
                : p.sentAt
                  ? 'Not seen yet'
                  : 'Draft'}
            </span>}
          </Link>
          {brochure && p.status === 'SENT' && <div className="px-4 pb-3"><BrochureActivity p={p} /></div>}
        </li>
      ))}
    </ul>
  );
}
