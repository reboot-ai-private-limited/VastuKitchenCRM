import { describe, expect, it } from 'vitest';
import {
  checkPtSlabs,
  compileFormula,
  computeStructure,
  FormulaError,
  INDIA_STATUTORY_DEFAULTS as IN,
  professionalTax,
  StructureError,
  validateStructure,
  type ComponentDef,
} from './index.js';
import { TEST_STRUCTURES } from './testStructures.js';

const preset = (id: string): ComponentDef[] => TEST_STRUCTURES[id]!;
const line = (r: ReturnType<typeof computeStructure>, code: string): number =>
  r.lines.find((l) => l.code === code)!.monthly / 100;

describe('formula', () => {
  it('evaluates arithmetic, percentages, functions and conditions', () => {
    const v = { BASIC: 10000, GROSS: 20000 };
    expect(compileFormula('BASIC * 12%').evaluate(v)).toBeCloseTo(1200);
    expect(compileFormula('min(BASIC, 15000) * 0.12').evaluate(v)).toBeCloseTo(1200);
    expect(compileFormula('if(GROSS <= 21000, GROSS * 0.75%, 0)').evaluate(v)).toBeCloseTo(150);
    expect(compileFormula('-(BASIC - 2 * 3) + 1').evaluate(v)).toBe(-9993);
    expect(compileFormula('GROSS > 1 and not (BASIC > 50000)').evaluate(v)).toBe(1);
    expect(compileFormula('1_00_000 / 4').evaluate({})).toBe(25000);
  });

  it('lists the names it reads', () => {
    expect(compileFormula('max(BASIC + FDA, CTC * 0.5)').names.sort()).toEqual(['BASIC', 'CTC', 'FDA']);
  });

  it('rejects unsafe or broken input with readable errors', () => {
    expect(() => compileFormula('process.exit()')).toThrow(FormulaError);
    expect(() => compileFormula('BASIC +')).toThrow('ends too early');
    expect(() => compileFormula('foo(1)')).toThrow('Unknown function');
    expect(() => compileFormula('BASIC; 1')).toThrow('Unexpected ";"');
    expect(() => compileFormula('X / 0').evaluate({ X: 1 })).toThrow('Division by zero');
    expect(() => compileFormula('Y').evaluate({})).toThrow('Unknown name "Y"');
  });
});

describe('salary structure: Basic 30% preset (the screen in the brief)', () => {
  it('₹3,00,000 CTC: above ESI ceiling', () => {
    const r = computeStructure({ ctcAnnual: 300000, components: preset('basic-30'), statutory: IN });
    expect(line(r, 'BASIC')).toBe(7500);
    expect(line(r, 'FDA')).toBe(750);
    expect(line(r, 'HRA')).toBe(4977);
    expect(line(r, 'CONVEYANCE')).toBe(3192);
    expect(line(r, 'MEDICAL')).toBe(0);
    expect(line(r, 'OTHER')).toBe(8581);
    expect(line(r, 'EPF')).toBe(990);
    expect(line(r, 'ESI')).toBe(0);
    expect(line(r, 'PTAX')).toBe(150);
    expect(r.monthly.gross).toBe(2_500_000);
    expect(r.monthly.ctc).toBe(2_500_000);
    expect(r.monthly.net).toBe(2_386_000);
    expect(r.annual.ctc).toBe(30_000_000);
    expect(r.warnings.map((w) => w.code)).toEqual(['WAGES_BELOW_SHARE']);
  });

  it('₹2,40,000 CTC: within ESI ceiling, rounding absorbed by the balance', () => {
    const r = computeStructure({ ctcAnnual: 240000, components: preset('basic-30'), statutory: IN });
    expect(line(r, 'HRA')).toBe(3982);
    expect(line(r, 'CONVEYANCE')).toBe(2554);
    expect(line(r, 'OTHER')).toBe(6864);
    expect(line(r, 'EPF')).toBe(792);
    expect(line(r, 'ESI')).toBe(150);
    expect(r.monthly.ctc).toBe(2_000_000);
  });

  it('every line explains itself', () => {
    const r = computeStructure({ ctcAnnual: 300000, components: preset('basic-30'), statutory: IN });
    expect(r.lines.find((l) => l.code === 'HRA')!.explain).toContain('66.36% of BASIC');
    expect(r.lines.find((l) => l.code === 'ESI')!.explain).toContain('above the ₹21,000 ceiling');
  });
});

