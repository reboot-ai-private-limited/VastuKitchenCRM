'use client';

import type { ProviderPersonDto } from '@vastu/contracts';
import { useState, type ReactNode } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useStaffOptions } from '@/lib/api/hr';
import { useProviderPeople } from '@/lib/api/hr-biometric';

interface Choice {
  id: string;
  name: string;
  detail: string;
  suggested: boolean;
}

function PickDialog({
  title,
  description,
  choices,
  state,
  onPick,
  onClose,
}: {
  title: string;
  description: string;
  choices: Choice[];
  /** Shown instead of the list while loading or after a failure. */
  state: ReactNode;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const shown = choices
    .filter((c) => !term || `${c.name} ${c.detail}`.toLowerCase().includes(term))
    .sort((a, b) => Number(b.suggested) - Number(a.suggested));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Input aria-label="Search" placeholder="Search by name or number" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        {state ?? (
          <ul className="max-h-80 divide-y overflow-y-auto rounded-md border text-sm">
            {shown.length === 0 && <li className="text-muted-foreground p-3">Nobody matches.</li>}
            {shown.map((c) => (
              <li key={c.id}>
                <button type="button" className="hover:bg-muted flex w-full items-center gap-3 px-3 py-2 text-left" onClick={() => onPick(c.id)}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.name}</span>
                    <span className="text-muted-foreground block text-xs">{c.detail}</span>
                  </span>
                  {c.suggested && <span className="text-success text-xs font-medium">Likely match</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** For one employee: which person at SalaryBox they are. */
export function PickProviderPerson({ userId, onPick, onClose }: { userId: string; onPick: (providerStaffId: string) => void; onClose: () => void }) {
  const q = useProviderPeople();
  const choices = (q.data ?? [])
    .filter((p) => !p.userId)
    .map((p) => ({
      id: p.providerStaffId,
      name: p.name,
      detail: p.phoneLast4 ? `Mobile ending ${p.phoneLast4}` : p.providerStaffId,
      suggested: p.suggestions.some((s) => s.userId === userId),
    }));
  return (
    <PickDialog
      title="Who are they on the machine?"
      description="People at SalaryBox who are not linked to anyone yet. Nothing is changed there."
      choices={choices}
      state={q.isPending ? <Skeleton className="h-40 w-full" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : null}
      onPick={onPick}
      onClose={onClose}
    />
  );
}

/** For one person on a machine: which of our employees they are. */
export function PickEmployee({ person, taken, onPick, onClose }: { person: ProviderPersonDto; taken: Set<string>; onPick: (userId: string) => void; onClose: () => void }) {
  const q = useStaffOptions();
  const choices = (q.data?.items ?? [])
    .filter((u) => !taken.has(u.id))
    .map((u) => ({
      id: u.id,
      name: u.name,
      detail: u.phone,
      suggested: person.suggestions.some((s) => s.userId === u.id),
    }));
  return (
    <PickDialog
      title={`Which employee is ${person.name}?`}
      description={person.phoneLast4 ? `Their mobile at SalaryBox ends in ${person.phoneLast4}.` : 'SalaryBox has no mobile number for them.'}
      choices={choices}
      state={q.isPending ? <Skeleton className="h-40 w-full" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : null}
      onPick={onPick}
      onClose={onClose}
    />
  );
}
