'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { HrPolicyDto, HrPolicyType } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useExplainPolicy, useHrPolicies } from '@/lib/api/hr-settings';
import { policyFacts } from '@/lib/hr-settings';
import { Facts, PolicyEditor } from '../hr-settings-view';
import { scopeName } from '../rules/scoped-rules';
import type { StepProps } from './field';

const RULES: Array<{ type: HrPolicyType; title: string }> = [
  { type: 'weeklyOff', title: 'Weekly days off' },
  { type: 'attendance', title: 'Attendance rules' },
  { type: 'overtime', title: 'Overtime' },
  { type: 'leaveEntitlement', title: 'Leave' },
];

/** Step 4: the company's rules already apply; change any of them for this person only. */
export function StepRules({ userId, next, back }: StepProps) {
  const policies = useHrPolicies();
  return (
    <div className="space-y-6">
      <p className="text-muted-foreground max-w-prose text-sm">
        Everything here follows the company rule, or their designation’s rule, unless you change it.
        Most people need nothing in this step.
      </p>
      {policies.isPending && <Skeleton className="h-40 w-full" />}
      <div className="space-y-3">
        {RULES.map((r) => {
          const policy = policies.data?.find((p) => p.type === r.type);
          return policy ? (
            <RuleCard key={r.type} title={r.title} policy={policy} userId={userId} />
          ) : null;
        })}
      </div>
      <div className="flex justify-between">
        <Button variant="ghost" onClick={back}>
          Back
        </Button>
        <Button onClick={next}>Continue</Button>
      </div>
    </div>
  );
}

function RuleCard({
  title,
  policy,
  userId,
}: {
  title: string;
  policy: HrPolicyDto;
  userId: string;
}) {
  const qc = useQueryClient();
  const q = useExplainPolicy(policy.type, userId);
  const [editing, setEditing] = useState(false);
  const e = q.data;
  const own = e?.source?.scope.level === 'EMPLOYEE';
  const from = !e?.source
    ? 'the built-in default'
    : own
      ? 'set for this person'
      : e.source.scope.level === 'ORG'
        ? 'the company rule'
        : `their ${e.source.scope.level === 'DESIGNATION' ? 'designation' : 'group'} (${scopeName(e.source.scope, e.source.scope.ref)})`;
  return (
    <section className="bg-card space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {own ? <Badge>Customised</Badge> : <Badge variant="outline">Company rule</Badge>}
        {!editing && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setEditing(true)}>
            {own ? 'Change' : 'Customise for this person'}
          </Button>
        )}
      </div>
      {q.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : e ? (
        <>
          <Facts facts={policyFacts(policy.type, e.value)} />
          <p className="text-muted-foreground text-xs">From {from}.</p>
        </>
      ) : (
        <p className="text-danger text-xs">Could not work this out.</p>
      )}
      {editing && (
        <div className="border-t pt-4">
          <PolicyEditor
            policy={{ ...policy, current: e?.value ?? policy.current }}
            targets={[{ level: 'EMPLOYEE', ref: userId }]}
            onDone={() => {
              setEditing(false);
              void qc.invalidateQueries({ queryKey: ['hr', 'policies'] });
            }}
          />
        </div>
      )}
    </section>
  );
}
