'use client';

import { STAFF_ROLES, type RoleName, type StaffRole } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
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
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { useCreateTodo } from '@/lib/api/todos';
import { useAuth } from '@/lib/auth';
import { ROLE_LABEL, parseRupees } from '@/lib/hr';

/** Something more the site needs: what, who does it, and (for payment people) what it costs. */
export function ExtraDialog({
  listId,
  initialTitle = '',
  onClose,
  onCreated,
}: {
  listId: () => Promise<string>;
  /** What was already typed in the add box. */
  initialTitle?: string;
  onClose: () => void;
  /** Opens it, to attach photos, files or a voice note. */
  onCreated: (todoId: string) => void;
}) {
  const { user } = useAuth();
  const create = useCreateTodo();
  const canCharge = ['ADMIN', 'ACCOUNTS'].includes(user?.role ?? '');
  const [title, setTitle] = useState(initialTitle);
  const [notes, setNotes] = useState('');
  const [team, setTeam] = useState<StaffRole | ''>('');
  const [charge, setCharge] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = charge.trim() ? parseRupees(charge) : null;
    if (parsed && !parsed.ok) return setError(parsed.error);
    setError(null);
    try {
      const made = await create.mutateAsync({
        listId: await listId(),
        title: title.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        siteRequirement: true,
        ...(team ? { team } : {}),
        ...(parsed?.ok && parsed.value > 0 ? { charge: parsed.value } : {}),
      });
      toast.success('Extra requirement added');
      onClose();
      onCreated(made.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t add it. Try again.');
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !create.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Extra requirement</DialogTitle>
            <DialogDescription>
              Anything more the site needs. You can attach photos, files or a voice note next.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="ex-title">What is needed? *</Label>
            <Input
              id="ex-title"
              autoFocus
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-notes">Description</Label>
            <Textarea
              id="ex-notes"
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-team">Who does it</Label>
            <select
              id="ex-team"
              className="border-input bg-card h-9 w-full rounded-md border px-3 text-sm"
              value={team}
              onChange={(e) => setTeam(e.target.value as StaffRole | '')}
            >
              <option value="">Decide later</option>
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r as RoleName]} team
                </option>
              ))}
            </select>
          </div>
          {canCharge && (
            <div className="space-y-1.5">
              <Label htmlFor="ex-charge">Charge to customer (₹)</Label>
              <Input
                id="ex-charge"
                inputMode="numeric"
                placeholder="Leave empty if free"
                value={charge}
                onChange={(e) => setCharge(e.target.value)}
              />
            </div>
          )}
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={!title.trim() || create.isPending}>
              {create.isPending ? 'Adding…' : 'Add'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
