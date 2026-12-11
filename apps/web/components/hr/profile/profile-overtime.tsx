'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { EmployeeOvertimeDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client';
import { useSaveEmployeeProfile } from '@/lib/api/hr-settings';
import { OvertimeField, overtimeBodyOf, overtimeDraftOf, overtimeText, type OvertimeDraft } from '../onboarding/overtime-field';

/** One person's overtime on their profile: shown, and changed in place by someone who can edit. */
export function ProfileOvertime({ userId, overtime, canEdit }: { userId: string; overtime: EmployeeOvertimeDto; canEdit: boolean }) {
  const save = useSaveEmployeeProfile(userId);
  const [draft, setDraft] = useState<OvertimeDraft | null>(null);
  const [error, setError] = useState<string | undefined>();

  if (!draft)
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-xs font-semibold">Overtime</span>
        <span className="bg-muted/40 rounded-[7px] border px-2.5 py-2">{overtimeText(overtime)}</span>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => setDraft(overtimeDraftOf(overtime))}>
            Change overtime
          </Button>
        )}
      </div>
    );

  function submit() {
    const o = overtimeBodyOf(draft!);
    if ('error' in o) return setError(o.error);
    setError(undefined);
    save.mutate(
      { overtime: o.value },
      {
        onSuccess: () => {
          toast.success('Saved');
          setDraft(null);
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }
  return (
    <div className="space-y-3">
      <div className="grid max-w-xl gap-3 sm:grid-cols-2">
        <OvertimeField value={draft} onChange={setDraft} error={error} idPrefix="prof-ot" />
      </div>
      {error && draft.type !== 'CUSTOM' && <p className="text-danger text-sm">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" disabled={save.isPending} onClick={submit}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
