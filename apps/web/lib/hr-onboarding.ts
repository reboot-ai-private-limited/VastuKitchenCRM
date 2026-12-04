import type { OnboardingDraftDto } from '@vastu/contracts';

/** The six steps of onboarding, in order. */
export const ONBOARDING_STEPS = [
  { id: 'person', label: 'Personal & address' },
  { id: 'education', label: 'Education & experience' },
  { id: 'job', label: 'Employment & policy' },
  { id: 'documents', label: 'Documents' },
  { id: 'pay', label: 'Salary & bank' },
  { id: 'finish', label: 'Review & activate' },
] as const;
/** A draft that is not found: they are already a live employee, or the draft was thrown away. */
export function draftGone(notFound: boolean, personExists: boolean): 'onboarded' | 'removed' | null {
  if (!notFound) return null;
  return personExists ? 'onboarded' : 'removed';
}

/** The line under each step's title. */
export const STEP_SUBTITLE: Record<string, string> = {
  person: 'Start with essential contact details.',
  education: 'Optional for roles where not required.',
  job: 'Choose employment type and inherit a preset.',
  documents: 'Upload applicable documents; skip optional items.',
  pay: 'Select a preset or agreed contractual rate.',
  finish: 'Check mandatory fields before activation.',
};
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
    education: passed.has('education'),
    documents: passed.has('documents'),
    job: !!draft?.jobDone,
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
