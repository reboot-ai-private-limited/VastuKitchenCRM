'use client';

import { PageBody, PageHeader } from '@/components/common/page-header';
import { ListRow, Panel } from '../ui/primitives';
import { REPORTS } from './report-screens';

/** `/hr/reports`: pick a report; each opens as a screen with filters, a grid and an export. */
export function ReportsView() {
  return (
    <PageBody>
      <PageHeader title="Reports" description="Select a report and export after filtering." />
      <Panel>
        {REPORTS.map((r) => (
          <ListRow key={r.slug} lead={r.id} title={r.title} sub={r.text} href={`/hr/reports/${r.slug}`} />
        ))}
      </Panel>
    </PageBody>
  );
}
