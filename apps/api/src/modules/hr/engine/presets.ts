import type { ComponentDef } from './types.js';

/**
 * Starting points for the setup wizard. An org picks one and edits it; nothing here is applied
 * without being copied into the org's own salary template first.
 */
export interface StructurePreset {
  id: string;
  name: string;
  description: string;
  components: ComponentDef[];
}

const EPF: ComponentDef = {
  code: 'EPF',
  name: 'EPF Contribution',
  kind: 'DEDUCTION',
  calc: { type: 'STATUTORY', handler: 'EPF', base: ['BASIC', 'FDA'] },
};
const ESI: ComponentDef = {
  code: 'ESI',
  name: 'ESI Contribution',
  kind: 'DEDUCTION',
  calc: { type: 'STATUTORY', handler: 'ESI' },
};
const PTAX: ComponentDef = {
  code: 'PTAX',
  name: 'Professional Tax',
  kind: 'DEDUCTION',
  calc: { type: 'STATUTORY', handler: 'PTAX' },
};

export const STRUCTURE_PRESETS: StructurePreset[] = [
  {
    id: 'staff-standard',
    name: 'Staff: Basic 50%, HRA, conveyance',
    description:
      'For staff on a normal salary. Basic is half the CTC, so wages meet the Code on Wages share and EPF needs no top-up. HRA is 40% of Basic, conveyance is ₹1,600 a month, and the rest is special allowance. EPF, ESI (while gross is within the ceiling) and professional tax are deducted; the employer\'s EPF and ESI are inside the CTC.',
    components: [
      { code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 50, of: ['CTC'] }, countsAsWages: true },
      { code: 'HRA', name: 'House Rent Allowance', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 40, of: ['BASIC'] } },
      { code: 'CONVEYANCE', name: 'Conveyance allowance', kind: 'EARNING', calc: { type: 'FIXED', amount: 1600, per: 'MONTH' } },
      { code: 'SPECIAL', name: 'Special allowance', kind: 'EARNING', calc: { type: 'BALANCE' } },
      { ...EPF, calc: { type: 'STATUTORY', handler: 'EPF', base: ['BASIC'] } },
      ESI,
      PTAX,
      { code: 'EPF_ER', name: 'Employer EPF', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'EPF_EMPLOYER', base: ['BASIC'] } },
      { code: 'ESI_ER', name: 'Employer ESI', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'ESI_EMPLOYER' } },
    ],
  },
  {
    id: 'staff-senior',
    name: 'Senior staff: Basic 50%, HRA 50%, medical',
    description:
      'For higher salaries (gross above the ESI ceiling, so no ESI). Basic is half the CTC, HRA is 50% of Basic, conveyance ₹1,600 and medical ₹1,250 a month, the rest special allowance. EPF on Basic (within its ceiling) and professional tax are deducted; the employer\'s EPF is inside the CTC. Amounts are rounded to the nearest ₹10.',
    components: [
      { code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 50, of: ['CTC'] }, countsAsWages: true, roundTo: 10 },
      { code: 'HRA', name: 'House Rent Allowance', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 50, of: ['BASIC'] }, roundTo: 10 },
      { code: 'CONVEYANCE', name: 'Conveyance allowance', kind: 'EARNING', calc: { type: 'FIXED', amount: 1600, per: 'MONTH' } },
      { code: 'MEDICAL', name: 'Medical allowance', kind: 'EARNING', calc: { type: 'FIXED', amount: 1250, per: 'MONTH' } },
      { code: 'SPECIAL', name: 'Special allowance', kind: 'EARNING', calc: { type: 'BALANCE' } },
      { ...EPF, calc: { type: 'STATUTORY', handler: 'EPF', base: ['BASIC'] } },
      PTAX,
      { code: 'EPF_ER', name: 'Employer EPF', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'EPF_EMPLOYER', base: ['BASIC'] } },
    ],
  },
  {
    id: 'contractual',
    name: 'Contractual: one flat amount',
    description: 'One consolidated amount, no EPF, ESI or professional tax. For contractual staff paid a flat monthly amount.',
    components: [{ code: 'CONSOLIDATED', name: 'Consolidated pay', kind: 'EARNING', calc: { type: 'BALANCE' } }],
  },
];
