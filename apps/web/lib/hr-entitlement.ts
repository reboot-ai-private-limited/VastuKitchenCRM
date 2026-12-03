import type { LeaveEntitlementPolicyDto, LeaveTypeDto } from '@vastu/contracts';

/** Pure helpers behind the "leave by designation" table (tested in hr-entitlement.test.ts). */

export type EntOverride = LeaveEntitlementPolicyDto['overrides'][number];
type TypeBase = Pick<LeaveTypeDto, 'code' | 'accrualDays'>;

export interface Cell {
  eligible: boolean;
  /** Days a month or a year, whichever the leave type accrues. */
  days: number;
  /** Carry-over, probation or years-of-service settings differ from the leave type's own. */
  extras: boolean;
}

/** What one leave type gives under a set of overrides (null = no rule: the leave type's own). */
export function cellOf(type: TypeBase, overrides: EntOverride[] | null): Cell {
  const o = overrides?.find((x) => x.typeCode === type.code);
  return {
    eligible: o?.eligible !== false,
    days: o?.accrualDays ?? type.accrualDays,
    extras:
      !!o &&
      (o.carryForwardMax !== undefined ||
        o.usableOnProbation !== undefined ||
        !!o.tenureBonus?.length),
  };
}

/**
 * The overrides of a designation's rule after editing one leave type. A rule replaces the
 * company's, so the first edit starts from a copy of the company's. `entry` null = back to what
 * the company has for that type.
 */
export function withCell(
  row: EntOverride[] | null,
  company: EntOverride[],
  code: string,
  entry: EntOverride | null,
): EntOverride[] {
  const base = structuredClone(row ?? company);
  const rest = base.filter((o) => o.typeCode !== code);
  const next = entry ?? structuredClone(company.find((o) => o.typeCode === code) ?? null);
  return next ? [...rest, next].sort((a, b) => a.typeCode.localeCompare(b.typeCode)) : rest;
}

/** "12", "12.5", "—" when the type is not for them. */
export const cellText = (c: Cell): string => (c.eligible ? String(+c.days.toFixed(2)) : '—');
