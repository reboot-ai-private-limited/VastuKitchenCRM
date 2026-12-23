'use client';

import { CHARGE_SUGGESTIONS, MAX_ORDER_CHARGES, chargeTotals, type OrderChargeDto } from '@vastu/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatINR } from '@/lib/format';
import { GstSelect } from './gst-select';

export interface ChargeRow {
  key: string;
  label: string;
  amount: string;
  gstPercent: number | null;
}

let seq = 0;
const blank = (): ChargeRow => ({ key: `c${++seq}`, label: '', amount: '', gstPercent: 0 });

export const toChargeRows = (charges: OrderChargeDto[]): ChargeRow[] =>
  charges.map((c) => ({ key: `c${++seq}`, label: c.label, amount: String(c.amount), gstPercent: c.gstPercent }));

const amountOf = (r: ChargeRow) => (r.amount.trim() === '' ? null : Number(r.amount));
const amountOk = (n: number | null) => n !== null && Number.isInteger(n) && n >= 0;

export const chargesOk = (rows: ChargeRow[]) => rows.every((r) => r.label.trim() !== '' && amountOk(amountOf(r)));

export const chargeBody = (rows: ChargeRow[]) =>
  rows.map((r) => ({ label: r.label.trim(), amount: amountOf(r) ?? 0, gstPercent: r.gstPercent ?? 0 }));

/** Running figures while typing; a half-typed amount counts as nothing. */
export const liveCharges = (rows: ChargeRow[]) =>
  chargeTotals(chargeBody(rows).map((c) => (amountOk(c.amount) ? c : { ...c, amount: 0 })));

/** Money on the order that is not a product: installation, delivery and the like. */
export function ChargesEditor({
  rows,
  onChange,
  editable,
  showErrors,
}: {
  rows: ChargeRow[];
  onChange: (rows: ChargeRow[]) => void;
  editable: boolean;
  showErrors: boolean;
}) {
  const listId = useId();
  if (!editable && rows.length === 0) return null;
  const patch = (key: string, p: Partial<ChargeRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  return (
    <section aria-label="Charges" className="space-y-2">
      <h2 className="text-sm font-medium">Charges</h2>
      {editable && (
        <datalist id={listId}>
          {CHARGE_SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {rows.map((r, i) => {
        const noLabel = showErrors && r.label.trim() === '';
        const badAmount = showErrors && !amountOk(amountOf(r));
        return editable ? (
          <div key={r.key} className="flex flex-wrap items-start gap-2">
            <div className="min-w-52 flex-1 sm:max-w-sm">
              <Input aria-label={`Charge ${i + 1} name`} aria-invalid={noLabel} list={listId} maxLength={60} placeholder="Installation, delivery…" value={r.label} onChange={(e) => patch(r.key, { label: e.target.value })} />
              {noLabel && <span role="alert" className="text-destructive mt-1 block text-xs">Name the charge.</span>}
            </div>
            <div className="w-32">
              <Input aria-label={`Charge ${i + 1} amount`} aria-invalid={badAmount} className="text-right" inputMode="numeric" placeholder="₹" value={r.amount} onChange={(e) => patch(r.key, { amount: e.target.value })} />
              {badAmount && <span role="alert" className="text-destructive mt-1 block text-xs">Whole rupees.</span>}
            </div>
            <div className="w-24">
              <GstSelect label={`Charge ${i + 1} GST`} value={r.gstPercent} onChange={(g) => patch(r.key, { gstPercent: g })} />
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove charge ${i + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>
              <Trash2 />
            </Button>
          </div>
        ) : (
          <p key={r.key} className="flex max-w-xl justify-between gap-4 text-sm">
            <span>{r.label}</span>
            <span className="text-muted-foreground tabular-nums">
              {formatINR(amountOf(r) ?? 0)} + {r.gstPercent ?? 0}% GST
            </span>
          </p>
        );
      })}
      {editable && rows.length < MAX_ORDER_CHARGES && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, blank()])}>
          <Plus /> Add charge
        </Button>
      )}
    </section>
  );
}
