'use client';

import type { AuditEntryDto } from '@vastu/contracts';
import { useState } from 'react';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** "purchase_order.confirm" → "Purchase order · confirm". */
export const actionLabel = (a: string) => {
  const [what = '', verb = ''] = a.split('.');
  const w = what.replace(/_/g, ' ');
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} · ${verb.replace(/_/g, ' ')}`;
};

/** The log of one record as a short list: when, who, what; click one to see before and after. */
export function AuditEntries({ entries }: { entries: AuditEntryDto[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ol className="space-y-2">
      {entries.map((r) => (
        <li key={r.id} className="rounded-lg border">
          <button type="button" className="w-full px-3 py-2 text-left" onClick={() => setOpen(open === r.id ? null : r.id)}>
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium">{actionLabel(r.action)}</span>
              <span className="text-muted-foreground text-xs whitespace-nowrap">{when(r.at)}</span>
            </span>
            <span className="text-muted-foreground block text-xs">
              {r.actor ? `${r.actor.name} (${r.actor.role})` : 'System'}
              {r.entityLabel && ` · ${r.entityLabel}`}
            </span>
          </button>
          {open === r.id && (
            <div className="bg-muted/40 grid gap-2 border-t p-3 text-xs">
              <div>
                <p className="mb-1 font-medium">Before</p>
                <pre className="overflow-x-auto whitespace-pre-wrap">{r.before ? JSON.stringify(r.before, null, 2) : '—'}</pre>
              </div>
              <div>
                <p className="mb-1 font-medium">After</p>
                <pre className="overflow-x-auto whitespace-pre-wrap">{r.after ? JSON.stringify(r.after, null, 2) : '—'}</pre>
              </div>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
