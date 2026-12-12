'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { UpdateEmployeeProfileBodyDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api/client';
import { useRefreshOnboarding } from '@/lib/api/hr-onboarding';

/** A titled group of fields, two to a row (the prototype's form sections). */
export function FormSection({
  title,
  note,
  children,
  cols = 2,
}: {
  title: string;
  note?: string;
  children: ReactNode;
  cols?: 1 | 2 | 3;
}) {
  return (
    <fieldset className="space-y-3 border-t pt-4 first:border-t-0 first:pt-0">
      <legend className="float-left w-full text-sm font-semibold">
        {title} {note && <span className="text-muted-foreground font-normal">· {note}</span>}
      </legend>
      <div className={`clear-both grid gap-3 ${cols === 1 ? '' : cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>{children}</div>
    </fieldset>
  );
}

/**
 * Wrap an onboarding form in this to use it as an edit-in-place form on a profile: the footer then
 * reads Cancel and Save (no Back, no draft, no arrow).
 */
const InlineEditContext = createContext<{ onCancel: () => void } | null>(null);
export function InlineEdit({ onCancel, children }: { onCancel: () => void; children: ReactNode }) {
  return <InlineEditContext.Provider value={{ onCancel }}>{children}</InlineEditContext.Provider>;
}

/** Back, Save draft, Save & continue: the same on every step. */
export function StepFooter({
  back,
  busy,
  onSaveDraft,
  continueLabel = 'Save & continue',
}: {
  back?: (() => void) | undefined;
  busy: boolean;
  /** Saves and stays on the step. */
  onSaveDraft?: (() => void) | undefined;
  continueLabel?: string;
}) {
  const inline = useContext(InlineEditContext);
  if (inline)
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
        <Button type="button" variant="ghost" onClick={inline.onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      {back && (
        <Button type="button" variant="ghost" onClick={back} disabled={busy}>
          ← Back
        </Button>
      )}
      <span className="flex-1" />
      {onSaveDraft && (
        <Button type="button" variant="outline" onClick={onSaveDraft} disabled={busy}>
          Save draft
        </Button>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : `${continueLabel} →`}
      </Button>
    </div>
  );
}

export function ErrorBanner({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
      {text}
    </p>
  ) : null;
}

/**
 * Saves part of the profile by id. `run` is the submit handler body: it reports field errors and a
 * banner, and calls `then` when the save went through. Draft saves stay on the step.
 */
export function useProfileSave(userId: string | null) {
  const refresh = useRefreshOnboarding();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);

  async function save(body: UpdateEmployeeProfileBodyDto, id: string | null = userId): Promise<boolean> {
    if (!id) return false;
    setBusy(true);
    setBanner(null);
    setErrors({});
    try {
      await api(`/hr/employees/${id}/profile`, { method: 'PUT', body });
      await refresh();
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        setBanner(Object.keys(err.fieldErrors).length ? 'Fix the marked fields.' : err.message);
      } else setBanner('Something went wrong. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  const saved = () => toast.success('Saved');
  return { save, busy, setBusy, errors, setErrors, banner, setBanner, saved };
}
