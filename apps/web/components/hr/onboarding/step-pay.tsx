'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type {
  PayBasis,
  SalaryOverridesDto,
  SalaryPresetDto,
  SalaryTemplateDto,
  StateCode,
  UserDto,
} from '@vastu/contracts';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useUpdateEmployee } from '@/lib/api/hr';
import {
  useEmployeeSalary,
  useSalaryPresets,
  useSalaryPreview,
  useSalaryTemplates,
  useSaveSalaryTemplate,
  useSetEmployeeSalary,
} from '@/lib/api/hr-salary';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import { businessDate, formatDate, formatINR } from '@/lib/format';
import { parseCtc } from '@/lib/hr-salary';
import { BreakdownTable } from '../salary/breakdown-table';
import { ComponentDialog } from '../salary/component-dialog';
import { Field, type StepProps } from './field';
import { useBankDraft, type BankDraft } from './bank-compliance';
import { ErrorBanner, StepFooter } from './step-kit';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** Step 5: what they are paid. Salaried: a CTC on a template (Simple = all Basic); contractual: a rate. */
export function StepPay({ user, next, back }: StepProps & { user: UserDto }) {
  const bank = useBankDraft(user.id);
  return user.employmentType === 'CONTRACTUAL' ? (
    <ContractualPay user={user} next={next} back={back} userId={user.id} bank={bank} />
  ) : (
    <SalariedPay user={user} next={next} back={back} userId={user.id} bank={bank} />
  );
}

function ContractualPay({ user, next, back, bank }: StepProps & { user: UserDto; bank: BankDraft }) {
  const update = useUpdateEmployee(user.id);
  const [basis, setBasis] = useState<PayBasis>(user.payBasis ?? 'DAILY');
  const [amount, setAmount] = useState(
    String((basis === 'DAILY' ? user.dailyRate : user.fixedSalary) || ''),
  );
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount.replace(/,/g, ''));
    if (!Number.isFinite(n) || n <= 0)
      return setError(
        basis === 'DAILY' ? 'Enter what they are paid a day.' : 'Enter what they are paid a month.',
      );
    setError(null);
    update.mutate(
      {
        payBasis: basis,
        ...(basis === 'DAILY' ? { dailyRate: Math.round(n) } : { fixedSalary: n }),
      },
      {
        onSuccess: () => {
          void bank.save().then((ok) => {
            if (ok) {
              toast.success('Saved');
              next();
            }
          });
        },
        onError: (err) => setError(message(err)),
      },
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold">How are they paid?</legend>
        <RadioGroup
          value={basis}
          onValueChange={(v) => setBasis(v as PayBasis)}
          className="grid gap-3 sm:grid-cols-2"
        >
          {(
            [
              ['DAILY', 'By the day', 'Rate × days present in the month.'],
              ['MONTHLY', 'A flat monthly amount', 'The same every month.'],
            ] as const
          ).map(([v, title, text]) => (
            <Label
              key={v}
              htmlFor={`pay-b-${v}`}
              className="has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5 flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
            >
              <RadioGroupItem id={`pay-b-${v}`} value={v} className="mt-0.5" />
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="text-muted-foreground text-xs">{text}</span>
              </span>
            </Label>
          ))}
        </RadioGroup>
      </fieldset>
      <div className="max-w-xs">
        <Field id="pay-amount" label={basis === 'DAILY' ? 'Rupees a day' : 'Rupees a month'}>
          <Input
            id="pay-amount"
            inputMode="decimal"
            className="tabular"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
      </div>
      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {error}
        </p>
      )}
      {bank.node}
      <ErrorBanner text={bank.banner} />
      <StepFooter busy={update.isPending} back={back} />
    </form>
  );
}

/** Starting templates that suit someone on a salary (the flat contractual one is for step 5's other branch). */
const STARTERS = ['staff-standard', 'staff-senior'];

function SalariedPay({ user, next, back, bank }: StepProps & { user: UserDto; bank: BankDraft }) {
  const templates = useSalaryTemplates();
  const presets = useSalaryPresets();
  const salary = useEmployeeSalary(user.id);
  const profile = useEmployeeProfile(user.id);
  if (templates.isPending || presets.isPending || salary.isPending || profile.isPending)
    return <Skeleton className="h-48 w-full" />;
  return (
    <SalariedForm
      user={user}
      next={next}
      back={back}
      userId={user.id}
      bank={bank}
      templates={(templates.data ?? []).filter((t) => t.active)}
      starters={(presets.data ?? []).filter((p) => STARTERS.includes(p.id))}
      current={salary.data?.current ?? null}
      joiningDate={profile.data?.joiningDate ?? businessDate()}
      workState={profile.data?.workState ?? null}
    />
  );
}

