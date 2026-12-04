import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { AttendanceView } from '@/components/hr/attendance-view';

/** Every staff role with attendance access may open this: board/range when EDIT, own month otherwise. */
export default function AttendancePage() {
  return (
    <SectionGate section="attendance">
      <Suspense>
        <AttendanceView />
      </Suspense>
    </SectionGate>
  );
}
