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
    id: 'simple',
    name: 'Simple: all Basic',
    description: 'The whole CTC is Basic, with no deductions. For a small team that just wants a monthly salary; add EPF, ESI or tax later by moving to another template.',
    components: [{ code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'BALANCE' }, countsAsWages: true }],
  },
  {
    id: 'basic-30',
    name: 'Basic 30% of CTC, rest as allowance',
    description:
      'Basic 30% of CTC, FDA 10% of Basic, HRA and conveyance as shares of Basic, the rest as other allowance. EPF, ESI and professional tax deducted; employer contributions outside CTC.',
    components: [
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
  },
  {
    id: 'labour-code-50',
    name: 'Labour-code friendly (Basic 50%)',
    description:
      'Basic 50% of CTC so wages meet the Code on Wages share, HRA 40% of Basic, the rest as special allowance. Employer EPF and ESI inside CTC.',
    components: [
      { code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 50, of: ['CTC'] }, countsAsWages: true },
      { code: 'HRA', name: 'House Rent Allowance', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 40, of: ['BASIC'] } },
      { code: 'SPECIAL', name: 'Special allowance', kind: 'EARNING', calc: { type: 'BALANCE' } },
      { ...EPF, calc: { type: 'STATUTORY', handler: 'EPF', base: ['BASIC'] } },
      ESI,
      PTAX,
      { code: 'EPF_ER', name: 'Employer EPF', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'EPF_EMPLOYER', base: ['BASIC'] } },
      { code: 'ESI_ER', name: 'Employer ESI', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'ESI_EMPLOYER' } },
    ],
  },
  {
    id: 'contractual',
    name: 'Contractual (no statutory)',
    description: 'One consolidated amount, no EPF, ESI or professional tax. For contractual staff paid a flat monthly or daily amount.',
    components: [{ code: 'CONSOLIDATED', name: 'Consolidated pay', kind: 'EARNING', calc: { type: 'BALANCE' } }],
  },
];