function SalariedForm({
  user,
  next,
  back,
  bank,
  templates,
  starters,
  current,
  joiningDate,
  workState,
}: StepProps & {
  user: UserDto;
  bank: BankDraft;
  templates: SalaryTemplateDto[];
  starters: SalaryPresetDto[];
  current: { templateId: string; ctcAnnual: number; overrides?: SalaryOverridesDto } | null;
  joiningDate: string;
  workState: string | null;
}) {
  const saveTemplate = useSaveSalaryTemplate(null);
  const setSalary = useSetEmployeeSalary(user.id);
  // The company's own templates first, then the starting ones it has not created yet.
  const fresh = starters.filter((p) => !templates.some((t) => t.name === p.name));
  const options = [
    ...templates.map((t) => ({ key: `t:${t.id}`, name: t.name, note: null as string | null })),
    ...fresh.map((p) => ({ key: `p:${p.id}`, name: p.name, note: 'starting template' })),
  ];
  const [pick, setPick] = useState(
    current ? `t:${current.templateId}` : (options[0]?.key ?? ''),
  );
  const [ctcText, setCtcText] = useState(current ? String(current.ctcAnnual) : '');
  const [from, setFrom] = useState(joiningDate);
  const [changingDate, setChangingDate] = useState(false);
  const [overrides, setOverrides] = useState<SalaryOverridesDto>(current?.overrides ?? {});
  const [overriding, setOverriding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ctc = parseCtc(ctcText);
  const template = pick.startsWith('t:') ? (templates.find((t) => `t:${t.id}` === pick) ?? null) : null;
  const starter = pick.startsWith('p:') ? (fresh.find((p) => `p:${p.id}` === pick) ?? null) : null;
  const components = template?.components ?? starter?.components ?? [];
  // A personal rule for a part the chosen template does not have is dropped, not sent.
  const kept: SalaryOverridesDto = Object.fromEntries(
    Object.entries(overrides).filter(([c]) => components.some((x) => x.code === c)),
  );
  const preview = useSalaryPreview(
    (template || starter) && ctc !== null
      ? {
          ...(template ? { templateId: template.id } : { components }),
          ctcAnnual: ctc,
          on: from || undefined,
          overrides: kept,
          ...(workState ? { state: workState as StateCode } : {}),
        }
      : null,
  );
  const busy = saveTemplate.isPending || setSalary.isPending;
  const comp = components.find((c) => c.code === overriding);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!template && !starter) return setError('Pick a salary template.');
    if (ctc === null) return setError('Enter the CTC a year, e.g. 2,16,000 or 2.5L.');
    setError(null);
    try {
      let chosen = template;
      // The first time a starting template is used it becomes one of the company's templates.
      if (!chosen && starter)
        chosen = await saveTemplate.mutateAsync({
          name: starter.name,
          description: starter.description,
          components: starter.components,
          active: true,
        });
      await setSalary.mutateAsync({
        effectiveFrom: from,
        templateId: chosen!.id,
        ctcAnnual: ctc,
        overrides: kept,
        note: 'Set during onboarding',
      });
      if (!(await bank.save())) return;
      toast.success('Saved');
      next();
    } catch (err) {
      setError(message(err));
    }
  }

  if (options.length === 0)
    return (
      <p className="bg-muted rounded-md p-3 text-sm">
        There are no salary templates yet. Add one in HR Masters, Salary &amp; payroll, then come back.
      </p>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="pay-template" label="Salary template">
          <Select value={pick} onValueChange={setPick}>
            <SelectTrigger id="pay-template" className="w-full">
              <SelectValue placeholder="Pick one" />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.key} value={o.key}>
                  {o.name}
                  {o.note ? ` · ${o.note}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field
          id="pay-ctc"
          label="CTC a year *"
          hint={
            ctc !== null
              ? `${formatINR(ctc)} a year · ${formatINR(ctc / 12)} a month`
              : 'Type 2,16,000 or 2.5L.'
          }
        >
          <Input
            id="pay-ctc"
            inputMode="decimal"
            className="tabular"
            placeholder="2,16,000"
            value={ctcText}
            onChange={(e) => setCtcText(e.target.value)}
          />
        </Field>
      </div>
      <p className="text-muted-foreground text-xs">
        {changingDate ? (
          <span className="inline-flex items-center gap-2">
            Starts on
            <Input
              id="pay-from"
              type="date"
              required
              className="h-8 w-40"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </span>
        ) : (
          <>
            Starts on {formatDate(from)}
            {from === joiningDate ? ' (the joining date)' : ''}.{' '}
            <button
              type="button"
              className="text-primary underline underline-offset-2"
              onClick={() => setChangingDate(true)}
            >
              Change
            </button>
          </>
        )}
      </p>

      {preview.isError ? (
        <p className="text-danger text-sm">{message(preview.error)}</p>
      ) : preview.data ? (
        <div className="space-y-2">
          <BreakdownTable
            breakdown={preview.data}
            dim={preview.isFetching}
            onEdit={setOverriding}
            onReset={(code) =>
              setOverrides((o) => {
                const n = { ...o };
                delete n[code];
                return n;
              })
            }
          />
          <p className="text-muted-foreground text-xs">
            Use the pencil to change a part for {user.name} only; the template stays as it is.
          </p>
        </div>
      ) : null}

      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {error}
        </p>
      )}
      {bank.node}
      <ErrorBanner text={bank.banner} />
      <StepFooter busy={busy} back={back} />

      {comp && (
        <ComponentDialog
          calcOnly
          title={`${comp.name} for ${user.name}`}
          initial={comp}
          all={components}
          onClose={() => setOverriding(null)}
          onSave={(c) => {
            setOverrides((o) => ({ ...o, [c.code]: c.calc }));
            setOverriding(null);
          }}
        />
      )}
    </form>
  );
}