describe('salary structure: round to a step', () => {
  it('rounds a part to the nearest ₹5 and the balance absorbs the difference', () => {
    const comps = preset('basic-30').map((c) => (c.code === 'HRA' ? { ...c, roundTo: 5 as const } : c));
    const r = computeStructure({ ctcAnnual: 300000, components: comps, statutory: IN });
    expect(line(r, 'HRA') % 5).toBe(0);
    expect(r.monthly.ctc).toBe(2_500_000);
  });
  it('keeps rupee rounding when no step is set, and still reads the old rule', () => {
    const base = computeStructure({ ctcAnnual: 300000, components: preset('basic-30'), statutory: IN });
    expect(line(base, 'HRA')).toBe(4977);
    const up = preset('basic-30').map((c) => (c.code === 'HRA' ? { ...c, rounding: 'UP_RUPEE' as const } : c));
    expect(Number.isInteger(line(computeStructure({ ctcAnnual: 300000, components: up, statutory: IN }), 'HRA'))).toBe(true);
  });
});

describe('salary structure: employer contributions inside CTC', () => {
  it('caps EPF at the wage ceiling', () => {
    const r = computeStructure({ ctcAnnual: 600000, components: preset('labour-code-50'), statutory: IN });
    expect(line(r, 'EPF')).toBe(1800);
    expect(line(r, 'EPF_ER')).toBe(1800);
    expect(line(r, 'ESI_ER')).toBe(0);
    expect(line(r, 'SPECIAL')).toBe(13200);
    expect(r.monthly.ctc).toBe(5_000_000);
    expect(r.warnings).toEqual([]);
  });

  it('pays on the full base when the cap is off', () => {
    const r = computeStructure({
      ctcAnnual: 600000,
      components: preset('labour-code-50'),
      statutory: { ...IN, epf: { ...IN.epf, capAtCeiling: false } },
    });
    expect(line(r, 'EPF')).toBe(3000);
  });

  it('solves ESI employer ↔ gross ↔ balance', () => {
    const r = computeStructure({ ctcAnnual: 240000, components: preset('labour-code-50'), statutory: IN });
    expect(line(r, 'ESI_ER')).toBe(592);
    expect(line(r, 'SPECIAL')).toBe(4208);
    expect(r.monthly.gross).toBe(1_820_800);
    expect(line(r, 'ESI')).toBe(137);
    expect(r.monthly.ctc).toBe(2_000_000);
  });

  it('can force ESI coverage for the contribution period', () => {
    const r = computeStructure({
      ctcAnnual: 300000,
      components: preset('basic-30'),
      statutory: IN,
      context: { esiCovered: true },
    });
    expect(line(r, 'ESI')).toBe(188); // ceil(25000 × 0.75%)
  });
});

describe('salary structure: validation', () => {
  const basic: ComponentDef = { code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'PERCENT_OF', percent: 50, of: ['CTC'] } };

  it('rejects an earning that depends on GROSS', () => {
    expect(() =>
      validateStructure([basic, { code: 'HRA', name: 'HRA', kind: 'EARNING', calc: { type: 'FORMULA', expr: 'GROSS * 0.1' } }]),
    ).toThrow(/Circular formula: .*GROSS.*an earning cannot depend on GROSS/);
  });

  it('rejects unknown references, duplicates, reserved names and two balances', () => {
    expect(() => validateStructure([{ ...basic, calc: { type: 'PERCENT_OF', percent: 1, of: ['NOPE'] } }])).toThrow('"NOPE"');
    expect(() => validateStructure([basic, basic])).toThrow('used twice');
    expect(() => validateStructure([{ ...basic, code: 'GROSS' }])).toThrow('reserved');
    const bal: ComponentDef = { code: 'A', name: 'A', kind: 'EARNING', calc: { type: 'BALANCE' } };
    expect(() => validateStructure([bal, { ...bal, code: 'B' }])).toThrow('Only one');
  });

  it('rejects fixed parts above the CTC', () => {
    expect(() =>
      computeStructure({
        ctcAnnual: 120000,
        statutory: IN,
        components: [
          { code: 'FIX', name: 'Fixed', kind: 'EARNING', calc: { type: 'FIXED', amount: 12000, per: 'MONTH' } },
          { code: 'REST', name: 'Rest', kind: 'EARNING', calc: { type: 'BALANCE' } },
        ],
      }),
    ).toThrow(StructureError);
  });

  it('warns when nothing takes the rest of the CTC and the parts do not add up', () => {
    const r = computeStructure({ ctcAnnual: 120000, statutory: IN, components: [basic] });
    expect(r.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['NO_BALANCE', 'CTC_MISMATCH']));
  });

  it('honours conditions', () => {
    const r = computeStructure({
      ctcAnnual: 120000,
      statutory: IN,
      components: [
        basic,
        { code: 'BONUS', name: 'Bonus', kind: 'EARNING', calc: { type: 'FIXED', amount: 500, per: 'MONTH' }, condition: 'BASIC > 10000' },
        { code: 'REST', name: 'Rest', kind: 'EARNING', calc: { type: 'BALANCE' } },
      ],
    });
    expect(line(r, 'BONUS')).toBe(0);
    expect(line(r, 'REST')).toBe(5000);
  });
});

