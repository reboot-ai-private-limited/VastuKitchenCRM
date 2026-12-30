'use client';

import {
  ACCESS_LEVELS,
  DEFAULT_MATRIX,
  SECTION_GROUPS,
  SECTION_META,
  STAFF_ROLES,
  type AccessLevel,
  type PermissionMatrix,
  type Section,
  type StaffRole,
} from '@vastu/contracts';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useAccessMatrix, useResetMatrix, useSaveMatrix } from '@/lib/api/access';
import { ROLE_LABEL } from '@/lib/hr';
import { cn } from '@/lib/utils';
import { RoleGuide } from './role-guide';

/** Sections where "only their own records" vs "everyone's" means something. */
const SCOPED: readonly Section[] = ['leads', 'proposals', 'projects', 'complaints'];
const LEVEL_LABEL: Record<AccessLevel, string> = { NONE: 'No access', VIEW: 'View', EDIT: 'Edit' };
const EDITABLE_ROLES = STAFF_ROLES.filter((r) => r !== 'ADMIN' && r !== 'WORKER');

/**
 * Settings → Roles & permissions. Pick a role, then say which sections it may open and how far.
 * Admin is always everything. Saving applies at once (menus and the API both follow it).
 */
export function PermissionsGrid() {
  const q = useAccessMatrix();
  const save = useSaveMatrix();
  const reset = useResetMatrix();
  const [role, setRole] = useState<StaffRole>('SALES');
  const [draft, setDraft] = useState<PermissionMatrix | null>(null);

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.isPending) return <Skeleton className="h-96 w-full rounded-xl" />;

  const matrix = draft ?? q.data.matrix;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(q.data.matrix);
  const changedRoles = new Set(
    EDITABLE_ROLES.filter((r) => JSON.stringify(matrix[r]) !== JSON.stringify(q.data.matrix[r])),
  );
  const set = (section: Section, patch: Partial<PermissionMatrix[StaffRole][Section]>) =>
    setDraft({
      ...matrix,
      [role]: { ...matrix[role], [section]: { ...matrix[role][section], ...patch } },
    });
  const row = matrix[role];
  const fromDefault = (s: Section) =>
    JSON.stringify(row[s]) !== JSON.stringify(DEFAULT_MATRIX[role][s]);

  return (
    <section
      aria-labelledby="perm-title"
      className="bg-card shadow-card overflow-hidden rounded-xl border"
    >
      <div className="bg-muted/70 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <div>
          <h2 id="perm-title" className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="size-4" aria-hidden /> Roles &amp; permissions
          </h2>
          <p className="text-muted-foreground text-xs">
            Which sections each team may open. Admin always has everything.
            {q.data.updatedBy &&
              ` Last changed by ${q.data.updatedBy.name} on ${new Date(q.data.updatedAt!).toLocaleDateString('en-IN')}.`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={reset.isPending || save.isPending}
            onClick={() =>
              reset.mutate(undefined, {
                onSuccess: () => {
                  setDraft(null);
                  toast.success('Back to the default permissions');
                },
                onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t reset.'),
              })
            }
          >
            <RotateCcw /> Defaults
          </Button>
          {dirty && (
            <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
              Discard
            </Button>
          )}
          <Button
            size="sm"
            disabled={!dirty || save.isPending}
            onClick={() =>
              save.mutate(matrix, {
                onSuccess: () => {
                  setDraft(null);
                  toast.success('Permissions saved. They apply straight away.');
                },
                onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.'),
              })
            }
          >
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      <div className="grid md:grid-cols-[200px_1fr]">
        <nav
          aria-label="Roles"
          className="flex gap-1 overflow-x-auto border-b p-2 md:flex-col md:border-r md:border-b-0"
        >
          {EDITABLE_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              aria-current={r === role ? 'true' : undefined}
              onClick={() => setRole(r)}
              className={cn(
                'flex shrink-0 items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-sm',
                r === role ? 'bg-primary-soft text-primary font-medium' : 'hover:bg-muted',
              )}
            >
              {ROLE_LABEL[r]}
              {changedRoles.has(r) && (
                <span className="bg-warning size-2 rounded-full" aria-label="Unsaved changes" />
              )}
            </button>
          ))}
        </nav>

        <ul className="divide-y">
          {SECTION_GROUPS.flatMap((g) => [
            <li
              key={g.label}
              className="bg-muted/40 text-muted-foreground px-4 py-1.5 text-xs font-semibold uppercase"
            >
              {g.label}
            </li>,
            ...g.sections.map((s) => (
              <li key={s} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm font-medium">
                    {SECTION_META[s].label}
                    {fromDefault(s) && (
                      <span className="text-warning ml-2 text-[0.6875rem] font-normal">
                        changed
                      </span>
                    )}
                  </p>
                  <p className="text-muted-foreground text-xs">{SECTION_META[s].description}</p>
                </div>
                <div
                  role="radiogroup"
                  aria-label={`${SECTION_META[s].label} for ${ROLE_LABEL[role]}`}
                  className="bg-secondary inline-flex rounded-lg p-0.5 text-xs"
                >
                  {ACCESS_LEVELS.map((l) => (
                    <button
                      key={l}
                      type="button"
                      role="radio"
                      aria-checked={row[s].level === l}
                      onClick={() => set(s, { level: l })}
                      className={cn(
                        'rounded-md px-2.5 py-1 font-medium',
                        row[s].level === l
                          ? l === 'NONE'
                            ? 'bg-card text-muted-foreground shadow-card'
                            : 'bg-card text-primary shadow-card'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {LEVEL_LABEL[l]}
                    </button>
                  ))}
                </div>
                {SCOPED.includes(s) && row[s].level !== 'NONE' && (
                  <div
                    role="radiogroup"
                    aria-label={`Whose ${SECTION_META[s].label.toLowerCase()}`}
                    className="bg-secondary inline-flex rounded-lg p-0.5 text-xs"
                  >
                    {(['OWN', 'ALL'] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        role="radio"
                        aria-checked={row[s].scope === sc}
                        onClick={() => set(s, { scope: sc })}
                        className={cn(
                          'rounded-md px-2.5 py-1 font-medium',
                          row[s].scope === sc
                            ? 'bg-card shadow-card'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {sc === 'OWN' ? 'Their own' : 'Everyone’s'}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            )),
          ])}
        </ul>
      </div>
      {process.env.NODE_ENV === 'development' && <RoleGuide matrix={matrix} />}
    </section>
  );
}
