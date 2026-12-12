'use client';

import { saveHrDocTypeBodySchema, type HrDocTypeDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Panel, Pill } from '../ui/primitives';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import { useDocTypes, useSaveDocType } from '@/lib/api/hr-onboarding';
import { limitsText } from '@/lib/hr-documents';
import { cn } from '@/lib/utils';

/** HR settings → Documents: the kinds of document kept for each person. */
export function DocumentTypesPanel({ canEdit }: { canEdit: boolean }) {
  const q = useDocTypes();
  const [editing, setEditing] = useState<HrDocTypeDto | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Documents</h2>
          <p className="text-muted-foreground max-w-prose text-sm">
            The kinds of document kept for each employee: how many images each takes, whether it has
            a number (Aadhaar, PAN), and whether it is needed before someone goes live.
            &ldquo;Other&rdquo; lets HR type a name for anything else.
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add a document type
          </Button>
        )}
      </div>
      {q.isPending ? (
        <Skeleton className="h-64 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Files</TableHead>
                <TableHead>Required</TableHead>
                <TableHead className="w-px">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className={cn('font-medium', !t.active && 'text-muted-foreground line-through')}>
                    {t.name} {!t.active && <Badge variant="outline">Off</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground whitespace-normal text-xs">
                    {limitsText(t)}
                    {t.hasNumber && ` · asks for ${t.numberLabel ?? 'a number'}`}
                  </TableCell>
                  <TableCell>{t.required ? <Pill>Required</Pill> : <span className="text-muted-foreground">Optional</span>}</TableCell>
                  <TableCell>
                    {canEdit && (
                      <Button variant="ghost" size="sm" onClick={() => setEditing(t)}>
                        Edit
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
      {editing && (
        <TypeDialog
          key={editing === 'new' ? 'new' : editing.id}
          type={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

const PATTERNS = { DIGITS12: '^\\d{12}$', PAN: '^[A-Z]{5}[0-9]{4}[A-Z]$' } as const;

/** Which choice an saved pattern is: none, one of the two common ones, or custom. */
function patternChoice(saved: string | null): string {
  if (!saved) return 'NONE';
  if (saved === PATTERNS.DIGITS12) return 'DIGITS12';
  if (saved === PATTERNS.PAN) return 'PAN';
  return 'CUSTOM';
}
const patternOf = (choice: string, custom: string): string | null =>
  choice === 'DIGITS12' || choice === 'PAN'
    ? PATTERNS[choice]
    : choice === 'CUSTOM' && custom.trim()
      ? custom.trim()
      : null;

function TypeDialog({ type, onClose }: { type: HrDocTypeDto | null; onClose: () => void }) {
  const save = useSaveDocType(type?.id ?? null);
  const fixed = type?.custom === true;
  const [name, setName] = useState(type?.name ?? '');
  const [hasNumber, setHasNumber] = useState(type?.hasNumber ?? false);
  const [numberLabel, setNumberLabel] = useState(type?.numberLabel ?? '');
  const [pattern, setPattern] = useState<string>(patternChoice(type?.numberPattern ?? null));
  const [custom, setCustom] = useState(type?.numberPattern ?? '');
  const [max, setMax] = useState(String(type?.maxImages ?? 1));
  const [required, setRequired] = useState(type?.required ?? false);
  const [active, setActive] = useState(type?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = saveHrDocTypeBodySchema.safeParse({
      name,
      hasNumber,
      numberLabel: hasNumber && numberLabel.trim() ? numberLabel : null,
      numberPattern: hasNumber ? patternOf(pattern, custom) : null,
      // The fewest is kept as saved (never above the most); a new required type needs one.
      minImages: Math.min(type?.minImages ?? (required ? 1 : 0), Number(max) || 0),
      maxImages: Number(max),
      required,
      active,
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the values.');
    setError(null);
    save.mutate(parsed.data, {
      onSuccess: () => {
        toast.success('Saved');
        onClose();
      },
      onError: (err) => setError(err instanceof ApiError ? err.message : 'Something went wrong.'),
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{type ? `Edit ${type.name}` : 'Add a document type'}</DialogTitle>
            <DialogDescription>
              {fixed
                ? 'This one is named by hand for each document; only its limits and whether it is on can change.'
                : 'Changes apply to new uploads. Files already kept stay as they are.'}
            </DialogDescription>
          </DialogHeader>
          {!fixed && (
            <div className="space-y-1">
              <Label htmlFor="dt-name" className="text-xs font-medium">
                Name
              </Label>
              <Input
                id="dt-name"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="dt-max" className="text-xs font-medium">
              Most images
            </Label>
            <Input
              id="dt-max"
              inputMode="numeric"
              className="w-24"
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
          </div>
          {!fixed && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={hasNumber} onCheckedChange={setHasNumber} /> Has a number (e.g.
                Aadhaar number)
              </label>
              {hasNumber && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="dt-label" className="text-xs font-medium">
                      What it is called
                    </Label>
                    <Input
                      id="dt-label"
                      maxLength={40}
                      placeholder="Aadhaar number"
                      value={numberLabel}
                      onChange={(e) => setNumberLabel(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dt-pattern" className="text-xs font-medium">
                      Check the number
                    </Label>
                    <Select value={pattern} onValueChange={setPattern}>
                      <SelectTrigger id="dt-pattern">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">No check</SelectItem>
                        <SelectItem value="DIGITS12">12 digits (Aadhaar)</SelectItem>
                        <SelectItem value="PAN">PAN format</SelectItem>
                        <SelectItem value="CUSTOM">Custom pattern</SelectItem>
                      </SelectContent>
                    </Select>
                    {pattern === 'CUSTOM' && (
                      <Input
                        aria-label="Custom pattern"
                        maxLength={120}
                        placeholder="^\\d{12}$"
                        value={custom}
                        onChange={(e) => setCustom(e.target.value)}
                      />
                    )}
                  </div>
                </div>
              )}
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={required} onCheckedChange={setRequired} /> Required before they go
                live
              </label>
            </>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={active} onCheckedChange={setActive} /> On (offered when adding
            documents)
          </label>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
