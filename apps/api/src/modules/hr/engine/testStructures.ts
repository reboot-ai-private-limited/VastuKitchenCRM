import type { ComponentDef } from './types.js';

/**
 * Fixed salary structures the tests compute against. They are not offered to users (see
 * presets.ts); keeping them here means the engine's expected figures do not move when the
 * starting templates are reworded.
 */
const EPF: ComponentDef = { code: 'EPF', name: 'EPF Contribution', kind: 'DEDUCTION', calc: { type: 'STATUTORY', handler: 'EPF', base: ['BASIC', 'FDA'] } };
const ESI: ComponentDef = { code: 'ESI', name: 'ESI Contribution', kind: 'DEDUCTION', calc: { type: 'STATUTORY', handler: 'ESI' } };
const PTAX: ComponentDef = { code: 'PTAX', name: 'Professional Tax', kind: 'DEDUCTION', calc: { type: 'STATUTORY', handler: 'PTAX' } };

export const TEST_STRUCTURES: Record<string, ComponentDef[]> = {
  'basic-30': [
      { code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 30, of: ['CTC'] }, countsAsWages: true },
      { code: 'FDA', name: 'FDA', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 10, of: ['BASIC'] }, countsAsWages: true },
      { code: 'HRA', name: 'House Rent Allowance', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 66.36, of: ['BASIC'] } },
      { code: 'CONVEYANCE', name: 'Conveyance Allowance', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 42.56, of: ['BASIC'] } },
      { code: 'MEDICAL', name: 'Medical allowance', kind: 'EARNING', calc: { type: 'FIXED', amount: 0, per: 'YEAR' } },
      { code: 'OTHER', name: 'Other allowance', kind: 'EARNING', calc: { type: 'BALANCE' } },
      EPF,
      ESI,
      PTAX,
    ],
  'labour-code-50': [
      { code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 50, of: ['CTC'] }, countsAsWages: true },
      { code: 'HRA', name: 'House Rent Allowance', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 40, of: ['BASIC'] } },
      { code: 'SPECIAL', name: 'Special allowance', kind: 'EARNING', calc: { type: 'BALANCE' } },
      { ...EPF, calc: { type: 'STATUTORY', handler: 'EPF', base: ['BASIC'] } },
      ESI,
      PTAX,
      { code: 'EPF_ER', name: 'Employer EPF', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'EPF_EMPLOYER', base: ['BASIC'] } },
      { code: 'ESI_ER', name: 'Employer ESI', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'ESI_EMPLOYER' } },
    ],
  simple: [{ code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'BALANCE' }, countsAsWages: true }],
};
