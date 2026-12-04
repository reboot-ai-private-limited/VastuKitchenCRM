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

function TypeDialog({ type, onClose }: { type: HrDocTypeDto | null; onClose: () => void }) {
  const save = useSaveDocType(type?.id ?? null);
  const fixed = type?.custom === true;
  const [name, setName] = useState(type?.name ?? '');
  const [hasNumber, setHasNumber] = useState(type?.hasNumber ?? false);
  const [numberLabel, setNumberLabel] = useState(type?.numberLabel ?? '');
  const [numberPattern, setNumberPattern] = useState(type?.numberPattern ?? '');
  const [min, setMin] = useState(String(type?.minImages ?? 1));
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
      numberPattern: hasNumber && numberPattern.trim() ? numberPattern : null,
      minImages: Number(min),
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
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="dt-min" className="text-xs font-medium">
                Fewest images
              </Label>
              <Input
                id="dt-min"
                inputMode="numeric"
                value={min}
                onChange={(e) => setMin(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="dt-max" className="text-xs font-medium">
                Most images
              </Label>
              <Input
                id="dt-max"
                inputMode="numeric"
                value={max}
                onChange={(e) => setMax(e.target.value)}
              />
            </div>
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
                      Must match (optional)
                    </Label>
                    <Input
                      id="dt-pattern"
                      maxLength={120}
                      placeholder="^\d{12}$"
                      value={numberPattern}
                      onChange={(e) => setNumberPattern(e.target.value)}
                    />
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
