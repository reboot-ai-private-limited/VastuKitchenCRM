import type { PayslipDto } from '@vastu/contracts';
import { hm, rupeesOf } from '@/lib/hr-salary';
import { cn } from '@/lib/utils';

const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
const d = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** A payslip as it is handed over: A4, earnings beside deductions, net in words-free big type. */
/** `preview`: shown on screen inside another view; the print rules then ignore it (a separate copy is printed). */
export function PayslipDocument({
  p,
  className,
  preview,
}: {
  p: PayslipDto;
  className?: string;
  preview?: boolean;
}) {
  const ot = p.overtime;
  const overtimePaid = (ot?.amount ?? 0) + (ot?.duePaid?.amount ?? 0);
  const dueBefore = ot?.dueBefore;
  const dueAfter = ot?.dueAfter;
  const dueNote =
    ot && ((dueBefore?.minutes ?? 0) > 0 || (ot.carry?.minutes ?? 0) > 0)
      ? [
          ...(dueBefore && dueBefore.minutes > 0
            ? [`Due before this payslip: ${hm(dueBefore.minutes)} (${rupeesOf(dueBefore.amount)})`]
            : []),
          ...(ot.carry && ot.carry.minutes > 0
            ? [`Held back from this month: ${hm(ot.carry.minutes)} (${rupeesOf(ot.carry.amount)})`]
            : []),
          ...(ot.duePaid && ot.duePaid.minutes > 0
            ? [`Paid in this payslip: ${hm(ot.duePaid.minutes)} (${rupeesOf(ot.duePaid.amount)})`]
            : []),
          `Still due: ${hm(dueAfter?.minutes ?? 0)} (${rupeesOf(dueAfter?.amount ?? 0)})`,
        ]
      : null;
  const earnings = [
    ...p.lines
      .filter((l) => l.kind === 'EARNING')
      .map((l) => ({ key: l.code, label: l.name, full: l.full, amount: l.amount })),
    ...p.adjustments
      .filter((a) => a.kind === 'EARNING')
      .map((a) => ({ key: a.id, label: a.label, full: null as number | null, amount: a.amount })),
  ];
  const deductions = [
    ...p.lines
      .filter((l) => l.kind === 'DEDUCTION' && l.amount > 0)
      .map((l) => ({ key: l.code, label: l.name, amount: l.amount })),
    ...p.adjustments
      .filter((a) => a.kind === 'DEDUCTION')
      .map((a) => ({ key: a.id, label: a.label, amount: a.amount })),
  ];
  const employer = p.lines.filter((l) => l.kind === 'EMPLOYER_CONTRIBUTION' && l.amount > 0);
  const showFull = p.days.lopDays > 0;

  return (
    <article
      className={cn(
        preview ? 'payslip-preview' : 'payslip-sheet',
        'bg-card text-card-foreground mx-auto max-w-[794px] rounded-xl border p-6 text-sm sm:p-8',
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div>
          <p className="text-lg font-semibold">{p.company?.name ?? 'Payslip'}</p>
          {p.company?.address && (
            <p className="text-muted-foreground max-w-sm text-xs whitespace-pre-line">
              {p.company.address}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-muted-foreground text-xs tracking-wide uppercase">Payslip</p>
          <p className="text-base font-semibold">{monthName(p.month)}</p>
          {p.status === 'DRAFT' && (
            <p className="text-danger text-xs font-semibold">DRAFT — not final</p>
          )}
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-b py-4 sm:grid-cols-4">
        <Field label="Name" value={p.name} />
        <Field label="Employee code" value={p.employeeCode} />
        <Field label="Designation" value={p.designation} />
        <Field
          label="Type"
          value={p.employmentType === 'CONTRACTUAL' ? 'Contractual' : 'Salaried'}
        />
        <Field label="UAN" value={p.ids.uan} />
        <Field label="ESI number" value={p.ids.esiNumber} />
        <Field label="PAN" value={p.ids.pan} />
        <Field
          label="Bank"
          value={
            p.bank.accountLast4
              ? `••••${p.bank.accountLast4}${p.bank.ifsc ? ` · ${p.bank.ifsc}` : ''}`
              : null
          }
        />
        <Field label="Days in month" value={d(p.days.days)} />
        <Field label="Working days" value={d(p.days.workingDays)} />
        <Field label="Loss of pay days" value={d(p.days.lopDays)} />
        <Field label="Paid days" value={d(p.days.paidDays)} />
      </dl>

      <div className="grid gap-6 py-4 sm:grid-cols-2">
        <section>
          <h3 className="text-muted-foreground mb-1 text-xs font-semibold tracking-wide uppercase">
            Earnings
          </h3>
          <table className="w-full">
            <tbody>
              {earnings.map((e) => (
                <tr key={e.key}>
                  <td className="py-0.5">{e.label}</td>
                  {showFull && (
                    <td className="tabular text-muted-foreground py-0.5 text-right text-xs">
                      {e.full !== null ? rupeesOf(e.full) : ''}
                    </td>
                  )}
                  <td className="tabular py-0.5 text-right">{rupeesOf(e.amount)}</td>
                </tr>
              ))}
              <tr className="border-t font-semibold">
                <td className="pt-1">Gross</td>
                {showFull && <td />}
                <td className="tabular pt-1 text-right">{rupeesOf(p.totals.gross)}</td>
              </tr>
              {overtimePaid > 0 && (
                <tr>
                  <td className="py-0.5">Total overtime (paid only)</td>
                  {showFull && <td />}
                  <td className="tabular py-0.5 text-right">{rupeesOf(overtimePaid)}</td>
                </tr>
              )}
              {dueNote && (
                <tr>
                  <td colSpan={showFull ? 3 : 2} className="text-muted-foreground pt-2 text-xs">
                    <span className="text-foreground font-medium">Overtime due from earlier months</span>
                    {dueNote.map((t) => (
                      <span key={t} className="block">
                        {t}
                      </span>
                    ))}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {showFull && (
            <p className="text-muted-foreground mt-1 text-xs">
              Small figures: the full month. {p.factorExplain}.
            </p>
          )}
        </section>
        <section>
          <h3 className="text-muted-foreground mb-1 text-xs font-semibold tracking-wide uppercase">
            Deductions
          </h3>
          <table className="w-full">
            <tbody>
              {deductions.length === 0 && (
                <tr>
                  <td className="text-muted-foreground py-0.5">None</td>
                </tr>
              )}
              {deductions.map((e) => (
                <tr key={e.key}>
                  <td className="py-0.5">{e.label}</td>
                  <td className="tabular py-0.5 text-right">{rupeesOf(e.amount)}</td>
                </tr>
              ))}
              <tr className="border-t font-semibold">
                <td className="pt-1">Total deductions</td>
                <td className="tabular pt-1 text-right">{rupeesOf(p.totals.deductions)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <div className="bg-muted flex items-center justify-between rounded-lg px-4 py-3">
        <span className="font-semibold">Net pay</span>
        <span className="tabular text-xl font-bold">{rupeesOf(p.totals.net)}</span>
      </div>

      {employer.length > 0 && (
        <p className="text-muted-foreground mt-3 text-xs">
          Paid by the employer on top:{' '}
          {employer.map((l) => `${l.name} ${rupeesOf(l.amount)}`).join(' · ')}.
        </p>
      )}
      <p className="text-muted-foreground mt-6 text-center text-[11px]">
        This is a computer-generated payslip and needs no signature.
      </p>
    </article>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-[11px]">{label}</dt>
      <dd className="truncate font-medium">{value || '—'}</dd>
    </div>
  );
}
