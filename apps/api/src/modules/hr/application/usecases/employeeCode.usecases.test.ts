import { describe, expect, it } from 'vitest';
import type { EmployeeCodeConfigDto } from '@vastu/contracts';
import { EmployeeCodeUseCases } from './employeeCode.usecases.js';

function setup(codes: Array<string | null>) {
  let saved: EmployeeCodeConfigDto | null = null;
  const config = { get: async () => saved, save: async (c: EmployeeCodeConfigDto) => void (saved = c) };
  const profiles = { all: async () => codes.map((employeeCode) => ({ employeeCode })) } as never;
  return new EmployeeCodeUseCases(config, profiles);
}

describe('EmployeeCodeUseCases', () => {
  it('suggests VK001 by default, then counts on from what is used (drafts included)', async () => {
    expect(await setup([]).next()).toEqual({ code: 'VK001' });
    expect(await setup(['VK001', 'VK002', null]).next()).toEqual({ code: 'VK003' });
  });
  it('follows the saved prefix and width', async () => {
    const uc = setup(['VK004', 'AB007']);
    expect(await uc.get()).toEqual({ prefix: 'VK', width: 3 });
    await uc.save({ prefix: 'AB', width: 4 });
    expect(await uc.next()).toEqual({ code: 'AB0008' });
  });
});
