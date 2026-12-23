'use client';

import {
  DEFAULT_PROJECT_TYPE_ID,
  suggestProjectTypes,
  wonProjectName,
  type ChangeLeadStatusBodyDto,
  type LeadDto,
} from '@vastu/contracts';
import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useProjectTypes } from '@/lib/api/project-types';
import { useLeadProjects } from '@/lib/api/projects';

/**
 * Which projects to open when a lead is won, and what to call them. Ticked from the lead's
 * interests; untick everything to add the customer only.
 */
export function useWonProjects(lead: LeadDto, asking: boolean) {
  const types = useProjectTypes(asking);
  // A returning customer already has projects: their new ones are numbered after them.
  const earlier = useLeadProjects(lead.id, asking && lead.customerId !== null);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [names, setNames] = useState<Record<string, string>>({});

  const live = (types.data ?? []).filter((t) => !t.archived);
  const suggested = suggestProjectTypes(lead.productsOfInterest, live).map((s) => s.projectTypeId);
  const preset = suggested.length > 0 ? suggested : [DEFAULT_PROJECT_TYPE_ID];
  const before = lead.customerId ? (earlier.data?.total ?? 0) : null;

  const rows = live.map((t) => ({
    id: t.id,
    label: t.name,
    checked: ticked[t.id] ?? preset.includes(t.id),
    name:
      names[t.id] ??
      wonProjectName(lead.name, t.id === DEFAULT_PROJECT_TYPE_ID ? null : t.name, before),
  }));
  const chosen = rows.filter((r) => r.checked);
  const ready =
    !asking || (types.isSuccess && !earlier.isLoading && chosen.every((r) => r.name.trim() !== ''));

  return {
    rows,
    ready,
    none: asking && types.isSuccess && chosen.length === 0,
    failed: types.isError,
    toggle: (id: string, checked: boolean) => setTicked((v) => ({ ...v, [id]: checked })),
    rename: (id: string, name: string) => setNames((v) => ({ ...v, [id]: name })),
    skip: () => setTicked(Object.fromEntries(live.map((t) => [t.id, false]))),
    /** The field to send, or nothing when nobody was asked. */
    body: (): Pick<ChangeLeadStatusBodyDto, 'projects'> =>
      asking ? { projects: chosen.map((r) => ({ projectTypeId: r.id, name: r.name.trim() })) } : {},
  };
}

export function WonProjects({ won }: { won: ReturnType<typeof useWonProjects> }) {
  return (
    <fieldset className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <legend className="text-sm font-medium">Projects to open</legend>
        {!won.none && (
          <button type="button" className="text-primary text-xs hover:underline" onClick={won.skip}>
            Skip, add customer only
          </button>
        )}
      </div>
      {won.failed && (
        <p role="alert" className="text-danger text-sm">
          Couldn’t load the project types. Close this and try again.
        </p>
      )}
      {won.rows.map((r) => (
        <div key={r.id} className="space-y-1.5 rounded-md border p-2.5">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={r.checked} onCheckedChange={(v) => won.toggle(r.id, v === true)} />
            {r.label}
          </label>
          {r.checked && (
            <Input
              aria-label={`${r.label} project name`}
              value={r.name}
              maxLength={160}
              onChange={(e) => won.rename(r.id, e.target.value)}
            />
          )}
        </div>
      ))}
      {won.none && (
        <p className="text-muted-foreground text-xs">
          No project now: only the customer is added. You can open one later from this lead.
        </p>
      )}
    </fieldset>
  );
}
