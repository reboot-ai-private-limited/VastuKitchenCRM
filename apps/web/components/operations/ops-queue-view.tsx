'use client';

import { OPS_STAGES, type OpsCardDto, type OpsStageKey } from '@vastu/contracts';
import { Factory } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useOpsList } from '@/lib/api/operations';
import { useAuth } from '@/lib/auth';
import { OPS_STAGE_LABEL } from '@/lib/operations';
import { cn } from '@/lib/utils';
import { OpsCard } from './ops-card';

/**
 * Production: "My queue" (jobs whose current stage I work, late first) for everyone, and the board
 * (every job, one column per stage) for the Admin and team leads.
 */
export function OpsQueueView() {
  const { user } = useAuth();
  const canBoard = user?.role === 'ADMIN' || user?.isLead === true;
  const [view, setView] = useState<'mine' | 'all'>(canBoard ? 'all' : 'mine');
  const [lateOnly, setLateOnly] = useState(false);
  const q = useOpsList({ view, lateOnly });
  const late = q.data?.filter((c) => c.health === 'LATE').length ?? 0;

  return (
    <PageBody>
      <PageHeader
        title={view === 'all' ? 'Production board' : 'My production queue'}
        description={
          q.data
            ? `${q.data.length} job${q.data.length === 1 ? '' : 's'}${late ? ` · ${late} late` : ''}`
            : undefined
        }
        actions={
          <>
            {canBoard && (
              <div
                role="group"
                aria-label="Which jobs"
                className="bg-secondary inline-flex rounded-lg p-0.5 text-sm"
              >
                {(['all', 'mine'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                    className={cn(
                      'rounded-md px-3 py-1 font-medium transition-colors',
                      view === v
                        ? 'bg-card shadow-card'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {v === 'all' ? 'Board' : 'My queue'}
                  </button>
                ))}
              </div>
            )}
            <Button
              variant={lateOnly ? 'secondary' : 'outline'}
              aria-pressed={lateOnly}
              onClick={() => setLateOnly((s) => !s)}
            >
              Late only
            </Button>
          </>
        }
      />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : q.data.length === 0 ? (
        <EmptyState
          icon={Factory}
          title={
            lateOnly
              ? 'Nothing is late'
              : view === 'mine'
                ? 'Your queue is clear'
                : 'No jobs in production'
          }
          description={
            view === 'mine'
              ? 'Jobs show up here when a stage you work is ready to start.'
              : 'A project joins the board when its design is approved and sent to production.'
          }
        />
      ) : view === 'all' ? (
        <Board cards={q.data} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.map((c) => (
            <OpsCard key={c.projectId} card={c} />
          ))}
        </div>
      )}
    </PageBody>
  );
}

/** One column per stage that has jobs (an empty column is noise). Scrolls sideways on phones. */
function Board({ cards }: { cards: OpsCardDto[] }) {
  const columns = OPS_STAGES.map((stage) => ({
    stage,
    cards: cards.filter((c) => c.currentStage === stage),
  })).filter((c) => c.cards.length > 0);
  const handedOver = cards.filter((c) => c.currentStage === null);
  return (
    <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0">
      {columns.map((col) => (
        <Column
          key={col.stage}
          title={OPS_STAGE_LABEL[col.stage as OpsStageKey]}
          cards={col.cards}
        />
      ))}
      {handedOver.length > 0 && <Column title="Handed over" cards={handedOver} />}
    </div>
  );
}

function Column({ title, cards }: { title: string; cards: OpsCardDto[] }) {
  const late = cards.filter((c) => c.health === 'LATE').length;
  return (
    <section aria-label={title} className="bg-muted/50 w-72 shrink-0 space-y-2 rounded-xl p-2">
      <h2 className="flex items-center justify-between px-1 text-sm font-semibold">
        {title}
        <span className="text-muted-foreground text-xs font-normal">
          {cards.length}
          {late > 0 && <span className="text-danger"> · {late} late</span>}
        </span>
      </h2>
      {cards.map((c) => (
        <OpsCard key={c.projectId} card={c} showStage={false} />
      ))}
    </section>
  );
}
