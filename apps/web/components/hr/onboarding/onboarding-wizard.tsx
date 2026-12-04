'use client';

import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
import { ErrorState } from '@/components/common/error-state';
import { ApiError } from '@/lib/api/client';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Stepper } from '@/components/common/stepper';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useDiscardDraft, useDraft, useDraftUser, useDrafts } from '@/lib/api/hr-onboarding';
import { formatDate } from '@/lib/format';
import {
  firstOpenStep,
  draftGone,
  ONBOARDING_STEPS,
  STEP_SUBTITLE,
  stepIndex,
  stepStates,
  type OnboardingStepId,
} from '@/lib/hr-onboarding';
import { StepDocuments } from './step-documents';
import { StepFinish } from './step-finish';
import { StepJob } from './step-job';
import { StepPay } from './step-pay';
import { StepPerson } from './step-person';
import { StepEducation } from './step-education';

/**
 * Onboarding: six steps, each saved as you go. The person stays a draft (not in attendance or
 * payroll) until the last step. `?draft=<id>` resumes one; `&step=` opens a step.
 */
export function OnboardingWizard() {
  const router = useRouter();
  const search = useSearchParams();
  const draftId = search.get('draft');
  const [passed, setPassed] = useState<ReadonlySet<OnboardingStepId>>(new Set());
  const user = useDraftUser(draftId);
  const draft = useDraft(draftId);
  const drafts = useDrafts();
  const discard = useDiscardDraft();
  const stepParam = search.get('step');
  const current: OnboardingStepId = stepParam
    ? ONBOARDING_STEPS[stepIndex(stepParam)]!.id
    : draftId
      ? firstOpenStep(draft.data ?? null)
      : 'person';
  const idx = stepIndex(current);
  const go = (step: OnboardingStepId, id: string | null = draftId) =>
    router.replace(`/hr/employees/onboard?${id ? `draft=${id}&` : ''}step=${step}`, {
      scroll: false,
    });
  const move = (delta: number) => {
    setPassed((p) => new Set(p).add(current));
    go(ONBOARDING_STEPS[Math.min(ONBOARDING_STEPS.length - 1, Math.max(0, idx + delta))]!.id);
  };
  const nav = { next: () => move(1), back: () => move(-1) };

  const loading = draftId && (user.isPending || draft.isPending);
  const gone = draftId
    ? draftGone(draft.error instanceof ApiError && draft.error.isNotFound, !!user.data)
    : null;
  const broken = draftId && !gone && (user.isError || draft.isError);

  return (
    <PageBody>
      <div className="mx-auto w-full max-w-4xl space-y-4">
        <div>
          <p className="text-muted-foreground mb-3 text-xs">
            <Link href="/hr/employees" className="text-primary">
              Employees
            </Link>{' '}
            › Onboarding
          </p>
          <PageHeader
            title={user.data ? `Onboarding ${user.data.name}` : 'Add an employee'}
            description="Step by step. Each step is saved, so you can stop and come back; they go live only at the end."
          />
        </div>

        {!draftId && (drafts.data?.length ?? 0) > 0 && (
          <section className="bg-card space-y-2 rounded-xl border p-4">
            <h2 className="text-sm font-semibold">Unfinished ({drafts.data!.length})</h2>
            <ul className="divide-y text-sm">
              {drafts.data!.map((d) => (
                <li key={d.userId} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{d.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {d.phone} · started {formatDate(d.createdAt)} ·{' '}
                      {d.missing.length
                        ? `${d.missing.length} thing${d.missing.length === 1 ? '' : 's'} left`
                        : 'ready to finish'}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/hr/employees/onboard?draft=${d.userId}`}>Continue</Link>
                  </Button>
                  <ConfirmButton
                    title={`Throw away ${d.name}?`}
                    description="Everything saved for them is deleted. This cannot be undone."
                    confirmLabel="Discard"
                    onConfirm={() =>
                      discard.mutate(d.userId, { onSuccess: () => toast.success('Draft removed') })
                    }
                  >
                    <Button size="icon" variant="ghost" aria-label={`Discard ${d.name}`}>
                      <Trash2 />
                    </Button>
                  </ConfirmButton>
                </li>
              ))}
            </ul>
          </section>
        )}

        <Stepper
          variant="tabs"
          steps={ONBOARDING_STEPS.map((s) => ({
            id: s.id,
            label: s.label,
            state: stepStates(draft.data ?? null, current, passed)[s.id],
          }))}
          onPick={(id) =>
            draftId || id === 'person'
              ? go(id as OnboardingStepId)
              : toast.message('Start with the person’s name and number.')
          }
        />

        <div className="bg-card rounded-[10px] border p-5">
          <h2 className="text-base font-semibold">
            {idx + 1}. {ONBOARDING_STEPS[idx]!.label}
          </h2>
          <p className="text-muted-foreground mt-0.5 mb-4 text-sm">{STEP_SUBTITLE[current]}</p>
          {gone ? (
            <div className="space-y-3 py-4 text-center">
              <p className="font-medium">
                {gone === 'onboarded'
                  ? `${user.data?.name ?? 'This person'} is already onboarded.`
                  : 'This draft was removed.'}
              </p>
              <div className="flex justify-center gap-2">
                {gone === 'onboarded' && draftId && (
                  <Button asChild>
                    <Link href={`/hr/employees/${draftId}`}>Open profile</Link>
                  </Button>
                )}
                <Button asChild variant="outline">
                  <Link href="/hr/employees/onboard">
                    {gone === 'onboarded' ? 'Add another employee' : 'Start a new one'}
                  </Link>
                </Button>
              </div>
            </div>
          ) : loading ? (
            <Skeleton className="h-64 w-full" />
          ) : broken ? (
            <ErrorState
              error={user.error ?? draft.error}
              onRetry={() => void Promise.all([user.refetch(), draft.refetch()])}
            />
          ) : current === 'person' ? (
            <StepPerson user={user.data ?? null} onSaved={(id) => go('education', id)} />
          ) : !draftId || !user.data || !draft.data ? null : current === 'documents' ? (
            <StepDocuments userId={draftId} {...nav} />
          ) : current === 'education' ? (
            <StepEducation userId={draftId} {...nav} />
          ) : current === 'job' ? (
            <StepJob user={user.data} userId={draftId} {...nav} />
          ) : current === 'pay' ? (
            <StepPay user={user.data} userId={draftId} {...nav} />
          ) : (
            <StepFinish
              user={user.data}
              userId={draftId}
              draft={draft.data}
              go={(s) => go(s)}
              onLive={() => router.push(`/hr/employees/${draftId}`)}
              {...nav}
            />
          )}
        </div>
      </div>
    </PageBody>
  );
}
