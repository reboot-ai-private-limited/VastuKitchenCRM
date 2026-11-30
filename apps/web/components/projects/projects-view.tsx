'use client';

import type { OpsCardDto, ProjectDto } from '@vastu/contracts';
import { Eye, EyeOff, FolderKanban, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useOpsList } from '@/lib/api/operations';
import { useProjectGrid } from '@/lib/api/projects';
import { useAuth } from '@/lib/auth';
import { formatINRShort, relativeAge } from '@/lib/format';
import { OPS_STAGE_LABEL, shortDate } from '@/lib/operations';
import { projectPermissions } from '@/lib/projects';
import { cn } from '@/lib/utils';
import { HealthChip } from '@/components/operations/health-chip';
import { DesignStageChip } from './design-stage-chip';
import { NewProjectDialog } from './new-project-dialog';

/** Admin and sales choose between many projects; everyone else usually has just one. */
const CHOOSES_PROJECTS = ['ADMIN', 'SALES'];

const byNewest = (a: ProjectDto, b: ProjectDto) => b.createdAt.localeCompare(a.createdAt);

export function ProjectsView() {
  const router = useRouter();
  const { user } = useAuth();
  const can = projectPermissions(user?.role, user?.id);
  const [creating, setCreating] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [focus, setFocus] = useState<'all' | 'mine' | 'late'>('all');

  useEffect(() => {
    const t = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const q = useProjectGrid(search);
  // Production state for every job I can see: stage, who has it, on time or not.
  const ops = useOpsList({ view: 'all' });
  const opsById = useMemo(() => new Map((ops.data ?? []).map((c) => [c.projectId, c])), [ops.data]);
  const items = q.data?.items;
  const { ongoing, closed } = useMemo(() => {
    const keep = (p: ProjectDto) => {
      const c = opsById.get(p.id);
      if (focus === 'mine') return !!c?.mine;
      if (focus === 'late') return c?.health === 'LATE';
      return true;
    };
    return {
      ongoing: (items ?? []).filter((p) => p.stage !== 'CLOSED' && keep(p)).sort(byNewest),
      closed: (items ?? []).filter((p) => p.stage === 'CLOSED' && keep(p)).sort(byNewest),
    };
  }, [items, opsById, focus]);
  const counts = {
    mine: (ops.data ?? []).filter((c) => c.mine).length,
    late: (ops.data ?? []).filter((c) => c.health === 'LATE').length,
  };

  // One project and nothing to choose: open it directly, like a chat app.
  const only = !search && items?.length === 1 ? items[0] : null;
  const skipList = !!only && !!user && !CHOOSES_PROJECTS.includes(user.role);
  useEffect(() => {
    if (skipList && only) router.replace(`/projects/${only.id}`);
  }, [skipList, only, router]);

  const nothing = !!items && ongoing.length === 0 && (!showClosed || closed.length === 0);

  return (
    <PageBody>
      <PageHeader
        title="Projects"
        description={
          items
            ? `${ongoing.length} ongoing${closed.length ? ` · ${closed.length} closed` : ''}`
            : undefined
        }
        actions={
          can.createProject && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> New project
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search projects"
            placeholder="Search projects"
            className="pl-8"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        {(ops.data?.length ?? 0) > 0 && (
          <div
            role="group"
            aria-label="Show"
            className="bg-secondary inline-flex rounded-lg p-0.5 text-sm"
          >
            {(
              [
                ['all', 'All'],
                ['mine', `Needs me${counts.mine ? ` (${counts.mine})` : ''}`],
                ['late', `Late${counts.late ? ` (${counts.late})` : ''}`],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={focus === v}
                onClick={() => setFocus(v)}
                className={cn(
                  'rounded-md px-3 py-1 font-medium transition-colors',
                  focus === v
                    ? 'bg-card shadow-card'
                    : 'text-muted-foreground hover:text-foreground',
                  v === 'late' && counts.late > 0 && focus !== v && 'text-danger',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {closed.length > 0 && (
          <Button
            variant="ghost"
            aria-pressed={showClosed}
            onClick={() => setShowClosed((s) => !s)}
          >
            {showClosed ? <EyeOff /> : <Eye />} {showClosed ? 'Hide' : 'Show'} closed (
            {closed.length})
          </Button>
        )}
      </div>

      {q.isError && !items ? (
        <div className="bg-card shadow-card rounded-xl border">
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </div>
      ) : q.isPending || skipList ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      ) : nothing ? (
        <div className="bg-card shadow-card rounded-xl border">
          <EmptyState
            icon={FolderKanban}
            title={search ? 'No projects match your search' : 'No ongoing projects'}
            description={
              search
                ? 'Try a different name.'
                : closed.length
                  ? 'Use “Show closed” to see finished ones.'
                  : 'A project appears when a lead is won.'
            }
          />
        </div>
      ) : (
        <div className={cn('space-y-6', q.isPlaceholderData && 'opacity-60 transition-opacity')}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {ongoing.map((p) => (
              <ProjectCard key={p.id} p={p} ops={opsById.get(p.id)} />
            ))}
          </div>
          {showClosed && closed.length > 0 && (
            <section aria-label="Closed projects" className="space-y-3">
              <h2 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                Closed
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {closed.map((p) => (
                  <ProjectCard key={p.id} p={p} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      {can.createProject && <NewProjectDialog open={creating} onOpenChange={setCreating} />}
    </PageBody>
  );
}

function ProjectCard({ p, ops }: { p: ProjectDto; ops?: OpsCardDto | undefined }) {
  const closed = p.stage === 'CLOSED';
  return (
    <Link
      href={`/projects/${p.id}`}
      aria-label={closed ? `${p.name} (closed)` : p.name}
      className={cn(
        'focus-visible:ring-ring block rounded-xl border p-4 transition-all outline-none focus-visible:ring-2',
        closed
          ? 'bg-muted/40 text-muted-foreground hover:bg-muted/60 grayscale'
          : 'bg-card shadow-card hover:shadow-card-hover hover:-translate-y-px',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className={cn('truncate font-semibold', !closed && 'text-foreground')}>{p.name}</h2>
          <p className="truncate text-xs">{p.customer.name}</p>
        </div>
        <StatusBadge kind="project" value={p.stage} />
      </div>
      {ops?.currentStage && !closed && (
        <div
          className={cn(
            'mt-3 rounded-lg px-2.5 py-1.5 text-xs',
            ops.mine ? 'bg-primary-soft' : 'bg-muted/60',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-foreground font-semibold">
              {ops.mine ? 'Your turn · ' : ''}
              {OPS_STAGE_LABEL[ops.currentStage]}
              {ops.itemsTotal > 0 && (
                <span className="text-muted-foreground font-normal">
                  {' '}
                  · {ops.itemsDone}/{ops.itemsTotal}
                </span>
              )}
            </span>
            <HealthChip health={ops.health} slips={ops.slips} />
          </div>
          <p className="text-muted-foreground mt-0.5 truncate">
            {ops.owner?.name ?? 'Nobody assigned'}
            {ops.forecastOn ? ` · planned ${shortDate(ops.forecastOn)}` : ''}
          </p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!ops && <DesignStageChip value={p.designStage} />}
        {p.value != null && !closed && (
          <span className="tabular text-foreground text-sm font-semibold">
            {formatINRShort(p.value)}
          </span>
        )}
      </div>
      <p className="mt-3 truncate text-xs">
        {p.designer ? p.designer.name : 'No designer yet'} · opened {relativeAge(p.createdAt)}
      </p>
    </Link>
  );
}
