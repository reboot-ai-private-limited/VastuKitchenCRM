'use client';

import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Surface, SurfaceContent, SurfaceDescription, SurfaceHeader, SurfaceTitle } from '@/components/hr/ui/surface';
import { Skeleton } from '@/components/ui/skeleton';
import { useExplainPolicy, useHrPolicies } from '@/lib/api/hr-settings';
import { formatDay } from '@/lib/format';
import { describePolicy } from '@/lib/hr-settings';
import { PersonRules } from './person-rules';
import { scopeName } from './scoped-rules';

const LEVEL_WORDS = {
  EMPLOYEE: 'this person',
  ROLE: 'their role',
  EMPLOYMENT_TYPE: 'their employment type',
  ORG: 'the company',
} as const;

/** What applies to one person for every rule that can differ by person, and which rule decided it. */
export function EmployeeRulesSheet({
  person,
  onClose,
}: {
  person: { userId: string; name: string; weeklyOff: string | null };
  onClose: () => void;
}) {
  const policies = useHrPolicies();
  const scopable = (policies.data ?? []).filter((p) => p.scopes.length > 1);
  return (
    <Surface open onOpenChange={(o) => !o && onClose()}>
      <SurfaceContent className="w-full overflow-y-auto sm:max-w-xl">
        <SurfaceHeader>
          <SurfaceTitle>Rules for {person.name}</SurfaceTitle>
          <SurfaceDescription>
            What applies to them today. Change a rule to give this person their own; the rest
            follow the company.
          </SurfaceDescription>
        </SurfaceHeader>
        <div className="space-y-3 px-4 pb-6">
          {policies.isPending && <Skeleton className="h-32 w-full" />}
          <PersonRules person={{ id: person.userId, name: person.name, weeklyOff: person.weeklyOff }} />
          {scopable
            .filter((p) => p.type !== 'attendance' && p.type !== 'leaveEntitlement')
            .map((p) => (
              <Row key={p.type} type={p.type} label={p.label} userId={person.userId} />
            ))}
        </div>
      </SurfaceContent>
    </Surface>
  );
}

function Row({
  type,
  label,
  userId,
}: {
  type: Parameters<typeof useExplainPolicy>[0];
  label: string;
  userId: string;
}) {
  const q = useExplainPolicy(type, userId);
  const e = q.data;
  return (
    <section className="space-y-1.5 rounded-lg border p-3 text-sm">
      <h3 className="font-semibold">{label}</h3>
      {q.isPending ? (
        <Skeleton className="h-10 w-full" />
      ) : q.isError || !e ? (
        <p className="text-danger text-xs">Could not work this out.</p>
      ) : (
        <>
          <p>{describePolicy(type, e.value)}</p>
          <p className="text-muted-foreground text-xs">
            {e.source ? (
              <>
                From{' '}
                <span className="text-foreground font-medium">
                  {LEVEL_WORDS[e.source.scope.level]}
                </span>
                {e.source.scope.level !== 'ORG' && e.source.scope.level !== 'EMPLOYEE' && (
                  <> ({scopeName(e.source.scope, e.source.scope.ref)})</>
                )}
                , starting {formatDay(e.source.effectiveFrom)}
                {e.source.note && ` · ${e.source.note}`}
              </>
            ) : (
              'The built-in default: no rule has been set.'
            )}
          </p>
          <p className="text-muted-foreground flex flex-wrap items-center gap-1 text-[0.6875rem]">
            Looked at:{' '}
            {e.chain.map((c, i) => (
              <span key={c.level} className="inline-flex items-center gap-1">
                {i > 0 && <ArrowRight className="size-3" aria-hidden />}
                <Badge variant={c.won ? 'default' : 'outline'}>
                  {c.level === 'ORG'
                    ? 'Company'
                    : c.level === 'EMPLOYEE'
                      ? 'Person'
                      : c.level === 'ROLE'
                        ? 'Role'
                        : 'Type'}
                </Badge>
              </span>
            ))}
          </p>
        </>
      )}
    </section>
  );
}
