'use client';

import { Pencil, Trash2, Undo2 } from 'lucide-react';
import type { SalaryBreakdownDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { KIND_LABEL, rupeesOf } from '@/lib/hr-salary';
import { cn } from '@/lib/utils';

/** A breakdown grouped as payslips are read: earnings, deductions, employer side, then totals. */
export function BreakdownTable({
  breakdown: b,
  dim = false,
  onEdit,
  onReset,
  onRemove,
  canRemove,
}: {
  breakdown: SalaryBreakdownDto;
  dim?: boolean;
  /** Given, each part gets a pencil: change its rule for this person only. */
  onEdit?: (code: string) => void;
  /** Given, a part changed for this person gets a way back to the template's rule. */
  onReset?: (code: string) => void;
  /** Given, a part gets a bin: take it out of this person's structure. */
  onRemove?: (code: string) => void;
  /** Which parts may be taken out (default: all). */
  canRemove?: (code: string) => boolean;
}) {
  const groups = (['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const)
    .map((k) => ({ kind: k, lines: b.lines.filter((l) => l.kind === k) }))
    .filter((g) => g.lines.length > 0);

  return (
    <div className={cn('space-y-3 text-sm transition-opacity', dim && 'opacity-60')}>
      {b.warnings.map((w) => (
        <p key={w.code} className="bg-warning-soft text-warning rounded-md p-2 text-xs">
          {w.message}
        </p>
      ))}
      <table className="data-table w-full">
        <thead>
          <tr className="text-muted-foreground text-xs">
            <th className="py-1 text-left font-medium">Part</th>
            <th className="py-1 text-right font-medium">A month</th>
            <th className="py-1 text-right font-medium">A year</th>
            {(onEdit || onReset || onRemove) && <th className="sr-only">Change</th>}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.kind} className="border-t">
            <tr>
              <td
                colSpan={3}
                className="text-muted-foreground pt-2 text-xs font-semibold tracking-wide uppercase"
              >
                {g.kind === 'EMPLOYER_CONTRIBUTION'
                  ? 'Employer contributions'
                  : `${KIND_LABEL[g.kind]}s`}
              </td>
            </tr>
            {g.lines.map((l) => (
              <tr key={l.code} className="align-top">
                <td className="py-1 pr-2">
                  <span className="font-medium">{l.name}</span>
                  {l.overridden && (
                    <Badge variant="outline" className="ml-1.5">
                      This person only
                    </Badge>
                  )}
                  <span className="text-muted-foreground block text-xs">{l.explain}</span>
                </td>
                <td className="tabular py-1 text-right">{rupeesOf(l.monthly)}</td>
                <td className="tabular text-muted-foreground py-1 text-right">
                  {rupeesOf(l.annual)}
                </td>
                {(onEdit || onReset || onRemove) && (
                  <td className="w-px py-0.5 pl-1 text-right whitespace-nowrap">
                    {l.overridden && onReset && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`${l.name}: back to the template`}
                        title="Back to the template's rule"
                        onClick={() => onReset(l.code)}
                      >
                        <Undo2 />
                      </Button>
                    )}
                    {onEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Change ${l.name} for this person`}
                        title="Change for this person only"
                        onClick={() => onEdit(l.code)}
                      >
                        <Pencil />
                      </Button>
                    )}
                    {onRemove && (canRemove?.(l.code) ?? true) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Take ${l.name} out for this person`}
                        title="Take out for this person only"
                        onClick={() => onRemove(l.code)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        ))}
        <tbody className="border-t font-medium">
          <Total label="Gross" m={b.monthly.gross} y={b.annual.gross} />
          <Total label="Deductions" m={-b.monthly.deductions} y={-b.annual.deductions} />
          <Total label="Take-home" m={b.monthly.net} y={b.annual.net} strong />
          <Total label="CTC" m={b.monthly.ctc} y={b.annual.ctc} muted />
        </tbody>
      </table>
    </div>
  );
}

function Total({
  label,
  m,
  y,
  strong,
  muted,
}: {
  label: string;
  m: number;
  y: number;
  strong?: boolean;
  muted?: boolean;
}) {
  return (
    <tr className={cn(strong && 'text-base font-semibold', muted && 'text-muted-foreground')}>
      <td className="py-1">{label}</td>
      <td className="tabular py-1 text-right">{m < 0 ? `− ${rupeesOf(-m)}` : rupeesOf(m)}</td>
      <td className="tabular py-1 text-right">{y < 0 ? `− ${rupeesOf(-y)}` : rupeesOf(y)}</td>
    </tr>
  );
}
