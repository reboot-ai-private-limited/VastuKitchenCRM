'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Terms kept as one per line, edited as rows that can each be changed or removed. */
export function TermsList({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (terms: string) => void;
  disabled?: boolean | undefined;
}) {
  const rows = value === '' ? [] : value.split('\n');
  const save = (next: string[]) =>
    // A single empty row still has to be a row, not "no terms".
    onChange(next.length === 1 && next[0] === '' ? ' ' : next.join('\n'));
  return (
    <div className="space-y-2">
      {rows.map((term, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="text-muted-foreground w-5 text-right text-xs">{i + 1}.</span>
          <Input
            aria-label={`Term ${i + 1}`}
            maxLength={500}
            value={term === ' ' ? '' : term}
            disabled={disabled}
            onChange={(e) => save(rows.map((r, j) => (j === i ? e.target.value : r)))}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove term ${i + 1}`}
            disabled={disabled}
            onClick={() => onChange(rows.filter((_, j) => j !== i).join('\n'))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => onChange(value === '' ? ' ' : `${value}\n `)}
      >
        <Plus /> Add term
      </Button>
    </div>
  );
}

/** What is saved: blank rows dropped. */
export const cleanTerms = (terms: string): string =>
  terms
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean)
    .join('\n');
