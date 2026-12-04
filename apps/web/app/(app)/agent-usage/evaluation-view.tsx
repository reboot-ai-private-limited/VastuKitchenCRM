'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { SectionGate } from '@/components/common/section-gate';

type Evaluation = {
  runs: Array<{ status: string; count: number }>;
  feedback: Array<{ rating: string; count: number }>;
  actions: Array<{ tool: string; status: string; count: number }>;
};

const readable = (value: string) => value.replaceAll('_', ' ').toLowerCase();

export default function AgentUsagePage() {
  const evaluation = useQuery({
    queryKey: ['assistant', 'usage'],
    queryFn: () => api<Evaluation>('/assistant/usage'),
    retry: false,
  });
  const data = evaluation.data;
  const totalRuns = data?.runs.reduce((sum, run) => sum + run.count, 0) ?? 0;
  const positive = data?.feedback.find((item) => item.rating === 'up')?.count ?? 0;
  const negative = data?.feedback.find((item) => item.rating === 'down')?.count ?? 0;
  const tools = [...new Set(data?.actions.map((action) => action.tool) ?? [])];

  return (
    <SectionGate section="settings">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Agent evaluation</h1>
          <p className="text-muted-foreground mt-1 text-sm">Run outcomes, feedback and tool activity from the last 30 days</p>
        </div>
        {evaluation.isPending && <p>Loading evaluation…</p>}
        {evaluation.isError && <p role="alert">Could not load evaluation. <button type="button" className="text-primary underline" onClick={() => void evaluation.refetch()}>Retry</button></p>}
        {data && <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[['Total runs', totalRuns], ['Positive feedback', positive], ['Negative feedback', negative]].map(([label, value]) => <div key={label} className="rounded-xl border bg-card p-4"><p className="text-muted-foreground text-sm">{label}</p><p className="mt-2 text-2xl font-semibold">{typeof value === 'number' ? value.toLocaleString() : value}</p></div>)}
          </div>
          <section className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Run outcomes</h2>
            <p className="text-muted-foreground mt-1 text-sm">A run can be completed, partially completed, awaiting approval, failed or still running.</p>
            <div className="mt-4 space-y-2 text-sm">{data.runs.length ? data.runs.map((run) => <div key={run.status} className="flex justify-between gap-4"><span className="capitalize">{readable(run.status)}</span><span>{run.count.toLocaleString()}</span></div>) : <p>No runs in this period.</p>}</div>
          </section>
          <section className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Response feedback</h2>
            <p className="text-muted-foreground mt-1 text-sm">Ratings on assistant messages created in this period. Unrated messages are not counted.</p>
            <p className="mt-4 text-sm">{positive + negative ? `${positive} positive and ${negative} negative ratings` : 'No feedback in this period.'}</p>
          </section>
          <section className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Tool activity</h2>
            <p className="text-muted-foreground mt-1 text-sm">Recorded action outcomes for runs started in this period.</p>
            {tools.length ? <div className="mt-4 divide-y">{tools.map((tool) => <div key={tool} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{tool}</span><span className="text-muted-foreground">{data.actions.filter((action) => action.tool === tool).map((action) => `${readable(action.status)}: ${action.count.toLocaleString()}`).join(' · ')}</span></div>)}</div> : <p className="mt-4 text-sm">No tool actions in this period.</p>}
          </section>
          <p className="text-muted-foreground text-xs">Run statuses and voluntary feedback do not measure answer accuracy. Feedback can be changed after a message is created.</p>
        </>}
      </div>
    </SectionGate>
  );
}
