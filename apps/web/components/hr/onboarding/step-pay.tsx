'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { PayBasis, SalaryPresetDto, SalaryTemplateDto, UserDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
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

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** Step 5: what they are paid. Salaried: a CTC on a template (Simple = all Basic); contractual: a rate. */
export function StepPay({ user, next, back }: StepProps & { user: UserDto }) {
  return user.employmentType === 'CONTRACTUAL' ? (
    <ContractualPay user={user} next={next} back={back} userId={user.id} />
  ) : (
    <SalariedPay user={user} next={next} back={back} userId={user.id} />
  );
}

function ContractualPay({ user, next, back }: StepProps & { user: UserDto }) {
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
          toast.success('Pay saved');
          next();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }
  return (
    <form onSubmit={submit} className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="mb-1 text-base font-semibold">How are they paid?</legend>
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
      <div className="flex justify-between">
        <Button type="button" variant="ghost" onClick={back}>
          Back
        </Button>
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? 'Saving…' : 'Save and continue'}
        </Button>
      </div>
    </form>
  );
}

const SIMPLE = 'simple';

function SalariedPay({ user, next, back }: StepProps & { user: UserDto }) {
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
  templates,
  simplePreset,
  current,
  joiningDate,
}: StepProps & {
  user: UserDto;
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
      toast.success('Pay saved');
      next();
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="mb-1 text-base font-semibold">How is their salary built?</legend>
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

      <div className="grid gap-4 sm:grid-cols-2">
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
      <div className="flex justify-between">
        <Button type="button" variant="ghost" onClick={back}>
          Back
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save and continue'}
        </Button>
      </div>
    </form>
  );
}
