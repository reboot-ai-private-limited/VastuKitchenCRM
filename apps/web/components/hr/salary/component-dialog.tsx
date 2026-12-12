'use client';

import { useState } from 'react';
import {
  COMPONENT_KINDS,
  STATUTORY_HANDLERS,
  type ComponentCalcDto,
  type SalaryComponentDto,
} from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  CALC_LABEL,
  codeFromName,
  describeCalc,
  HANDLER_LABEL,
  KIND_LABEL,
  shareTargets,
} from '@/lib/hr-salary';

type CalcType = ComponentCalcDto['type'];

/**
 * One salary component: what it is called, whether it is paid or taken, and how it is worked
 * out. With `calcOnly` it edits just the rule (a personal rule for one employee).
 */
export function ComponentDialog({
  initial,
  all,
  calcOnly = false,
  title,
  onSave,
  onClose,
}: {
  initial: SalaryComponentDto | null;
  all: SalaryComponentDto[];
  calcOnly?: boolean;
  title?: string;
  onSave: (c: SalaryComponentDto) => void;
  onClose: () => void;
}) {
  const others = all.filter((c) => c.code !== initial?.code);
  const [name, setName] = useState(initial?.name ?? '');
  const [code, setCode] = useState(initial?.code ?? '');
  const [codeTouched, setCodeTouched] = useState(!!initial);
  const [kind, setKind] = useState<SalaryComponentDto['kind']>(initial?.kind ?? 'EARNING');
  const [calc, setCalc] = useState<ComponentCalcDto>(
    initial?.calc ?? { type: 'PERCENT_OF', percent: 10, of: ['CTC'] },
  );
  const [countsAsWages, setCountsAsWages] = useState(initial?.countsAsWages ?? false);
  const [inCtc, setInCtc] = useState(initial?.inCtc);
  const [condition, setCondition] = useState(initial?.condition ?? '');
  const [roundTo, setRoundTo] = useState<string>(String(initial?.roundTo ?? 1));
  const [amountText, setAmountText] = useState(
    calc.type === 'FIXED'
      ? String(calc.amount)
      : calc.type === 'PERCENT_OF'
        ? String(calc.percent)
        : '',
  );
  const [error, setError] = useState<string | null>(null);

  const effectiveCode = codeTouched
    ? code
    : codeFromName(
        name || 'Component',
        others.map((c) => c.code),
      );
  const balanceTaken = others.some((c) => c.calc.type === 'BALANCE');
  const targets = shareTargets(all, initial?.code ?? null);

  function switchType(t: CalcType) {
    setError(null);
    if (t === 'FIXED') setCalc({ type: 'FIXED', amount: 0, per: 'MONTH' });
    if (t === 'PERCENT_OF') setCalc({ type: 'PERCENT_OF', percent: 10, of: ['CTC'] });
    if (t === 'BALANCE') setCalc({ type: 'BALANCE' });
    if (t === 'FORMULA') setCalc({ type: 'FORMULA', expr: '' });
    if (t === 'STATUTORY')
      setCalc({
        type: 'STATUTORY',
        handler: kind === 'EMPLOYER_CONTRIBUTION' ? 'EPF_EMPLOYER' : 'EPF',
      });
    setAmountText(t === 'FIXED' ? '0' : t === 'PERCENT_OF' ? '10' : '');
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    let final = calc;
    if (calc.type === 'FIXED' || calc.type === 'PERCENT_OF') {
      const n = Number(amountText.replace(/,/g, ''));
      if (amountText.trim() === '' || !Number.isFinite(n) || n < 0)
        return setError('Enter an amount of 0 or more.');
      final = calc.type === 'FIXED' ? { ...calc, amount: n } : { ...calc, percent: n };
      if (calc.type === 'PERCENT_OF' && calc.of.length === 0)
        return setError('Pick what it is a percentage of.');
    }
    if (calc.type === 'FORMULA' && !calc.expr.trim()) return setError('Write the formula.');
    if (!calcOnly && !name.trim()) return setError('Give it a name.');
    if (!calcOnly && !/^[A-Z][A-Z0-9_]{0,23}$/.test(effectiveCode))
      return setError('The code is capital letters, digits and _, starting with a letter.');
    if (!calcOnly && others.some((c) => c.code === effectiveCode))
      return setError(`Another component already uses ${effectiveCode}.`);
    if (calc.type === 'STATUTORY')
      final = { type: 'STATUTORY', handler: calc.handler };
    onSave({
      ...(initial ?? {}),
      name: calcOnly ? initial!.name : name.trim(),
      code: calcOnly ? initial!.code : effectiveCode,
      kind: calcOnly ? initial!.kind : kind,
      calc: final,
      ...(countsAsWages ? { countsAsWages: true } : { countsAsWages: undefined }),
      ...(inCtc === undefined ? { inCtc: undefined } : { inCtc }),
      ...(condition.trim() ? { condition: condition.trim() } : { condition: undefined }),
      roundTo: roundTo === '1' ? undefined : (Number(roundTo) as SalaryComponentDto['roundTo']),
    } as SalaryComponentDto);
  }

  const toggleOf = (c: string, on: boolean, list: string[]) =>
    on ? [...new Set([...list, c])] : list.filter((x) => x !== c);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {title ?? (initial ? `Edit ${initial.name}` : 'Add a component')}
            </DialogTitle>
            <DialogDescription>
              {calcOnly
                ? 'Only this person’s salary uses this rule; the template stays as it is.'
                : 'Order does not matter: each part is worked out after the parts it uses.'}
            </DialogDescription>
          </DialogHeader>

          {!calcOnly && (
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
              <div className="space-y-1.5">
                <Label htmlFor="comp-name">Name</Label>
                <Input
                  id="comp-name"
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="House Rent Allowance"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="comp-code">Code</Label>
                <Input
                  id="comp-code"
                  maxLength={24}
                  className="font-mono uppercase"
                  value={effectiveCode}
                  disabled={!!initial}
                  onChange={(e) => {
                    setCodeTouched(true);
                    setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''));
                  }}
                />
              </div>
            </div>
          )}

          {!calcOnly && (
            <div className="space-y-1.5">
              <Label htmlFor="comp-kind">Type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as SalaryComponentDto['kind'])}>
                <SelectTrigger id="comp-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COMPONENT_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {KIND_LABEL[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="comp-calc">Worked out as</Label>
            <Select value={calc.type} onValueChange={(v) => switchType(v as CalcType)}>
              <SelectTrigger id="comp-calc">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(CALC_LABEL) as CalcType[])
                  .filter((t) => t !== 'FORMULA' || calc.type === 'FORMULA')
                  .map((t) => (
                    <SelectItem
                      key={t}
                      value={t}
                      disabled={t === 'BALANCE' && (balanceTaken || kind !== 'EARNING')}
                    >
                      {CALC_LABEL[t]}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          {calc.type === 'PERCENT_OF' && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Input
                  aria-label="Percentage"
                  inputMode="decimal"
                  className="tabular w-28"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                />
                <span className="text-muted-foreground text-sm">% of the total of</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {targets.map((t) => (
                  <label key={t.code} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={calc.of.includes(t.code)}
                      onCheckedChange={(on) =>
                        setCalc({ ...calc, of: toggleOf(t.code, on === true, calc.of) })
                      }
                    />
                    {t.name}
                  </label>
                ))}
              </div>
            </div>
          )}

          {calc.type === 'FIXED' && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground text-sm">₹</span>
              <Input
                aria-label="Amount"
                inputMode="decimal"
                className="tabular w-36"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
              />
              <Select
                value={calc.per}
                onValueChange={(v) => setCalc({ ...calc, per: v as 'MONTH' | 'YEAR' })}
              >
                <SelectTrigger aria-label="Per" className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MONTH">a month</SelectItem>
                  <SelectItem value="YEAR">a year</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {calc.type === 'FORMULA' && (
            <div className="space-y-1.5">
              <Input
                aria-label="Formula"
                className="font-mono"
                placeholder="min(BASIC + FDA, 15000) * 12%"
                value={calc.expr}
                onChange={(e) => setCalc({ ...calc, expr: e.target.value })}
              />
              <p className="text-muted-foreground text-xs">
                Rupees a month. Use codes (
                {others
                  .map((c) => c.code)
                  .slice(0, 6)
                  .join(', ')}
                ), CTC, GROSS or WAGES; + − × ÷, 12%, min, max, round, if(condition, then, else).
              </p>
            </div>
          )}

          {calc.type === 'STATUTORY' && (
            <div className="space-y-2">
              <Select
                value={calc.handler}
                onValueChange={(v) => setCalc({ ...calc, handler: v as typeof calc.handler })}
              >
                <SelectTrigger aria-label="Which">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUTORY_HANDLERS.map((h) => (
                    <SelectItem key={h} value={h}>
                      {HANDLER_LABEL[h]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {(calc.handler === 'EPF' || calc.handler === 'EPF_EMPLOYER') && (
                <p className="text-muted-foreground text-xs">
                  Worked out on the parts marked &quot;Counts as wages&quot; (Basic, DA).
                </p>
              )}
              <p className="text-muted-foreground text-xs">
                Rates, ceilings and slabs come from HR settings → Statutory values.
              </p>
            </div>
          )}

          {calc.type !== 'BALANCE' && calc.type !== 'STATUTORY' && (
            <div className="space-y-1.5">
              <Label htmlFor="comp-round">Round to</Label>
              <Select value={roundTo} onValueChange={setRoundTo}>
                <SelectTrigger id="comp-round" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Nearest ₹1</SelectItem>
                  <SelectItem value="5">Nearest ₹5</SelectItem>
                  <SelectItem value="10">Nearest ₹10</SelectItem>
                  <SelectItem value="100">Nearest ₹100</SelectItem>
                  <SelectItem value="0.01">Exact paise</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {!calcOnly && (
            <details className="rounded-md border p-3 text-sm">
              <summary className="cursor-pointer font-medium">More options</summary>
              <div className="mt-3 space-y-3">
                {kind === 'EARNING' && (
                  <label className="flex items-center gap-2">
                    <Switch checked={countsAsWages} onCheckedChange={setCountsAsWages} />
                    Counts as wages (Basic, DA, retaining allowance)
                  </label>
                )}
                <label className="flex items-center gap-2">
                  <Switch
                    checked={inCtc ?? kind !== 'DEDUCTION'}
                    onCheckedChange={(v) => setInCtc(v)}
                  />
                  Part of the CTC
                </label>
                <div className="space-y-1.5">
                  <Label htmlFor="comp-cond">Only when (optional)</Label>
                  <Input
                    id="comp-cond"
                    className="font-mono"
                    placeholder="BASIC > 10000"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                  />
                </div>
              </div>
            </details>
          )}

          <p className="bg-muted rounded-md px-3 py-2 text-sm">
            <span className="text-muted-foreground">Reads as: </span>
            {describeCalc(
              calc.type === 'FIXED'
                ? { ...calc, amount: Number(amountText) || 0 }
                : calc.type === 'PERCENT_OF'
                  ? { ...calc, percent: Number(amountText) || 0 }
                  : calc,
              all,
            )}
          </p>

          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">
              {calcOnly ? 'Use for this person' : initial ? 'Done' : 'Add'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
