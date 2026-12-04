'use client';

import { PageBody, PageHeader } from '@/components/common/page-header';
import { useRegularizations } from '@/lib/api/hr-attendance';
import { CorrectionsInbox } from './corrections';

/** Attendance → Corrections: missing punches and day changes people have asked for. */
export function CorrectionsScreen() {
  const q = useRegularizations('inbox', 'PENDING');
  return (
    <PageBody>
      <PageHeader
        title="Corrections"
        description="Missing punches and day changes people asked for. Approving writes the corrected day; the original punches stay on record."
      />
      <CorrectionsInbox />
      {!q.isPending && (q.data?.length ?? 0) === 0 && (
        <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">
          Nothing waiting for you.
        </p>
      )}
    </PageBody>
  );
}
