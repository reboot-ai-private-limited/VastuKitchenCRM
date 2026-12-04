'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import Link from 'next/link';
import { ErrorState } from '@/components/common/error-state';
import { NotFoundView } from '@/components/common/not-found-view';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyPermissions } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { useMyPayslips, usePayslip } from '@/lib/api/hr-payroll';
import { monthLabel } from '@/lib/hr';
import { rupeesOf } from '@/lib/hr-salary';
import { PayslipDocument } from './payslip-document';

/** `/hr/payslips`: my payslips, one a finalized month. */
export function MyPayslips() {
  const q = useMyPayslips();
  const perms = useMyPermissions();
  const seesAll = perms.data?.salary.level !== 'NONE' && perms.data?.salary.scope === 'ALL';
  return (
    <PageBody>
      <PageHeader
        title="My payslips"
        description="A payslip appears here once HR finalizes that month's payroll."
        actions={
          seesAll && (
            <Button variant="outline" asChild>
              <Link href="/hr/payroll">Everyone&apos;s payslips</Link>
            </Button>
          )
        }
      />
      {q.isPending ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <p className="text-muted-foreground text-sm">No payslips yet.</p>
      ) : (
        <ul className="bg-card shadow-card divide-y rounded-xl border text-sm">
          {q.data.map((p) => (
            <li key={p.id}>
              <Link
                href={`/hr/payslips/${p.id}`}
                className="hover:bg-muted/50 flex items-center gap-3 px-4 py-3"
              >
                <span className="flex-1 font-medium">{monthLabel(p.month)}</span>
                <span className="text-muted-foreground text-xs">Gross {rupeesOf(p.gross)}</span>
                <span className="tabular font-semibold">{rupeesOf(p.net)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageBody>
  );
}

/** `/hr/payslips/[id]`: one payslip, ready to print or save as PDF. */
export function PayslipPage({ id }: { id: string }) {
  const q = usePayslip(id);
  if (q.isPending) return <Skeleton className="mx-auto h-[600px] max-w-[794px] rounded-xl" />;
  if (q.isError)
    return q.error instanceof ApiError && q.error.isNotFound ? (
      <NotFoundView />
    ) : (
      <ErrorState error={q.error} onRetry={() => q.refetch()} />
    );
  return (
    <PageBody>
      <div className="mx-auto flex max-w-[794px] items-center justify-between gap-2">
        <Link
          href="/hr/payslips"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> My payslips
        </Link>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> Print or save as PDF
        </Button>
      </div>
      <PayslipDocument p={q.data} className="shadow-card" />
    </PageBody>
  );
}
