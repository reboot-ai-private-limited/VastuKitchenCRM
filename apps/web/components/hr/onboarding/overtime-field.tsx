'use client';

import type { EmployeeOvertimeDto } from '@vastu/contracts';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { OVERTIME_GRACES, OVERTIME_STEPS } from '@/lib/hr-settings';
import { Field } from './field';

/** What the form holds: the kind, and the typed rate (only used for a custom one). */
export interface OvertimeDraft {
  type: EmployeeOvertimeDto['type'];
  rate: string;
  /** '' = the company's. */
  grace: string;
  step: string;
}

export const overtimeDraftOf = (o: EmployeeOvertimeDto | undefined): OvertimeDraft => ({
  type: o?.type ?? 'COMPANY',
  rate: o?.ratePerHour !== undefined ? String(o.ratePerHour) : '',
  grace: o?.graceMinutes !== undefined ? String(o.graceMinutes) : '',
  step: o?.stepMinutes !== undefined ? String(o.stepMinutes) : '',
});

/** The body to save, or an error line when a custom rate is not a whole number of rupees. */
export function overtimeBodyOf(d: OvertimeDraft): { value: EmployeeOvertimeDto } | { error: string } {
  if (d.type !== 'CUSTOM') return { value: { type: d.type } };
  const n = Number(d.rate.trim());
  if (!d.rate.trim() || !Number.isInteger(n) || n < 1) return { error: 'Enter the overtime rate as whole rupees an hour.' };
  return {
    value: {
      type: 'CUSTOM',
      ratePerHour: n,
      ...(d.grace !== '' ? { graceMinutes: Number(d.grace) } : {}),
      ...(d.step !== '' ? { stepMinutes: Number(d.step) } : {}),
    },
  };
}

export const overtimeText = (o: EmployeeOvertimeDto | undefined): string =>
  o?.type === 'NONE' ? 'Not paid' : o?.type === 'CUSTOM' && o.ratePerHour ? `Custom: ₹${o.ratePerHour} an hour` : 'Company rate';

/** Overtime for one person: the company rate, their own ₹ an hour, or not paid. */
export function OvertimeField({
  value,
  onChange,
  error,
  worker = false,
  idPrefix = 'ot',
}: {
  value: OvertimeDraft;
  onChange: (v: OvertimeDraft) => void;
  error?: string | undefined;
  worker?: boolean;
  idPrefix?: string;
}) {
  return (
    <>
      {!worker && <Field id={`${idPrefix}-type`} label="Overtime">
        <Select value={value.type} onValueChange={(v) => onChange({ ...value, type: v as OvertimeDraft['type'] })}>
          <SelectTrigger id={`${idPrefix}-type`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="COMPANY">Company rate</SelectItem>
            <SelectItem value="CUSTOM">Custom rate (₹ an hour)</SelectItem>
            <SelectItem value="NONE">Not paid</SelectItem>
          </SelectContent>
        </Select>
      </Field>}
      {value.type === 'CUSTOM' && (
        <Field id={`${idPrefix}-rate`} label="Overtime pay per hour (₹)" error={error}>
          <Input
            id={`${idPrefix}-rate`}
            inputMode="numeric"
            className="tabular"
            value={value.rate}
            onChange={(e) => onChange({ ...value, rate: e.target.value })}
          />
        </Field>
      )}
      {value.type === 'CUSTOM' && (
        <>
          <Field id={`${idPrefix}-grace`} label="Ignore the first">
            <Select value={value.grace || 'company'} onValueChange={(v) => onChange({ ...value, grace: v === 'company' ? '' : v })}>
              <SelectTrigger id={`${idPrefix}-grace`} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="company">Same as the company</SelectItem>
                {OVERTIME_GRACES.map((g) => (
                  <SelectItem key={g} value={String(g)}>{g === 0 ? 'Nothing: count every minute' : `${g} minutes of overtime`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id={`${idPrefix}-step`} label="Count overtime">
            <Select value={value.step || 'company'} onValueChange={(v) => onChange({ ...value, step: v === 'company' ? '' : v })}>
              <SelectTrigger id={`${idPrefix}-step`} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="company">Same as the company</SelectItem>
                {OVERTIME_STEPS.map((s) => (
                  <SelectItem key={s.value} value={String(s.value)}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </>
      )}
    </>
  );
}
