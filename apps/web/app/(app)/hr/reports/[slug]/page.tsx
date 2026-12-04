import { SectionGate } from '@/components/common/section-gate';
import { ReportScreen } from '@/components/hr/reports/report-screens';

export default async function ReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <SectionGate section="employees">
      <ReportScreen slug={slug} />
    </SectionGate>
  );
}
