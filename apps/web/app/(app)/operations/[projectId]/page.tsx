'use client';

import { useParams } from 'next/navigation';
import { OpsJob } from '@/components/operations/ops-job';

export default function OperationsJobPage() {
  const { projectId } = useParams<{ projectId: string }>();
  return <OpsJob projectId={projectId} />;
}
