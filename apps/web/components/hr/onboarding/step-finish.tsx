'use client';

import { useAuth } from '@/lib/auth';
import { Check, Copy, KeyRound, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { OnboardingDraftDto, UserDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/client';
import { useSetEmployeePassword } from '@/lib/api/hr';
import { useCompleteOnboarding } from '@/lib/api/hr-onboarding';
import { useEmployeeSalary } from '@/lib/api/hr-salary';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import { formatDay, formatINR } from '@/lib/format';
import { generatePassword, type OnboardingStepId } from '@/lib/hr-onboarding';
import { ROLE_LABEL } from '@/lib/hr';
import { rupeesOf } from '@/lib/hr-salary';
import Link from 'next/link';
import { useEmployeeBiometric } from '@/lib/api/hr-biometric';
import { Field, type StepProps } from './field';

/** Step 6: a login, a last look at everything, and going live. */
export function StepFinish({
  user,
  draft,
  back,
  go,
  onLive,
}: StepProps & {
  user: UserDto;
  draft: OnboardingDraftDto;
  go: (s: OnboardingStepId) => void;
  onLive: () => void;
}) {
  const { user: me } = useAuth();
  const profile = useEmployeeProfile(user.id);
  const salary = useEmployeeSalary(user.id);
  const complete = useCompleteOnboarding(user.id);
  const bio = useEmployeeBiometric(user.id);
  const ready = draft.missing.length === 0;

  const pay =
    user.employmentType === 'CONTRACTUAL'
      ? user.payBasis === 'MONTHLY'
        ? `${formatINR(user.fixedSalary ?? 0)} a month`
        : `${formatINR(user.dailyRate ?? 0)} a day`
      : salary.data?.current
        ? `${formatINR(salary.data.current.ctcAnnual)} a year · ${rupeesOf(salary.data.current.breakdown.monthly.net)} a month in hand · ${salary.data.current.templateName}`
        : 'Not set';

  const rows: Array<{ step: OnboardingStepId; title: string; value: string }> = [
    {
      step: 'person',
      title: 'Personal & address',
      value: [user.name, user.phone, profile.data?.presentAddress].filter(Boolean).join(' · '),
    },
    {
      step: 'education',
      title: 'Education & experience',
      value: profile.data?.qualification || (profile.data?.previousJobs?.length ?? 0) > 0
        ? [profile.data?.qualification, profile.data?.previousJobs?.length ? `${profile.data.previousJobs.length} earlier job${profile.data.previousJobs.length === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
        : 'Nothing added (optional)',
    },
    {
      step: 'documents',
      title: 'Documents',
      value: draft.documents ? `${draft.documents} saved` : 'None added',
    },
    {
      step: 'job',
      title: 'Job',
      value: profile.data?.joiningDate
        ? `${user.designation ?? ROLE_LABEL[user.role]} · ${user.employmentType === 'CONTRACTUAL' ? 'Contractual' : 'Salaried'}${profile.data?.joiningDate ? ` · joins ${formatDay(profile.data.joiningDate)}` : ''}`
        : 'Not set',
    },
    {
      step: 'job',
      title: 'Policy preset',
      value: 'Company and role rules, plus anything you customised',
    },
    {
      step: 'job',
      title: 'Device mapping',
      value:
        user.attendanceType === 'BIOMETRIC'
          ? bio.data?.linked
            ? ['Linked', bio.data.biometricId && `ID ${bio.data.biometricId}`, bio.data.deviceName].filter(Boolean).join(' · ')
            : 'Biometric: not linked yet (does not block going live)'
          : 'App check-in (no machine)',
    },
    { step: 'pay', title: 'Pay', value: pay },
  ];

  return (
    <div className="space-y-4">
      {user.role === 'WORKER' ? <p className="text-sm">Workers have no CRM login. HR manages their records.</p> : me?.role === 'ADMIN' ? <LoginCard user={user} /> : <p>Only an Admin can manage CRM logins.</p>}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Appointment / contract letter</h2>
        <p className="text-muted-foreground text-sm">Make the letter from an approved template, then print it or save it as PDF.</p>
        <Button asChild variant="outline" size="sm">
          <Link href={`/hr/documents/new?employee=${user.id}`} target="_blank">Generate letter</Link>
        </Button>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Review</h2>
        <ul className="divide-y rounded-lg border text-sm">
          {rows.map((r) => (
            <li key={r.step} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-muted-foreground text-xs">{r.title}</p>
                <p className="font-medium">{r.value}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => go(r.step)}>
                Edit
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {!ready && (
        <div
          className="bg-warning-soft text-warning flex gap-2 rounded-md p-3 text-sm"
          role="alert"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">Not ready to go live yet:</p>
            <ul className="list-disc pl-4">
              {draft.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="flex justify-between">
        <Button variant="ghost" onClick={back}>
          Back
        </Button>
        <Button
          disabled={!ready || complete.isPending}
          onClick={() =>
            complete.mutate(undefined, {
              onSuccess: () => {
                toast.success(`${user.name} is now live`);
                onLive();
              },
              onError: (e) =>
                toast.error(
                  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.',
                ),
            })
          }
        >
          {complete.isPending ? 'Finishing…' : 'Finish and go live'}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Until you finish, they do not appear in attendance or payroll.
      </p>
    </div>
  );
}

/** Sign-in: HR sets a password and passes it on; there is nothing to send from the app. */
function LoginCard({ user }: { user: UserDto }) {
  const set = useSetEmployeePassword(user.id);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError('At least 8 characters.');
    setError(null);
    set.mutate(
      { password },
      {
        onSuccess: () => {
          setShown(password);
          setPassword('');
        },
        onError: (err) =>
          setError(
            err instanceof ApiError ? err.message : 'Something went wrong. Please try again.',
          ),
      },
    );
  }

  return (
    <section className="bg-card space-y-3 rounded-xl border p-4">
      <div className="flex items-center gap-2">
        <KeyRound className="text-muted-foreground size-4" aria-hidden />
        <h2 className="text-sm font-semibold">Login</h2>
        {user.canLogin && (
          <span className="text-success flex items-center gap-1 text-xs font-medium">
            <Check className="size-3.5" aria-hidden /> Has a login
          </span>
        )}
      </div>
      {shown ? (
        <div className="bg-muted space-y-2 rounded-md p-3 text-sm">
          <p>
            Give {user.name} this to sign in with <span className="font-medium">{user.phone}</span>.
            It is shown only now.
          </p>
          <div className="flex items-center gap-2">
            <code className="bg-background rounded border px-2 py-1 font-mono text-base">
              {shown}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(shown).then(() => setCopied(true));
              }}
            >
              <Copy /> {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-3">
          <p className="text-muted-foreground text-sm">
            {user.canLogin
              ? 'Set a new password if they need one.'
              : 'They sign in with their mobile number and a password. Skip this if they do not use the app (for example floor staff on biometric).'}
          </p>
          <div className="grid max-w-xl gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <Field id="login-pw" label="Password" error={error ?? undefined}>
              <Input
                id="login-pw"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </Field>
            <Button type="button" variant="outline" onClick={() => setPassword(generatePassword())}>
              Generate
            </Button>
            <Button type="submit" disabled={set.isPending || password.length === 0}>
              {user.canLogin ? 'Change password' : 'Create login'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
