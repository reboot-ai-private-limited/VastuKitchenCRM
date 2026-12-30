'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  changeEmployeePhoneSchema,
  formatInternationalPhone,
  type UserDto,
} from '@vastu/contracts';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PhoneInput } from '@/components/ui/phone-input';
import { api } from '@/lib/api/client';

export function EmployeePhone({ user, exited }: { user: UserDto; exited: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const change = useMutation({
    networkMode: 'always',
    mutationFn: (next: string | null) =>
      api(`/identity/users/${user.id}/phone`, {
        method: 'PUT',
        body: { previousPhone: user.phone, phone: next },
      }),
    onSuccess: async (_, next) => {
      setEditing(false);
      toast.success(next ? 'Mobile number changed' : 'Mobile number released');
      await Promise.all(
        ['hr', 'users', 'attendance'].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      );
    },
    onError: (e) => setError(e.message),
  });
  function submit(next: string | null) {
    const parsed = changeEmployeePhoneSchema.safeParse({ previousPhone: user.phone, phone: next });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the number.');
    const value = parsed.data.phone;
    if (value === user.phone) return setError('Enter a different number.');
    const prompt = value
      ? `Change ${user.name}’s login number to ${formatInternationalPhone(value)}?`
      : `Release ${user.phone} from ${user.name} for reassignment?`;
    if (window.confirm(prompt + ' This signs the employee out on all devices.')) {
      setError('');
      change.mutate(value);
    }
  }
  return (
    <section className="bg-card space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">Mobile number</h3>
          <p className="text-muted-foreground text-sm">
            {user.phone ? formatInternationalPhone(user.phone) : 'No number assigned'}
          </p>
        </div>
        {!editing && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPhone('');
              setError('');
              setEditing(true);
            }}
          >
            Change mobile number
          </Button>
        )}
      </div>
      {editing && (
        <div className="space-y-3">
          <label htmlFor="replacement-phone" className="text-sm font-medium">
            New mobile number
          </label>
          <PhoneInput
            id="replacement-phone"
            value={phone}
            onChange={setPhone}
            disabled={change.isPending}
          />
          <p className="text-muted-foreground text-sm">
            Verify the new number belongs to this employee. Saving signs them out and frees their
            previous number.
          </p>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={change.isPending || !phone} onClick={() => submit(phone)}>
              Save number
            </Button>
            {exited && user.phone && (
              <Button variant="outline" disabled={change.isPending} onClick={() => submit(null)}>
                Release number without replacement
              </Button>
            )}
            <Button variant="ghost" disabled={change.isPending} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
