'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { PayBasis, SalaryPresetDto, SalaryTemplateDto, UserDto } from '@vastu/contracts';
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
import { businessDate, formatINR } from '@/lib/format';
import { parseCtc, rupeesOf } from '@/lib/hr-salary';
import { BreakdownTable } from '../salary/breakdown-table';
import { Field, type StepProps } from './field';
import { useBankDraft, type BankDraft } from './bank-compliance';
import { ErrorBanner, StepFooter } from './step-kit';
import { ListRow, Panel } from '../ui/primitives';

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

/** The link to the salary template master, as the prototype's 1.5.1.1 row. */
function BuilderRow() {
  return (
    <Panel>
      <ListRow lead="1.5.1.1" title="Salary structure builder" sub="CTC-to-breakup templates; statutory calculation is separate." href="/hr/masters?section=salary" />
    </Panel>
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
      <BuilderRow />
      <ErrorBanner text={bank.banner} />
      <StepFooter busy={update.isPending} back={back} />
    </form>
  );
}

const SIMPLE = 'simple';

function SalariedPay({ user, next, back, bank }: StepProps & { user: UserDto; bank: BankDraft }) {
  const templates = useSalaryTemplates();
  const presets = useSalaryPresets();
  const salary = useEmployeeSalary(user.id);
  const profile = useEmployeeProfile(user.id);
  if (templates.isPending || presets.isPending || salary.isPending || profile.isPending)
    return <Skeleton className="h-48 w-full" />;
  const preset = presets.data?.find((p) => p.id === SIMPLE) ?? null;
  return (
    <SalariedForm
      user={user}
      next={next}
      back={back}
      userId={user.id}
      bank={bank}
      templates={(templates.data ?? []).filter((t) => t.active)}
      simplePreset={preset}
      current={salary.data?.current ?? null}
      joiningDate={profile.data?.joiningDate ?? businessDate()}
    />
  );
}

function SalariedForm({
  user,
  next,
  back,
  bank,
  templates,
  simplePreset,
  current,
  joiningDate,
}: StepProps & {
  user: UserDto;
  bank: BankDraft;
  templates: SalaryTemplateDto[];
  simplePreset: SalaryPresetDto | null;
  current: { templateId: string; ctcAnnual: number } | null;
  joiningDate: string;
}) {
  const saveTemplate = useSaveSalaryTemplate(null);
  const setSalary = useSetEmployeeSalary(user.id);
  const simpleTemplate = simplePreset
    ? (templates.find((t) => t.name === simplePreset.name) ?? null)
    : null;
  const others = templates.filter((t) => t.id !== simpleTemplate?.id);
  const [choice, setChoice] = useState<'simple' | 'template'>(
    current
      ? current.templateId === simpleTemplate?.id
        ? 'simple'
        : 'template'
      : others.length === 0 && simplePreset
        ? 'simple'
        : others.length
          ? 'template'
          : 'simple',
  );
  const [templateId, setTemplateId] = useState(
    current && current.templateId !== simpleTemplate?.id
      ? current.templateId
      : (others[0]?.id ?? ''),
  );
  const [ctcText, setCtcText] = useState(current ? String(current.ctcAnnual) : '');
  const [from, setFrom] = useState(joiningDate);
  const [error, setError] = useState<string | null>(null);
  const ctc = parseCtc(ctcText);
  const chosen =
    choice === 'simple' ? simpleTemplate : (others.find((t) => t.id === templateId) ?? null);
  const preview = useSalaryPreview(
    chosen && ctc !== null
      ? { templateId: chosen.id, ctcAnnual: ctc, on: from || undefined }
      : null,
  );
  const busy = saveTemplate.isPending || setSalary.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (ctc === null) return setError('Enter the CTC a year, e.g. 2,16,000 or 2.5L.');
    if (choice === 'template' && !chosen) return setError('Pick a salary template.');
    setError(null);
    try {
      let template = chosen;
      // The first time Simple is used it becomes one of the company's templates.
      if (choice === 'simple' && !template) {
        if (!simplePreset) return setError('The Simple template is not available.');
        template = await saveTemplate.mutateAsync({
          name: simplePreset.name,
          description: simplePreset.description,
          components: simplePreset.components,
          active: true,
        });
      }
      await setSalary.mutateAsync({
        effectiveFrom: from,
        templateId: template!.id,
        ctcAnnual: ctc,
        overrides: {},
        note: 'Set during onboarding',
      });
      if (!(await bank.save())) return;
      toast.success('Saved');
      next();
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold">Salary</legend>
        <RadioGroup
          value={choice}
          onValueChange={(v) => setChoice(v as 'simple' | 'template')}
          className="grid gap-3 sm:grid-cols-2"
        >
          {simplePreset && (
            <Label
              htmlFor="pay-c-simple"
              className="has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5 flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
            >
              <RadioGroupItem id="pay-c-simple" value="simple" className="mt-0.5" />
              <span>
                <span className="block text-sm font-semibold">Simple: all Basic</span>
                <span className="text-muted-foreground text-xs">
                  The whole CTC is paid as Basic. No EPF, ESI or tax taken. Good for a small team.
                </span>
              </span>
            </Label>
          )}
          {others.length > 0 && (
            <Label
              htmlFor="pay-c-template"
              className="has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5 flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
            >
              <RadioGroupItem id="pay-c-template" value="template" className="mt-0.5" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">A company template</span>
                <span className="text-muted-foreground block text-xs">
                  Basic, allowances and statutory deductions as set in HR settings.
                </span>
              </span>
            </Label>
          )}
        </RadioGroup>
        {choice === 'template' && others.length > 0 && (
          <div className="max-w-sm">
            <Field id="pay-template" label="Template">
              <Select value={templateId} onValueChange={setTemplateId}>
                <SelectTrigger id="pay-template" className="w-full">
                  <SelectValue placeholder="Pick one" />
                </SelectTrigger>
                <SelectContent>
                  {others.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        )}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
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
        <Field id="pay-from" label="Starts on" hint="Usually the joining date.">
          <Input
            id="pay-from"
            type="date"
            required
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
      </div>

      {preview.isError ? (
        <p className="text-danger text-sm">{message(preview.error)}</p>
      ) : preview.data ? (
        <BreakdownTable breakdown={preview.data} dim={preview.isFetching} />
      ) : choice === 'simple' && !simpleTemplate && ctc !== null ? (
        <p className="bg-muted rounded-md p-3 text-sm">
          Basic{' '}
          <span className="tabular font-semibold">{rupeesOf(Math.round((ctc / 12) * 100))}</span> a
          month, nothing deducted.
        </p>
      ) : null}

      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {error}
        </p>
      )}
      {bank.node}
      <BuilderRow />
      <ErrorBanner text={bank.banner} />
      <StepFooter busy={busy} back={back} />
    </form>
  );
}
