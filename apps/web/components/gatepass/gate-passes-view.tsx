'use client';

import { GATE_PASS_STATUS_LABEL, GATE_PASS_STATUSES, type GatePassStatus } from '@vastu/contracts';
import { Ticket } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useGatePasses, useGatePassReady, useMayUseGatePass } from '@/lib/api/gatepass';
import { GatePassCard } from './gate-pass-card';
import { GatePassPanel } from './gate-pass-panel';

const TABS = [...GATE_PASS_STATUSES, undefined] as const;

export function GatePassesView() {
  const may = useMayUseGatePass();
  const [status, setStatus] = useState<GatePassStatus | undefined>('ISSUED');
  const [project, setProject] = useState<{ projectId: string; projectName: string } | null>(null);
  if (!may)
    return (
      <PageBody>
        <PageHeader
          title="Gate pass"
          description="Only the Factory team lead or an Admin handles gate passes."
        />
      </PageBody>
    );
  return (
    <PageBody>
      <PageHeader
        title="Gate pass"
        description="What is leaving the factory, and who is taking it."
      />
      <Ready onPick={setProject} />
      <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <Button
            key={t ?? 'ALL'}
            size="sm"
            variant={status === t ? 'default' : 'outline'}
            aria-pressed={status === t}
            onClick={() => setStatus(t)}
          >
            {t ? GATE_PASS_STATUS_LABEL[t] : 'All'}
          </Button>
        ))}
      </div>
      <List status={status} onOpen={setProject} />
      <Dialog open={!!project} onOpenChange={(open) => !open && setProject(null)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{project?.projectName}</DialogTitle>
          </DialogHeader>
          {project && <GatePassPanel projectId={project.projectId} />}
        </DialogContent>
      </Dialog>
    </PageBody>
  );
}

type Pick = (p: { projectId: string; projectName: string }) => void;

/** Projects whose Dispatch step is open, so nobody has to search for them. */
function Ready({ onPick }: { onPick: Pick }) {
  const q = useGatePassReady();
  if (!q.data?.length) return null;
  return (
    <section aria-label="Ready to dispatch" className="space-y-2">
      <h2 className="text-sm font-semibold">Ready to dispatch</h2>
      <div className="flex flex-wrap gap-2">
        {q.data.map((p) => (
          <Button key={p.projectId} variant="outline" size="sm" onClick={() => onPick(p)}>
            {p.projectName}
          </Button>
        ))}
      </div>
    </section>
  );
}

function List({ status, onOpen }: { status: GatePassStatus | undefined; onOpen: Pick }) {
  const q = useGatePasses(status);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-40 w-full" />;
  if (q.data.length === 0) return <EmptyState icon={Ticket} title="No gate passes here" />;
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {q.data.map((p) => (
        <div key={p.id} className="space-y-1">
          {/* With no BOQ, "is this everything?" is asked in the project view; here Dispatch stays open. */}
          <GatePassCard pass={p} />
          <Button variant="link" size="xs" onClick={() => onOpen(p)}>
            Open project
          </Button>
        </div>
      ))}
    </div>
  );
}
