import { redirect } from 'next/navigation';

/** Old links (and notifications sent before the move) open the project's Production tab. */
export default async function OperationsJobPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  redirect(`/projects/${projectId}?tab=production`);
}
