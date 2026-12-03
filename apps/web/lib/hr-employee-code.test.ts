import { describe, expect, it } from 'vitest';
import { exampleCodes } from './hr-employee-code';

describe('exampleCodes', () => {
  it('shows the first codes of a format', () => {
    expect(exampleCodes({ prefix: 'VK', width: 3 }, 3)).toEqual(['VK001', 'VK002', 'VK003']);
    expect(exampleCodes({ prefix: 'E', width: 1 }, 2)).toEqual(['E1', 'E2']);
  });
});
