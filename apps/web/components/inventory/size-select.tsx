'use client';

import { useState } from 'react';
import { SearchSelect, type SearchOption } from './search-select';

/** A product dropdown with a search box, for a list that is already loaded. */
export function SizeSelect({
  id,
  value,
  options,
  placeholder = 'Pick a product',
  onPick,
}: {
  id?: string;
  value: string;
  /** Include an option with id '' to offer "all" or "none". */
  options: SearchOption[];
  placeholder?: string;
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const found = term ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(term)) : options;
  return (
    <SearchSelect
      {...(id ? { id } : {})}
      value={options.find((o) => o.id === value)?.label ?? ''}
      placeholder={placeholder}
      search={search}
      onSearch={setSearch}
      options={found}
      onPick={(o) => onPick(o.id)}
      onOpenChange={(open) => !open && setSearch('')}
    />
  );
}
