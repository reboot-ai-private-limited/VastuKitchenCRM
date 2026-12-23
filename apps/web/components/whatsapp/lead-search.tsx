'use client';

import type { LeadDto, PaginatedDto } from '@vastu/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useDebounced } from '@/hooks/use-debounced';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api/client';
import { useAuth } from '@/lib/auth';

/** Every number on a lead, with whose it is. */
export const numbersOf = (l: LeadDto) => [
  { label: 'Phone', phone: l.phone },
  ...(l.altPhone ? [{ label: 'Alternate', phone: l.altPhone }] : []),
  ...(l.otherPhones ?? []),
];

/** Finds a lead or customer by name or number, among the ones the person may message. */
export function LeadSearch({
  id,
  children,
}: {
  id: string;
  children: (lead: LeadDto) => ReactNode;
}) {
  const { user } = useAuth();
  const team = user?.role === 'ADMIN' || (user?.role === 'SALES' && user.isLead === true);
  const [text, setText] = useState('');
  const search = useDebounced(text.trim(), 300);
  const found = useQuery({
    queryKey: ['leads', 'whatsapp-recipients', search, team],
    enabled: search.length >= 2,
    queryFn: ({ signal }) =>
      api<PaginatedDto<LeadDto>>('/leads', {
        query: { search, pageSize: 8, assignedTo: team ? undefined : 'me' },
        signal,
      }),
  });
  return (
    <div className="space-y-2">
      <Input
        id={id}
        autoComplete="off"
        placeholder="Search name or number"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {search.length >= 2 && (
        <ul className="max-h-48 divide-y overflow-y-auto rounded-md border empty:hidden">
          {found.isLoading ? (
            <li className="text-muted-foreground p-2 text-sm">Searching…</li>
          ) : found.data?.items.length === 0 ? (
            <li className="text-muted-foreground p-2 text-sm">No lead or customer found.</li>
          ) : (
            found.data?.items.map((l) => (
              <li key={l.id} className="p-2">
                {children(l)}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
