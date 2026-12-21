'use client';

import type { RoleName, SignInKind } from '@vastu/contracts';
import { Globe, Smartphone } from 'lucide-react';
import { useUserAccess } from '@/lib/api/sign-ins';
import { useAuth } from '@/lib/auth';
import { relativeAge } from '@/lib/format';
import { formatPhone } from '@/lib/leads';
import { describeDevice, STATUS_LABEL, STATUS_TONE } from '@/lib/sign-ins';
import { cn } from '@/lib/utils';

const VIEWERS: Record<SignInKind, readonly RoleName[]> = {
  customer: ['ADMIN', 'OFFICE'],
  staff: ['ADMIN', 'HR'],
};

/** Where one person has signed in from. Renders nothing for those who may not see it. */
export function AccessCard({ userId, kind }: { userId: string; kind: SignInKind }) {
  const { user } = useAuth();
  const q = useUserAccess(userId, !!user && VIEWERS[kind].includes(user.role));
  const a = q.data;
  if (!a) return null;

  return (
    <section aria-label="App and web access" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">App and web access</h2>
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_TONE[a.status])}>
          {STATUS_LABEL[a.status]}
        </span>
      </div>
      <div className="bg-card shadow-card space-y-3 rounded-xl border p-4 text-sm">
        {a.numbers.length > 1 && (
          <ul className="space-y-1">
            {a.numbers.map((n) => (
              <li key={n.phone} className="tabular flex flex-wrap justify-between gap-2">
                <span>
                  {formatPhone(n.phone)}
                  {n.primary && <span className="text-muted-foreground"> · Primary</span>}
                </span>
                <span className="text-muted-foreground">
                  {n.lastSeenAt
                    ? `${n.web && n.app ? 'Web and app' : n.app ? 'App' : 'Web'} · ${relativeAge(n.lastSeenAt)}`
                    : 'Never signed in'}
                </span>
              </li>
            ))}
          </ul>
        )}
        {a.devices.length === 0 ? (
          <p className="text-muted-foreground">
            {a.status === 'NO_LOGIN'
              ? 'No password is set, so they cannot sign in.'
              : 'No sign-in since recording began.'}
          </p>
        ) : (
          <ul className="divide-y">
            {a.devices.map((d) => {
              const Icon = d.client === 'web' ? Globe : Smartphone;
              return (
                <li key={d.id} className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
                  <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{describeDevice(d)}</span>
                    <span className="text-muted-foreground tabular block text-xs">
                      {d.phone ? formatPhone(d.phone) : 'Number not known'} · last seen{' '}
                      {relativeAge(d.lastSeenAt)} · first seen {relativeAge(d.firstSeenAt)}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
