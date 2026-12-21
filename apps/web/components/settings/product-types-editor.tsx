'use client';

import type { ProductTypeDto } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/client';
import { useProductTypes, useSaveProductType } from '@/lib/api/product-types';

const failed = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.');

/** Settings → Product types: the one list behind lead interests, customer tags and proposal types. */
export function ProductTypesEditor() {
  const { types } = useProductTypes();
  const save = useSaveProductType();
  const [name, setName] = useState('');

  const add = () =>
    save.mutate(
      { name: name.trim() },
      { onSuccess: () => { setName(''); toast.success('Added'); }, onError: failed },
    );

  return (
    <section className="bg-card shadow-card overflow-hidden rounded-xl border">
      <div className="bg-muted/70 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">Product types</h2>
        <p className="text-muted-foreground text-xs">
          Used for lead interests, customer tags and proposal types. Archive one to stop offering it; old records keep it.
        </p>
      </div>
      <ul className="divide-y">
        {types.map((t) => (
          <Row key={t.key} type={t} />
        ))}
      </ul>
      <form
        className="flex items-center gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) add();
        }}
      >
        <Input aria-label="New product type" placeholder="New type, e.g. Pooja unit" className="max-w-xs" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" size="sm" disabled={!name.trim() || save.isPending}>
          Add
        </Button>
      </form>
    </section>
  );
}

function Row({ type }: { type: ProductTypeDto }) {
  const save = useSaveProductType();
  const [name, setName] = useState(type.name);
  const changed = name.trim() !== '' && name.trim() !== type.name;
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2">
      <Input aria-label={`Name of ${type.name}`} className="max-w-xs" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      {changed && (
        <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => save.mutate({ key: type.key, patch: { name: name.trim() } }, { onSuccess: () => toast.success('Renamed'), onError: failed })}>
          Rename
        </Button>
      )}
      {type.archived && <span className="text-muted-foreground text-xs">Archived</span>}
      <Button size="sm" variant="ghost" className="ml-auto" disabled={save.isPending} onClick={() => save.mutate({ key: type.key, patch: { archived: !type.archived } }, { onError: failed })}>
        {type.archived ? 'Restore' : 'Archive'}
      </Button>
    </li>
  );
}
