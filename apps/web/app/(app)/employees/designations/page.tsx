import { redirect } from 'next/navigation';

/** Designations moved next to the rules that depend on them. */
export default function DesignationsPage(): never {
  redirect('/hr-settings?section=designations');
}
