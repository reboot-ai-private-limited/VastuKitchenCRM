import { describe, expect, it } from 'vitest';
import { customerSlug, sequenceLetters } from './proposal.entity.js';

describe('proposal numbers', () => {
  it('letters run A to Z, then ZA to ZZ, then ZZA', () => {
    expect([1, 2, 26, 27, 28, 52, 53].map(sequenceLetters)).toEqual([
      'A', 'B', 'Z', 'ZA', 'ZB', 'ZZ', 'ZZA',
    ]);
  });

  it('keeps letters and digits of the name, and has a fallback', () => {
    expect(customerSlug('Mr. Rahul Sharma-2')).toBe('MRRAHULSHARMA2');
    expect(customerSlug('রাহুল')).toBe('CUSTOMER');
  });
});
