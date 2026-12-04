'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { SectionGate } from '@/components/common/section-gate';

type Usage = {
  since: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  runs: Array<{ status: string; count: number }>;
};

export default function AgentUsagePage() {
  const usage = useQuery({
    queryKey: ['assistant', 'usage'],
    queryFn: () => api<Usage>('/assistant/usage'),
    retry: false,
  });
  const data = usage.data;
  const supported = data?.model === 'gpt-4o-mini';
  const inputCost = supported ? data.inputTokens * 0.15 / 1_000_000 : null;
  const outputCost = supported ? data.outputTokens * 0.60 / 1_000_000 : null;
  const amount = (value: number | null) => value === null ? 'Unavailable' : `$${value.toFixed(4)}`;
  return (
    <SectionGate section="settings">
      <div className="mx-auto max-w-5xl space-y-6">
        <div><h1 className="text-2xl font-semibold">Agent evaluation &amp; cost</h1><p className="text-muted-foreground mt-1 text-sm">Usage and run outcomes for the last 30 days</p></div>
        {usage.isPending && <p>Loading usage…</p>}
        {usage.isError && <p role="alert">Could not load agent usage. <button type="button" className="text-primary underline" onClick={() => void usage.refetch()}>Retry</button></p>}
        {data && <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[['Input tokens', data.inputTokens.toLocaleString()], ['Output tokens', data.outputTokens.toLocaleString()], ['Estimated chat cost', amount(inputCost === null || outputCost === null ? null : inputCost + outputCost)]].map(([label, value]) => <div key={label} className="rounded-xl border bg-card p-4"><p className="text-muted-foreground text-sm">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></div>)}
          </div>
          <section className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Estimated cost breakdown</h2>
            <p className="text-muted-foreground mt-1 text-sm">Current model {data.model}</p>
            <div className="mt-4 space-y-2 text-sm"><p>Input {amount(inputCost)}</p><p>Output {amount(outputCost)}</p></div>
            <p className="text-muted-foreground mt-4 text-xs">Estimate applies current standard rates to recorded tokens. Historical models, cached input, embeddings and failed requests may be missing from these records. Provider billing is authoritative.</p>
            <a className="text-primary mt-2 inline-block text-xs underline" href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">OpenAI pricing</a>
          </section>
          <section className="rounded-xl border bg-card p-5"><h2 className="font-semibold">Run outcomes</h2><p className="text-muted-foreground mt-1 text-sm">Operational statuses, rather than answer-quality scores</p><div className="mt-4 space-y-2 text-sm">{data.runs.length ? data.runs.map((run) => <div key={run.status} className="flex justify-between"><span>{run.status.replaceAll('_', ' ')}</span><span>{run.count.toLocaleString()}</span></div>) : <p>No runs in this period.</p>}</div></section>
        </>}
      </div>
    </SectionGate>
  );
}
