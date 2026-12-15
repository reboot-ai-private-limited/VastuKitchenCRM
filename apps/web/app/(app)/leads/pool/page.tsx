import { redirect } from 'next/navigation';

/** The pool is now the Unassigned filter on the Leads page; old links still land there. */
export default function LeadsPoolPage() {
  redirect('/leads?assigned=unassigned');
}
