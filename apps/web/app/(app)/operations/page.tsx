import { redirect } from 'next/navigation';

/** Production lives inside each project now (its Production tab). Old links land on Projects. */
export default function OperationsPage() {
  redirect('/projects');
}
