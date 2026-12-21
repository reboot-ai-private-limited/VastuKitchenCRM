'use client';

import { SIGN_IN_FILTERS, type SignInFilter, type SignInKind } from '@vastu/contracts';
import { Search, Smartphone } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useSignIns } from '@/lib/api/sign-ins';
import { useAuth } from '@/lib/auth';
import { relativeAge } from '@/lib/format';
import { formatPhone } from '@/lib/leads';
import { FILTER_LABEL, STATUS_LABEL, STATUS_TONE } from '@/lib/sign-ins';
import { cn } from '@/lib/utils';

/** Who has signed in, on the web or the app. Admin: both lists; Office: customers; HR: staff. */
export function SignInsView() {
  const { user } = useAuth();
  if (!user) return null;
  return <SignIns kinds={user.role === 'ADMIN' ? ['customer', 'staff'] : user.role === 'HR' ? ['staff'] : ['customer']} />;
}

function SignIns({ kinds }: { kinds: SignInKind[] }) {
  const [kind, setKind] = useState<SignInKind>(kinds[0]!);
  const [filter, setFilter] = useState<SignInFilter>('all');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);

  const q = useSignIns(kind, filter, search, page);
  const data = q.data;
  const href = (id: string) => (kind === 'customer' ? `/customers/${id}` : `/hr/employees/${id}`);

  return (
    <PageBody>
      <PageHeader title="App access" description="Who signs in, from which number and device" />

      {kinds.length > 1 && (
        <div className="flex gap-2">
          {kinds.map((k) => (
            <Button
              key={k}
              size="sm"
              variant={k === kind ? 'default' : 'outline'}
              onClick={() => {
                setKind(k);
                setPage(1);
              }}
            >
              {k === 'customer' ? 'Customers' : 'Staff'}
            </Button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search by name or phone"
            placeholder="Search by name or phone"
            className="pl-8"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        {SIGN_IN_FILTERS.map((f) => (
          <Button
            key={f}
            size="sm"
            variant={f === filter ? 'secondary' : 'ghost'}
            aria-pressed={f === filter}
            onClick={() => {
              setFilter(f);
              setPage(1);
            }}
          >
            {FILTER_LABEL[f]}
            {data && <span className="text-muted-foreground tabular">{data.counts[f]}</span>}
          </Button>
        ))}
      </div>

      {q.isError && !data ? (
        <div className="bg-card shadow-card rounded-xl border">
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </div>
      ) : !data ? (
        <Skeleton className="h-64 w-full" />
      ) : data.items.length === 0 ? (
        <div className="bg-card shadow-card rounded-xl border">
          <EmptyState icon={Smartphone} title="Nobody here" description="Try another filter or search." />
        </div>
      ) : (
        <div className={cn(q.isPlaceholderData && 'opacity-60 transition-opacity')}>
          <div className="bg-card shadow-card overflow-hidden rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Access</TableHead>
                  <TableHead className="hidden sm:table-cell">Numbers</TableHead>
                  <TableHead className="hidden md:table-cell">Devices</TableHead>
                  <TableHead>Last seen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.userId}>
                    <TableCell>
                      <Link href={href(r.userId)} className="block font-semibold hover:underline">
                        {r.name}
                      </Link>
                      <span className="text-muted-foreground tabular text-xs">
                        {formatPhone(r.numbers[0]!.phone)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_TONE[r.status])}>
                        {STATUS_LABEL[r.status]}
                      </span>
                    </TableCell>
                    <TableCell className="tabular hidden sm:table-cell">{r.numbers.length}</TableCell>
                    <TableCell className="tabular hidden md:table-cell">{r.deviceCount}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {r.lastSeenAt ? relativeAge(r.lastSeenAt) : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {data.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-end gap-2">
              <span className="text-muted-foreground tabular text-xs">
                Page {data.page} of {data.totalPages}
              </span>
              <Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={data.page >= data.totalPages} onClick={() => setPage(data.page + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      )}
    </PageBody>
  );
}
