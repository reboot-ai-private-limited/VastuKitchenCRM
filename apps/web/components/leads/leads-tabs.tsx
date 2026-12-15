'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { leadPermissions } from '@/lib/leads';
import { cn } from '@/lib/utils';

/** "Leads" and "Leads pool". The pool tab is only for Admin and Sales leaders. */
export function LeadsTabs({ active, poolCount }: { active: 'leads' | 'pool'; poolCount?: number }) {
  const { user } = useAuth();
  if (!leadPermissions(user?.role, user?.isLead).pool) return null;
  const tab = (on: boolean) =>
    cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', on ? 'border-primary text-foreground' : 'text-muted-foreground hover:text-foreground border-transparent');
  return (
    <nav aria-label="Leads sections" className="flex gap-1 border-b">
      <Link href="/leads" className={tab(active === 'leads')} aria-current={active === 'leads' ? 'page' : undefined}>
        Leads
      </Link>
      <Link href="/leads/pool" className={tab(active === 'pool')} aria-current={active === 'pool' ? 'page' : undefined}>
        Leads pool{poolCount ? <span className="bg-primary/10 text-primary tabular ml-1.5 rounded-full px-1.5 text-xs">{poolCount}</span> : null}
      </Link>
    </nav>
  );
}
