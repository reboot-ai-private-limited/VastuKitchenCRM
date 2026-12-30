'use client';

import { useState, type ReactNode } from 'react';
import type { UpdateEmployeeProfileBodyDto } from '@vastu/contracts';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import { Field } from './field';
import { OvertimeField, overtimeBodyOf, overtimeDraftOf, type OvertimeDraft } from './overtime-field';
import { FormSection, useProfileSave } from './step-kit';

export interface BankDraft {
  /** The "Bank & compliance" section, to place in the form. */
  node: ReactNode;
  /** Saves it; true when it went through (or there was nothing to save yet). */
  save: (extra?: UpdateEmployeeProfileBodyDto) => Promise<boolean>;
  banner: string | null;
}

const UPPER = new Set(['pan', 'bankIfsc']);

/** Bank account and statutory numbers (prototype 4.2.5), kept with the salary so one button saves both. */
export function useBankDraft(userId: string, worker = false): BankDraft {
  const profile = useEmployeeProfile(userId);
  const { save, errors, banner } = useProfileSave(userId);
  const p = (profile.data as Record<string, unknown> | undefined) ?? {};
  const [typed, setTyped] = useState<Record<string, string>>({});
  const val = (k: string) => typed[k] ?? String(p[k] ?? '');
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setTyped((t) => ({ ...t, [k]: UPPER.has(k) ? e.target.value.toUpperCase() : e.target.value }));
  const pf = typed['pfMember'] ?? String(p['pfMember'] ?? '');
  const [otEdit, setOtEdit] = useState<OvertimeDraft | null>(null);
  const saved = overtimeDraftOf(profile.data?.overtime);
  const ot = otEdit ?? (worker ? { ...saved, type: 'CUSTOM' as const } : saved);
  const [otError, setOtError] = useState<string | undefined>();

  const field = (k: string, label: string, ph = '') => (
    <Field key={k} id={`bk-${k}`} label={label} error={errors[k]}>
      <Input id={`bk-${k}`} placeholder={ph} className={UPPER.has(k) ? 'uppercase' : undefined} value={val(k)} onChange={set(k)} />
    </Field>
  );

  const node = (
    <>
      <FormSection title="Bank & compliance" note="optional; for paying salary and statutory filings">
        {field('bankAccountName', 'Bank account holder')}
        {field('bankAccountNumber', 'Account number')}
        {field('bankIfsc', 'IFSC', 'HDFC0001234')}
        {field('pan', 'PAN', 'ABCDE1234F')}
        <Field id="bk-pf" label="Existing PF membership">
          <Select value={pf || 'none'} onValueChange={(v) => setTyped((t) => ({ ...t, pfMember: v === 'none' ? '' : v }))}>
            <SelectTrigger id="bk-pf" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not sure</SelectItem>
              <SelectItem value="YES">Yes (has a UAN)</SelectItem>
              <SelectItem value="NO">No, first job</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {field('uan', 'UAN', '12 digits')}
        {field('esiNumber', 'ESIC IP number', '10 or 17 digits')}
        <Field id="bk-stat" label="Statutory applicability">
          <p className="text-muted-foreground bg-secondary flex min-h-9 items-center rounded-md px-3 text-xs">
            EPF, ESI, professional tax and TDS follow the salary template and the company rules.
          </p>
        </Field>
      </FormSection>
      <FormSection title="Overtime" note={worker ? 'Enter the hourly rate for this worker' : 'company rate, a rate for this person, or not paid'}>
        <OvertimeField worker={worker} value={ot} onChange={setOtEdit} error={otError} idPrefix="bk-ot" />
      </FormSection>
    </>
  );

  async function saveAll(extra?: UpdateEmployeeProfileBodyDto): Promise<boolean> {
    const body: Record<string, unknown> = { ...extra, pfMember: pf || null };
    for (const k of ['bankAccountName', 'bankAccountNumber', 'bankIfsc', 'pan', 'uan', 'esiNumber']) body[k] = val(k).trim() || null;
    const o = overtimeBodyOf(ot);
    if ('error' in o) {
      setOtError(o.error);
      return false;
    }
    setOtError(undefined);
    body['overtime'] = o.value;
    return save(body as UpdateEmployeeProfileBodyDto);
  }
  return { node, save: saveAll, banner };
}
