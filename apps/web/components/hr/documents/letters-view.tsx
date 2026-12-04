'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyPermissions } from '@/lib/api/access';
import { useLetters } from '@/lib/api/hr-letters';
import { formatDate } from '@/lib/format';
import type { Column, Row } from '@/lib/hr-report-grid';
import { ListRow, Panel } from '../ui/primitives';
import { ReportGrid } from '../reports/report-grid';

/** `/hr/documents` (prototype screen 10): the letters made so far, and the way to make one. */
export function LettersView() {
  const q = useLetters();
  const perms = useMyPermissions();
  const canEdit = perms.data?.employees.level === 'EDIT';
  const canTemplates = perms.data?.hrSettings.level !== undefined && perms.data.hrSettings.level !== 'NONE';
  const rows = useMemo<Row[]>(
    () =>
      (q.data ?? []).map((l) => ({
        employee: l.employeeCode ? `${l.employeeCode} · ${l.employeeName}` : l.employeeName,
        document: l.templateName,
        date: formatDate(l.effectiveDate),
        status: l.status === 'ISSUED' ? 'Issued' : 'Draft',
        _id: l.id,
      })),
    [q.data],
  );
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'document', label: 'Document' },
    { key: 'date', label: 'Date' },
    { key: 'status', label: 'Status' },
  ];
  return (
    <PageBody>
      <PageHeader
        title="HR Documents"
        description="Generate and view employee letters."
        actions={
          canEdit && (
            <Button asChild>
              <Link href="/hr/documents/new">
                <Plus /> Generate letter
              </Link>
            </Button>
          )
        }
      />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isPending ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <ReportGrid
          rows={rows}
          columns={columns}
          file="hr-letters.csv"
          rowHref={(r) => `/hr/documents/${String(r['_id'])}`}
          filterBy={[
            { key: 'document', label: 'Document' },
            { key: 'status', label: 'Status' },
          ]}
          empty="No letters yet. Use Generate letter to make the first one."
        />
      )}
      <Panel>
        {canEdit && <ListRow lead="10.1" title="Generate HR letter" sub="Select a template, employee and effective date." href="/hr/documents/new" />}
        {canTemplates && <ListRow lead="1.7.1" title="Letter templates" sub="Maintain approved reusable HR letter formats." href="/hr/masters?section=letterTemplates" />}
      </Panel>
    </PageBody>
  );
}
