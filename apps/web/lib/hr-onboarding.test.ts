import { describe, expect, it } from 'vitest';
import {
  fileFormat,
  draftGone,
  firstOpenStep,
  generatePassword,
  ONBOARDING_STEPS,
  stepIndex,
  stepStates,
} from './hr-onboarding';

describe('onboarding steps', () => {
  it('has six steps in order', () => {
    expect(ONBOARDING_STEPS.map((s) => s.id)).toEqual([
      'person',
      'education',
      'job',
      'documents',
      'pay',
      'finish',
    ]);
    expect(stepIndex('pay')).toBe(4);
    expect(stepIndex('nope')).toBe(0);
  });

  it('opens at the first step that still needs something', () => {
    expect(firstOpenStep(null)).toBe('person');
    expect(firstOpenStep({ jobDone: false, payDone: false })).toBe('job');
    expect(firstOpenStep({ jobDone: true, payDone: false })).toBe('pay');
    expect(firstOpenStep({ jobDone: true, payDone: true })).toBe('finish');
  });

  it('marks steps done from the data, and optional ones once passed', () => {
    const s = stepStates(
      { jobDone: true, payDone: false, canLogin: false },
      'pay',
      new Set(['documents']),
    );
    expect(s).toEqual({
      person: 'done',
      documents: 'done',
      job: 'done',
      education: 'todo',
      pay: 'current',
      finish: 'todo',
    });
    expect(stepStates(null, 'person', new Set()).person).toBe('current');
  });
});

describe('helpers', () => {
  it('makes a readable password of at least 8 characters', () => {
    const p = generatePassword(() => 0);
    expect(p).toBe('maple-maple-1000');
    expect(generatePassword().length).toBeGreaterThanOrEqual(8);
  });
  it('reads a file extension', () => {
    expect(fileFormat('Aadhaar.JPG')).toBe('jpg');
    expect(fileFormat('scan')).toBe('');
  });
});

describe('a draft that is not found', () => {
  it('says whether they are already live or the draft was removed', () => {
    expect(draftGone(true, true)).toBe('onboarded');
    expect(draftGone(true, false)).toBe('removed');
    expect(draftGone(false, true)).toBeNull();
  });
});
