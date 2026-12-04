'use client';

import { LETTER_PLACEHOLDERS, saveLetterTemplateBodySchema, type LetterTemplateDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { useLetterTemplates, useSaveLetterTemplate } from '@/lib/api/hr-letters';
import { unknownPlaceholders } from '@/lib/hr-letters';
import { cn } from '@/lib/utils';
import { Panel } from '../ui/primitives';

/** HR Masters → Document templates → Letter templates (prototype 1.7.1). */
export function LetterTemplatesPanel({ canEdit }: { canEdit: boolean }) {
  const q = useLetterTemplates();
  const [editing, setEditing] = useState<LetterTemplateDto | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Letter templates</h2>
          <p className="text-muted-foreground max-w-prose text-sm">Approved, reusable wording for HR letters. Words in double braces, like {'{{employee_name}}'}, are filled from the employee&apos;s record.</p>
        </div>
        {canEdit && (
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add letter template
          </Button>
        )}
      </div>
      {q.isPending ? (
        <Skeleton className="h-48 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Template</TableHead>
                <TableHead>Approved by</TableHead>
                <TableHead>Starts with</TableHead>
                <TableHead className="w-px">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className={cn('font-medium', !t.active && 'text-muted-foreground line-through')}>
                    {t.name} {!t.active && <Badge variant="outline">Off</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{t.approver ?? '—'}</TableCell>
                  <TableCell className="text-muted-foreground max-w-xs truncate text-xs">{t.body.replace(/\s+/g, ' ')}</TableCell>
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
      {editing && <TemplateDialog key={editing === 'new' ? 'new' : editing.id} template={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TemplateDialog({ template, onClose }: { template: LetterTemplateDto | null; onClose: () => void }) {
  const save = useSaveLetterTemplate(template?.id ?? null);
  const [name, setName] = useState(template?.name ?? '');
  const [body, setBody] = useState(template?.body ?? '');
  const [approver, setApprover] = useState(template?.approver ?? '');
  const [active, setActive] = useState(template?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const odd = unknownPlaceholders(body);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = saveLetterTemplateBodySchema.safeParse({ name, body, approver: approver.trim() || null, active });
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
      <DialogContent className="max-w-2xl">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{template ? 'Edit letter template' : 'Add letter template'}</DialogTitle>
            <DialogDescription>Changing a template does not change letters already made from it.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lt-name">Name</Label>
              <Input id="lt-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lt-approver">Approved by</Label>
              <Input id="lt-approver" value={approver} onChange={(e) => setApprover(e.target.value)} placeholder="HR / Admin" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lt-body">Wording</Label>
            <Textarea id="lt-body" rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
            <p className="text-muted-foreground text-xs">
              Words you can use:{' '}
              {LETTER_PLACEHOLDERS.map((p) => (
                <button key={p} type="button" className="text-primary mr-1.5 underline-offset-2 hover:underline" onClick={() => setBody((b) => `${b}{{${p}}}`)}>
                  {`{{${p}}}`}
                </button>
              ))}
            </p>
            {odd.length > 0 && <p className="text-warning text-xs">Not a known word, so it will print as a blank: {odd.map((o) => `{{${o}}}`).join(', ')}</p>}
          </div>
          <div className="flex items-center gap-2">
            <Switch id="lt-active" checked={active} onCheckedChange={setActive} />
            <Label htmlFor="lt-active" className="font-normal">Available when generating letters</Label>
          </div>
          {error && <p role="alert" className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
