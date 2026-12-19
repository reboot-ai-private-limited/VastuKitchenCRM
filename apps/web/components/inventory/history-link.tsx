'use client';

import { History } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

/** "History": opens the audit log on this record. Admins only (the log itself is Super admin only). */
export function HistoryLink({ search }: { search: string }) {
  const { user } = useAuth();
  if (user?.role !== 'ADMIN') return null;
  return (
    <Button variant="outline" asChild>
      <Link href={`/audit-log?search=${encodeURIComponent(search)}`}>
        <History /> History
      </Link>
    </Button>
  );
}
