import type { HrPolicyPayload, HrPolicyType } from '@vastu/contracts';
import { checkPtSlabs, INDIA_STATUTORY_DEFAULTS } from '../engine/index.js';

/**
 * Every HR policy type: its words, its default and its extra rules beyond the Zod shape.
 * Adding a type = a schema in contracts (`HR_POLICY_PAYLOAD_SCHEMAS`) and an entry here; the
 * HR Settings API and screen pick it up.
 */
export interface HrPolicyDefinition<T extends HrPolicyType> {
  label: string;
  description: string;
  highImpact: boolean;
  default: HrPolicyPayload<T>;
  /** What is wrong with a payload that passed its schema, or null. */
  check?: (payload: HrPolicyPayload<T>) => string | null;
}

export type HrPolicyRegistry = { [T in HrPolicyType]: HrPolicyDefinition<T> };

export const HR_POLICIES: HrPolicyRegistry = {
  'statutory.in': {
    label: 'Statutory values (India)',
    description:
      'EPF and ESI rates and wage ceilings, professional tax slabs by state, and the Code on Wages share. Salaries already set keep their figures until their CTC is re-applied.',
    highImpact: true,
    default: INDIA_STATUTORY_DEFAULTS as HrPolicyPayload<'statutory.in'>,
    check: (p) => {
      if (p.epf.epsRate > p.epf.employerRate) return 'The EPS share cannot be more than the employer EPF rate';
      if (!p.pt['DEFAULT']) return 'Keep a DEFAULT professional tax rule (it can have no slabs)';
      for (const [state, rule] of Object.entries(p.pt)) {
        const wrong = checkPtSlabs(rule.slabs);
        if (wrong) return `Professional tax (${state}): ${wrong}`;
      }
      return null;
    },
  },
  probation: {
    label: 'Probation and notice',
    description:
      'How long probation lasts from the joining date, and the notice period on probation and after confirmation. A person can have their own probation end date.',
    highImpact: false,
    default: { months: 6, noticeDaysOnProbation: 15, noticeDaysConfirmed: 30 },
  },
  payCycle: {
    label: 'Pay cycle',
    description:
      'What a day of pay is worked out from when a month is prorated (joiners, leavers, unpaid days), and the day salaries are paid.',
    highImpact: true,
    // Working days matches how the salary sheet has always prorated.
    default: { prorationBasis: 'WORKING_DAYS', payDay: 7 },
  },
};
