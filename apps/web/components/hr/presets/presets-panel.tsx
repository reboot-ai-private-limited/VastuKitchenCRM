'use client';

import Link from 'next/link';
import type { HrPolicyDto, HrPolicyType } from '@vastu/contracts';
import { ErrorState } from '@/components/common/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDesignationList } from '@/lib/api/hr';
import { useHrPolicies } from '@/lib/api/hr-settings';
import { businessDate } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/hr';
import { describePolicy } from '@/lib/hr-settings';
import { NoteBox, Panel, Pill } from '../ui/primitives';

/** The rule a designation follows: its own newest version already in force, else the company rule. */
function ruleFor(p: HrPolicyDto | undefined, designation: string, today: string): { text: string; own: boolean } | null {
  if (!p) return null;
  const own = p.versions
    .filter((v) => v.scope.level === 'DESIGNATION' && v.scope.ref === designation && v.effectiveFrom <= today)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  if (own) return { text: describePolicy(p.type, own.payload), own: true };
  return { text: describePolicy(p.type, p.currentVersion ? p.currentVersion.payload : p.default), own: false };
}

const COLUMNS: Array<{ type: HrPolicyType; label: string; section: string }> = [
  { type: 'weeklyOff', label: 'Weekly off', section: 'weeklyOff' },
  { type: 'attendance', label: 'Attendance', section: 'attendance' },
  { type: 'overtime', label: 'Overtime', section: 'overtime' },
];

/**
 * Employment policies → Presets. A designation is the preset: the rules it owns (weekly off,
 * attendance, overtime) are what a new person gets when onboarded with it; anything not set for
 * it is the company rule.
 */
export function PresetsPanel() {
  const designations = useDesignationList(false);
  const policies = useHrPolicies();
  const today = businessDate();
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Presets</h2>
        <p className="text-muted-foreground max-w-prose text-sm">
          Each designation is a preset. A new person gets the rules shown for their designation, and HR can still change them for one
          person at onboarding.
        </p>
      </div>
      {designations.isPending || policies.isPending ? (
        <Skeleton className="h-48 w-full rounded-xl" aria-hidden />
      ) : designations.isError ? (
        <ErrorState error={designations.error} onRetry={() => designations.refetch()} />
      ) : policies.isError ? (
        <ErrorState error={policies.error} onRetry={() => policies.refetch()} />
      ) : (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Preset (designation)</TableHead>
                <TableHead>Works as</TableHead>
                {COLUMNS.map((c) => (
                  <TableHead key={c.type}>{c.label}</TableHead>
                ))}
                <TableHead className="w-px">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {designations.data.filter((d) => d.active).map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.name}</TableCell>
                  <TableCell>{d.role ? ROLE_LABEL[d.role] : '—'}</TableCell>
                  {COLUMNS.map((c) => {
                    const r = ruleFor(policies.data.find((p) => p.type === c.type), d.name, today);
                    return (
                      <TableCell key={c.type} className="max-w-56 whitespace-normal text-xs">
                        {r ? (
                          <>
                            {r.text}
                            {r.own && <Pill className="ml-1">Own</Pill>}
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell>
                    <Link href="/hr/masters?section=designations">Edit</Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
      <NoteBox>
        Presets are suggestions. To give a designation its own weekly off, attendance or overtime rule, open that rule under Time &amp;
        attendance and add a rule for the designation. Statutory requirements still apply.
      </NoteBox>
    </div>
  );
}
