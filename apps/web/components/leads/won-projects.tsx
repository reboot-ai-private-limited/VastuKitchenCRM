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
import { Textarea } from '@/components/ui/textarea';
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

  type Booking = {
    siteAddress: string;
    requirements: string;
    commitments: string;
    deliveryDate: string;
  };
  const [bookings, setBookings] = useState<Record<string, Booking>>({});
  const initial = {
    siteAddress: lead.address ?? '',
    requirements: '',
    commitments: '',
    deliveryDate: '',
  };
  const live = (types.data ?? []).filter((t) => !t.archived);
  const suggested = suggestProjectTypes(lead.productsOfInterest, live).map((s) => s.projectTypeId);
  const preset = suggested.length > 0 ? suggested : [DEFAULT_PROJECT_TYPE_ID];
  const before = lead.customerId ? (earlier.data?.total ?? 0) : null;

  const rows = live.map((t) => ({
    id: t.id,
    label: t.name,
    booking: bookings[t.id] ?? initial,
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
    change: (id: string, patch: Partial<Booking>) =>
      setBookings((old) => ({ ...old, [id]: { ...(old[id] ?? initial), ...patch } })),
    ready,
    none: asking && types.isSuccess && chosen.length === 0,
    failed: types.isError,
    toggle: (id: string, checked: boolean) => setTicked((v) => ({ ...v, [id]: checked })),
    rename: (id: string, name: string) => setNames((v) => ({ ...v, [id]: name })),
    skip: () => setTicked(Object.fromEntries(live.map((t) => [t.id, false]))),
    /** The field to send, or nothing when nobody was asked. */
    body: (): Pick<ChangeLeadStatusBodyDto, 'projects'> =>
      asking
        ? {
            projects: chosen.map(({ id, name, booking }) => {
              const { siteAddress, requirements, commitments, deliveryDate } = booking;
              return {
                projectTypeId: id,
                name: name.trim(),
                siteAddress: siteAddress.trim() || undefined,
                salesBrief:
                  requirements.trim() || commitments.trim() || deliveryDate
                    ? {
                        requirements: requirements.trim() || undefined,
                        commitments: commitments.trim() || undefined,
                        deliveryDate: deliveryDate || undefined,
                      }
                    : undefined,
              };
            }),
          }
        : {},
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
            <>
              {' '}
              <Input
                aria-label={`${r.label} project name`}
                value={r.name}
                maxLength={160}
                onChange={(e) => won.rename(r.id, e.target.value)}
              />
              <div className="grid gap-3 pt-2 text-sm">
                <label>
                  Site address
                  <Input
                    maxLength={500}
                    value={r.booking.siteAddress}
                    onChange={(e) => won.change(r.id, { siteAddress: e.target.value })}
                  />
                </label>
                <label>
                  Target delivery
                  <Input
                    type="date"
                    max="9999-12-31"
                    value={r.booking.deliveryDate}
                    onChange={(e) => won.change(r.id, { deliveryDate: e.target.value })}
                  />
                </label>
                <label>
                  Customer requirements
                  <Textarea
                    rows={2}
                    maxLength={1500}
                    value={r.booking.requirements}
                    onChange={(e) => won.change(r.id, { requirements: e.target.value })}
                  />
                </label>
                <label>
                  Sales commitments
                  <Textarea
                    rows={2}
                    maxLength={1000}
                    value={r.booking.commitments}
                    onChange={(e) => won.change(r.id, { commitments: e.target.value })}
                  />
                </label>
                <p className="text-muted-foreground text-xs">
                  Optional. The project team can see these notes and the delivery target. Keep
                  prices and payment details out of the notes.
                </p>
              </div>
            </>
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
