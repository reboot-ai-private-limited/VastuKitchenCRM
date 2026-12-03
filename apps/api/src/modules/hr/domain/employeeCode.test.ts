import { describe, expect, it } from 'vitest';
import { formatEmployeeCode, nextEmployeeCode } from './employeeCode.js';

const cfg = { prefix: 'VK', width: 3 };

describe('next employee code', () => {
  it('starts at 001 and counts on from the highest', () => {
    expect(nextEmployeeCode(cfg, [])).toBe('VK001');
    expect(nextEmployeeCode(cfg, ['VK001', 'VK002', null])).toBe('VK003');
    expect(nextEmployeeCode(cfg, ['VK010', 'VK002'])).toBe('VK011');
  });
  it('ignores other prefixes and free text, and never refills a gap', () => {
    expect(nextEmployeeCode(cfg, ['AB050', 'VK-7', 'vk004', 'VK001'])).toBe('VK005');
    expect(nextEmployeeCode(cfg, ['VK001', 'VK009'])).toBe('VK010');
  });
  it('pads to the width and grows past it', () => {
    expect(formatEmployeeCode({ prefix: 'E', width: 2 }, 7)).toBe('E07');
    expect(nextEmployeeCode({ prefix: 'E', width: 2 }, ['E99'])).toBe('E100');
  });
});
