import type { OnboardingDraftDto } from '@vastu/contracts';

/** The six steps of onboarding, in order. */
export const ONBOARDING_STEPS = [
  { id: 'person', label: 'Personal & address' },
  { id: 'job', label: 'Employment' },
  { id: 'rules', label: 'Time & leave' },
  { id: 'documents', label: 'Documents' },
  { id: 'pay', label: 'Salary & bank' },
  { id: 'finish', label: 'Review & activate' },
] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number]['id'];

export const stepIndex = (id: string | null | undefined): number =>
  Math.max(
    0,
    ONBOARDING_STEPS.findIndex((s) => s.id === id),
  );

export type StepState = 'done' | 'current' | 'todo';

/**
 * Which steps are done, worked out from what the draft already has. Person is done once the
 * draft exists; documents and rules are optional, so they count as done once passed.
 */
export function stepStates(
  draft: Pick<OnboardingDraftDto, 'jobDone' | 'payDone' | 'canLogin'> | null,
  current: OnboardingStepId,
  passed: ReadonlySet<OnboardingStepId>,
): Record<OnboardingStepId, StepState> {
  const done: Record<OnboardingStepId, boolean> = {
    person: draft !== null,
    documents: passed.has('documents'),
    job: !!draft?.jobDone,
    rules: passed.has('rules'),
    pay: !!draft?.payDone,
    finish: false,
  };
  return Object.fromEntries(
    ONBOARDING_STEPS.map((s) => [
      s.id,
      s.id === current ? 'current' : done[s.id] ? 'done' : 'todo',
    ]),
  ) as Record<OnboardingStepId, StepState>;
}

/** The first step that still has something required to do, or the last one. */
export function firstOpenStep(
  draft: Pick<OnboardingDraftDto, 'jobDone' | 'payDone'> | null,
): OnboardingStepId {
  if (!draft) return 'person';
  if (!draft.jobDone) return 'job';
  if (!draft.payDone) return 'pay';
  return 'finish';
}

const WORDS = [
  'maple',
  'river',
  'cedar',
  'lotus',
  'amber',
  'coral',
  'tiger',
  'basil',
  'ember',
  'pearl',
  'delta',
  'falcon',
];

/** A password HR can read out: two words and four digits, e.g. "cedar-lotus-4821" (16 characters). */
export function generatePassword(
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): string {
  const w = () => WORDS[random(WORDS.length)]!;
  const digits = String(1000 + random(9000));
  return `${w()}-${w()}-${digits}`;
}

/** The file's extension in lower case ("Aadhaar.JPG" → "jpg"), or ''. */
export const fileFormat = (name: string): string =>
  name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
