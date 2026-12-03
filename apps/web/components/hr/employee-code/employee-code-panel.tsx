'use client';

import { DEFAULT_EMPLOYEE_CODE_CONFIG, employeeCodeConfigSchema } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import {
  useEmployeeCodeConfig,
  useNextEmployeeCode,
  useSaveEmployeeCodeConfig,
} from '@/lib/api/hr-settings';
import { exampleCodes } from '@/lib/hr-employee-code';

/** HR settings → Employee code: the prefix and number width new codes are made with. */
export function EmployeeCodePanel({ canEdit }: { canEdit: boolean }) {
  const q = useEmployeeCodeConfig();
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Employee code</h2>
        <p className="text-muted-foreground max-w-prose text-sm">
          New employees get the next free code suggested, such as VK001, VK002. It can be changed
          for any one person.
        </p>
      </div>
      {q.isPending ? (
        <Skeleton className="h-40 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <CodeForm key={`${q.data.prefix}/${q.data.width}`} initial={q.data} canEdit={canEdit} />
      )}
    </div>
  );
}

function CodeForm({
  initial,
  canEdit,
}: {
  initial: { prefix: string; width: number };
  canEdit: boolean;
}) {
  const save = useSaveEmployeeCodeConfig();
  const next = useNextEmployeeCode();
  const [prefix, setPrefix] = useState(initial.prefix);
  const [width, setWidth] = useState(String(initial.width));
  const [error, setError] = useState<string | null>(null);
  const parsed = employeeCodeConfigSchema.safeParse({ prefix, width: Number(width) });
  const dirty = prefix !== initial.prefix || Number(width) !== initial.width;

  return (
    <form
      className="bg-card space-y-4 rounded-xl border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!parsed.success)
          return setError(parsed.error.issues[0]?.message ?? 'Check the values.');
        setError(null);
        save.mutate(parsed.data, {
          onSuccess: () => toast.success('Saved'),
          onError: (err) =>
            setError(err instanceof ApiError ? err.message : 'Something went wrong.'),
        });
      }}
    >
      <div className="grid max-w-sm grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="code-prefix" className="text-xs font-medium">
            Starts with
          </Label>
          <Input
            id="code-prefix"
            disabled={!canEdit}
            maxLength={8}
            className="uppercase"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value.toUpperCase())}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="code-width" className="text-xs font-medium">
            Number of digits
          </Label>
          <Input
            id="code-width"
            disabled={!canEdit}
            inputMode="numeric"
            value={width}
            onChange={(e) => setWidth(e.target.value)}
          />
        </div>
      </div>
      <p className="text-sm">
        Looks like{' '}
        <span className="font-medium tabular-nums">
          {parsed.success ? exampleCodes(parsed.data, 3).join(', ') : '…'}
        </span>
        {next.data && (
          <span className="text-muted-foreground">
            {' '}
            · the next free code now is {next.data.code}
          </span>
        )}
      </p>
      {prefix !== DEFAULT_EMPLOYEE_CODE_CONFIG.prefix && initial.prefix === prefix && (
        <p className="text-muted-foreground text-xs">
          Existing codes with another prefix keep theirs and are not counted.
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      {canEdit && (
        <Button type="submit" disabled={!dirty || save.isPending}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      )}
    </form>
  );
}
