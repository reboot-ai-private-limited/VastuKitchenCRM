'use client';

import type { UserDto } from '@vastu/contracts';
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
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import { useCreateAccount, useDeleteAccount, useSetEmployeePassword, useUpdateEmployee } from '@/lib/api/hr';
import { useAuth } from '@/lib/auth';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** A login-only person: an Admin with no payroll or attendance. Employees are never one of these. */
export const isLoginOnly = (u: UserDto) => u.attendanceType === null && u.onboarding === null;

/**
 * Super admin only (the server enforces it). Adds an Admin: a login with no payroll, attendance
 * or documents. The admin sets the password and shares it themselves.
 */
export function AccountDialog({ onClose }: { onClose: () => void }) {
  const { user: me } = useAuth();
  const create = useCreateAccount();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isLead, setIsLead] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const invalid = !name.trim() || phone.replace(/\D/g, '').length < 10 || password.length < 8;
  return (
    <Dialog open onOpenChange={(o) => !o && !create.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add admin</DialogTitle>
          <DialogDescription>
            A login only: no payroll, attendance or documents. For someone who is paid, use Add
            employee.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid) return;
            setError(null);
            create.mutate(
              { name, phone, role: 'ADMIN', isLead, password },
              {
                onSuccess: () => {
                  toast.success(`${name.trim()} can now sign in as Admin`);
                  onClose();
                },
                onError: (err) => setError(message(err)),
              },
            );
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="acc-name">Name</Label>
            <Input id="acc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="acc-phone">Phone</Label>
            <Input id="acc-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="acc-pw">Password</Label>
            <Input
              id="acc-pw"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">At least 8 characters. Share it with them yourself.</p>
          </div>
          {me?.isLead && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={isLead} onCheckedChange={setIsLead} />
              Super admin (can add and remove other admins)
            </label>
          )}
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={invalid || create.isPending}>
              {create.isPending ? 'Creating…' : 'Create admin'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Edit a login-only admin: name, Super admin, active, and a new password. */
export function EditAccountDialog({ user, onClose }: { user: UserDto; onClose: () => void }) {
  const { user: me } = useAuth();
  const update = useUpdateEmployee(user.id);
  const setPw = useSetEmployeePassword(user.id);
  const [name, setName] = useState(user.name);
  const [isLead, setIsLead] = useState(user.isLead);
  const [active, setActive] = useState(user.active);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const self = me?.id === user.id;
  const busy = update.isPending || setPw.isPending;
  const badPw = password !== '' && password.length < 8;
  const changed = name.trim() !== user.name || isLead !== user.isLead || active !== user.active || password !== '';
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {user.name}</DialogTitle>
          <DialogDescription>Login-only admin. Changing the password signs them out.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!changed || badPw || !name.trim()) return;
            setError(null);
            try {
              const patch: Record<string, unknown> = {};
              if (name.trim() !== user.name) patch['name'] = name.trim();
              if (isLead !== user.isLead) patch['isLead'] = isLead;
              if (active !== user.active) patch['active'] = active;
              if (Object.keys(patch).length) await update.mutateAsync(patch);
              if (password) await setPw.mutateAsync({ password });
              toast.success('Saved');
              onClose();
            } catch (err) {
              setError(message(err));
            }
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="ea-name">Name</Label>
            <Input id="ea-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ea-pw">New password</Label>
            <Input
              id="ea-pw"
              type="password"
              autoComplete="new-password"
              placeholder="Leave empty to keep the current one"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={badPw}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={isLead} onCheckedChange={setIsLead} disabled={self || !me?.isLead} />
            Super admin
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={active} onCheckedChange={setActive} disabled={self} />
            Active
          </label>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={!changed || badPw || !name.trim() || busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Removes a login-only admin made by mistake. Employees are never deleted, only deactivated. */
export function DeleteAccountDialog({ user, onClose }: { user: UserDto; onClose: () => void }) {
  const del = useDeleteAccount(user.id);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && !del.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {user.name}?</DialogTitle>
          <DialogDescription>
            The account is removed for good and they are signed out. The phone number can be used
            again.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={del.isPending}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={del.isPending}
            onClick={() =>
              del.mutate(undefined, {
                onSuccess: () => {
                  toast.success(`${user.name} deleted`);
                  onClose();
                },
                onError: (e) => setError(message(e)),
              })
            }
          >
            {del.isPending ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
