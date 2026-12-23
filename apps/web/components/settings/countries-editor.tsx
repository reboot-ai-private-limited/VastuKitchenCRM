'use client';

import { createCountryBodySchema, type CountryDto } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCountries, useSaveCountry } from '@/lib/api/countries';
import { ApiError } from '@/lib/api/client';

const failed = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.');
const EMPTY = { name: '', code: '', dial: '+', digits: '' };

/** Settings → Countries: what a lead's country and a phone's dial code are picked from. */
export function CountriesEditor() {
  const countries = useCountries().data ?? [];
  const save = useSaveCountry();
  const [form, setForm] = useState(EMPTY);
  const set = (k: keyof typeof EMPTY, v: string) => setForm((f) => ({ ...f, [k]: v }));

  function add(e: React.FormEvent) {
    e.preventDefault();
    const parsed = createCountryBodySchema.safeParse(form);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      toast.error(`${String(issue.path[0])}: ${issue.message}`);
      return;
    }
    save.mutate(parsed.data, {
      onSuccess: () => {
        setForm(EMPTY);
        toast.success('Added');
      },
      onError: failed,
    });
  }

  return (
    <section className="bg-card shadow-card overflow-hidden rounded-xl border">
      <div className="bg-muted/70 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">Countries</h2>
        <p className="text-muted-foreground text-xs">
          Used for a lead’s country and for phone country codes. “Digits” is the length of a mobile
          number without the code. Archive one to stop offering it; saved numbers stay.
        </p>
      </div>
      <ul className="divide-y">
        {countries.map((c) => (
          <Row key={c.code} country={c} />
        ))}
      </ul>
      <form className="flex flex-wrap items-center gap-2 border-t p-3" onSubmit={add} noValidate>
        <Input aria-label="Country name" placeholder="Name, e.g. UAE" className="w-44" maxLength={60} value={form.name} onChange={(e) => set('name', e.target.value)} />
        <Input aria-label="Two-letter code" placeholder="AE" className="w-16 uppercase" maxLength={2} value={form.code} onChange={(e) => set('code', e.target.value)} />
        <Input aria-label="Dial code" placeholder="+971" className="w-24" maxLength={5} value={form.dial} onChange={(e) => set('dial', e.target.value)} />
        <Input aria-label="Digits in a mobile number" placeholder="Digits" inputMode="numeric" className="w-20" maxLength={2} value={form.digits} onChange={(e) => set('digits', e.target.value)} />
        <Button type="submit" size="sm" disabled={!form.name.trim() || save.isPending}>
          Add
        </Button>
      </form>
    </section>
  );
}

function Row({ country }: { country: CountryDto }) {
  const save = useSaveCountry();
  const [name, setName] = useState(country.name);
  const changed = name.trim() !== '' && name.trim() !== country.name;
  const patch = (body: { name?: string; archived?: boolean }) =>
    save.mutate(
      { code: country.code, patch: body },
      { onSuccess: () => toast.success('Saved'), onError: failed },
    );
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2">
      <Input aria-label={`Name of ${country.name}`} className="w-44" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <span className="text-muted-foreground tabular text-sm">
        {country.code} · {country.dial} · {country.digits} digits
      </span>
      {changed && (
        <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => patch({ name: name.trim() })}>
          Rename
        </Button>
      )}
      {country.archived && <span className="text-muted-foreground text-xs">Archived</span>}
      {/* India is the home country; Bhutan and Nepal may be switched off like any other. */}
      {country.code !== 'IN' && (
        <Button size="sm" variant="ghost" className="ml-auto" disabled={save.isPending} onClick={() => patch({ archived: !country.archived })}>
          {country.archived ? 'Restore' : 'Archive'}
        </Button>
      )}
    </li>
  );
}
