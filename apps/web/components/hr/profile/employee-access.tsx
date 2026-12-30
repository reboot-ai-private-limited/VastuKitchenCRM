'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { SECTION_META, SECTIONS, type PermissionOverrides, type Section, type UserDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { useAccessMatrix } from '@/lib/api/access';
import { useUpdateEmployee } from '@/lib/api/hr';
import { ROLE_LABEL } from '@/lib/hr';

const levels = { NONE: 'No access', VIEW: 'View', EDIT: 'Edit' };
const scoped: readonly Section[] = ['leads', 'proposals', 'projects', 'complaints', 'whatsapp', 'customers', 'salary', 'attendance', 'leave'];

export function EmployeeAccess({ user }: { user: UserDto }) {
  const matrix = useAccessMatrix();
  const update = useUpdateEmployee(user.id);
  const [draft, setDraft] = useState<PermissionOverrides | null>(null);
  if (user.role === 'CUSTOMER' || user.role === 'ADMIN' || user.role === 'WORKER') return null;
  if (matrix.isError) return <Button variant="outline" onClick={() => matrix.refetch()}>Retry loading permissions</Button>;
  if (!matrix.data) return <p>Loading permissions…</p>;
  const defaults = matrix.data.matrix[user.role];
  const overrides = draft ?? user.permissionOverrides ?? {};
  const control = 'bg-background rounded-md border px-2 py-1.5 text-sm';
  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer text-sm font-semibold">
        Individual permissions · {Object.keys(overrides).length} overrides
      </summary>
      <p className="text-muted-foreground my-3 text-sm">
        Inherit follows the {ROLE_LABEL[user.role]} role. Changes apply only to {user.name}.
        Admin-only actions remain restricted.
      </p>
      <fieldset disabled={update.isPending} className="divide-y">
        {SECTIONS.map((section) => {
          const base = defaults[section];
          const cell = overrides[section];
          const showScope = scoped.includes(section);
          const label = SECTION_META[section].label;
          return (
            <div key={section} className="flex flex-wrap items-center gap-2 py-2">
              <div className="flex-1 basis-48 text-sm">
                {label}
                <p className="text-muted-foreground text-xs">
                  Role default · {levels[base.level]}{showScope && base.level !== 'NONE' && (base.scope === 'OWN' ? ' · Own' : ' · All')}
                </p>
              </div>
              <select aria-label={label + ' override'} className={control} value={cell?.level ?? ''}
                onChange={(event) => {
                  const level = event.target.value as keyof typeof levels | '';
                  const next = { ...overrides };
                  if (!level) delete next[section];
                  else next[section] = { level, scope: level === 'NONE' ? 'OWN' : showScope ? cell?.scope ?? base.scope : 'ALL' };
                  setDraft(next);
                }}>
                <option value="">Inherit</option>
                {Object.entries(levels).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
              {showScope && cell && cell.level !== 'NONE' && (
                <select aria-label={label + ' scope'} className={control} value={cell.scope}
                  onChange={(event) => setDraft({ ...overrides, [section]: { ...cell, scope: event.target.value === 'ALL' ? 'ALL' : 'OWN' } })}>
                  <option value="OWN">Own</option>
                  <option value="ALL">All</option>
                </select>
              )}
            </div>
          );
        })}
      </fieldset>
      {update.error && <p className="text-danger text-sm" role="alert">{update.error.message}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" disabled={!draft || update.isPending} onClick={() => setDraft(null)}>Cancel</Button>
        <Button disabled={!draft || update.isPending} onClick={() => update.mutate({ permissionOverrides: overrides }, {
          onSuccess: () => { setDraft(null); toast.success('Permissions saved'); },
        })}>Save permissions</Button>
      </div>
    </details>
  );
}