describe('professional tax', () => {
  const rule = IN.pt['DEFAULT']!;
  it('uses the slab boundaries', () => {
    expect(professionalTax(rule, 9999)).toBe(0);
    expect(professionalTax(rule, 10000)).toBe(110);
    expect(professionalTax(rule, 14999)).toBe(110);
    expect(professionalTax(rule, 15000)).toBe(130);
    expect(professionalTax(rule, 19999)).toBe(130);
    expect(professionalTax(rule, 20000)).toBe(150);
  });

  it('applies month overrides (Maharashtra February)', () => {
    const mh = { slabs: [{ from: 10001, to: null, amount: 200 }], monthOverrides: { 2: { fromGross: 10001, amount: 300 } } };
    expect(professionalTax(mh, 30000, 1)).toBe(200);
    expect(professionalTax(mh, 30000, 2)).toBe(300);
  });

  it('validates slabs', () => {
    expect(checkPtSlabs(rule.slabs)).toBeNull();
    expect(checkPtSlabs([{ from: 1, to: null, amount: 1 }, { from: 5, to: null, amount: 2 }])).toContain('only the last');
    expect(checkPtSlabs([{ from: 1, to: 10, amount: 1 }, { from: 12, to: null, amount: 2 }])).toContain('must start at ₹11');
  });
});

describe('labour welfare fund', () => {
  const lwf: ComponentDef[] = [
    { code: 'BASIC', name: 'Basic', kind: 'EARNING', calc: { type: 'BALANCE' } },
    { code: 'LWF', name: 'LWF', kind: 'DEDUCTION', calc: { type: 'STATUTORY', handler: 'LWF' } },
    { code: 'LWF_ER', name: 'LWF employer', kind: 'EMPLOYER_CONTRIBUTION', calc: { type: 'STATUTORY', handler: 'LWF_EMPLOYER' }, inCtc: false },
  ];
  const run = (state: string | undefined, month: number) =>
    computeStructure({ ctcAnnual: 240000, components: lwf, statutory: IN, context: { state, month } }).lines.map((l) => [l.code, l.monthly / 100]);
  it('only in its months, only where the state has it', () => {
    expect(run('WB', 6)).toEqual([['BASIC', 20000], ['LWF', 3], ['LWF_ER', 15]]);
    expect(run('WB', 7)).toEqual([['BASIC', 20000], ['LWF', 0], ['LWF_ER', 0]]);
    expect(run('MH', 6)).toEqual([['BASIC', 20000], ['LWF', 0], ['LWF_ER', 0]]);
  });
});

describe('the Simple preset', () => {
  it('pays the whole CTC as Basic with nothing taken', () => {
    const r = computeStructure({ ctcAnnual: 216000, components: preset('simple'), statutory: IN });
    expect(line(r, 'BASIC')).toBe(18000);
    expect(r.monthly.gross).toBe(1_800_000);
    expect(r.monthly.net).toBe(1_800_000);
    expect(r.monthly.ctc).toBe(1_800_000);
    expect(r.warnings).toEqual([]);
  });
});
