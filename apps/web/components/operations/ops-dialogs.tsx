'use client';

import type { OpsMediaInputDto, OpsMoneyDto, OpsStageDto } from '@vastu/contracts';
import { Paperclip, TriangleAlert, X } from 'lucide-react';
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
import { useCompleteStage, useRaiseRequirement, useSetForecast } from '@/lib/api/operations';
import { formatINR } from '@/lib/format';
import { OPS_STAGE_LABEL, STAGE_ACTION, needsReason, shortDate, todayIso } from '@/lib/operations';
import { uploadOpsFile } from './ops-upload';
import { VoicePlayer } from '@/components/common/voice-player';
import { VoiceRecorder } from './voice-recorder';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** Set the first date freely; moving it needs a reason, and the Admins hear about it. */
export function ForecastDialog({
  projectId,
  stage,
  onClose,
}: {
  projectId: string;
  stage: OpsStageDto;
  onClose: () => void;
}) {
  const set = useSetForecast(projectId);
  const [date, setDate] = useState(stage.forecastOn ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const moving = date !== '' && needsReason(stage.forecastOn, date);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!date) return setError('Pick a date.');
    if (moving && reason.trim().length < 3) return setError('Say why the date is moving.');
    setError(null);
    set.mutate(
      {
        stage: stage.key,
        body: { forecastOn: date, ...(moving ? { reason: reason.trim() } : {}) },
      },
      {
        onSuccess: () => {
          toast.success(moving ? 'Date moved. Admins have been told.' : 'Forecast saved');
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !set.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{OPS_STAGE_LABEL[stage.key]}: forecast date</DialogTitle>
            <DialogDescription>
              {stage.forecastOn
                ? `Currently ${shortDate(stage.forecastOn)}${stage.slips ? `, moved ${stage.slips}× already` : ''}.`
                : 'When will this stage be done?'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="ops-date">Forecast date</Label>
            <Input
              id="ops-date"
              type="date"
              min={stage.forecastOn ? undefined : todayIso()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          {moving && (
            <>
              <p className="bg-warning-soft text-warning flex items-start gap-2 rounded-md p-3 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                Admins and the next team will be notified that this date moved.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="ops-reason">Reason *</Label>
                <Textarea
                  id="ops-reason"
                  rows={3}
                  maxLength={500}
                  placeholder="e.g. Laminate delivery delayed by supplier"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </>
          )}
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={set.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={set.isPending}>
              {set.isPending ? 'Saving…' : moving ? 'Move date' : 'Save date'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mark a stage done. For PAYMENT this is "Clear for dispatch": it shows paid and balance, and asks
 * why when nothing has been recorded. Handover warns that it closes the project.
 */
export function CompleteDialog({
  projectId,
  stage,
  money,
  onClose,
}: {
  projectId: string;
  stage: OpsStageDto;
  money?: OpsMoneyDto | null;
  onClose: () => void;
}) {
  const complete = useCompleteStage(projectId);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isPayment = stage.key === 'PAYMENT';
  const nothingPaid = isPayment && (money?.payments.length ?? 0) === 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (nothingPaid && !note.trim())
      return setError('No payment is recorded. Say why it can go anyway.');
    setError(null);
    complete.mutate(
      { stage: stage.key, body: note.trim() ? { note: note.trim() } : {} },
      {
        onSuccess: () => {
          toast.success(isPayment ? 'Cleared for dispatch' : `${OPS_STAGE_LABEL[stage.key]} done`);
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !complete.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {isPayment ? 'Clear for dispatch' : `${STAGE_ACTION[stage.key]}`}
            </DialogTitle>
            <DialogDescription>
              {isPayment
                ? 'Dispatch and Installation join the job and are told it is ready, never anything about money.'
                : stage.key === 'HANDOVER'
                  ? 'This closes the project. It needs the Final Delivery post with photos.'
                  : 'The next team is told the job is ready for them.'}
            </DialogDescription>
          </DialogHeader>
          {isPayment && money && (
            <dl className="bg-muted grid grid-cols-3 gap-2 rounded-lg p-3 text-sm">
              <div>
                <dt className="text-muted-foreground text-xs">Order value</dt>
                <dd className="tabular font-semibold">
                  {money.orderValue === null ? '—' : formatINR(money.orderValue)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Received</dt>
                <dd className="tabular text-success font-semibold">{formatINR(money.paid)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Balance</dt>
                <dd className="tabular font-semibold">
                  {money.balance === null ? '—' : formatINR(money.balance)}
                </dd>
              </div>
            </dl>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="done-note">
              {nothingPaid ? 'Why it can go without payment *' : 'Note'}
            </Label>
            <Textarea
              id="done-note"
              rows={2}
              maxLength={500}
              placeholder={isPayment ? 'e.g. Balance 10% due on handover' : undefined}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={complete.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={complete.isPending}>
              {complete.isPending ? 'Saving…' : STAGE_ACTION[stage.key]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface Pending {
  file: File;
  seconds?: number;
  /** A local URL to preview it before upload (photos, video, voice notes). */
  preview: string;
}

const pending = (file: File, seconds?: number): Pending => ({
  file,
  preview: URL.createObjectURL(file),
  ...(seconds !== undefined ? { seconds } : {}),
});

/** Something more the site needs: a note plus photos, videos, files or a voice note. */
export function RequirementDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const raise = useRaiseRequirement(projectId);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Pending[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = uploading || raise.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() && files.length === 0)
      return setError('Add a note, photo, video or voice note.');
    setError(null);
    let media: OpsMediaInputDto[] = [];
    try {
      setUploading(true);
      media = await Promise.all(files.map((f) => uploadOpsFile(projectId, f.file, f.seconds)));
    } catch (err) {
      setUploading(false);
      return setError(err instanceof Error ? err.message : 'Upload failed.');
    }
    setUploading(false);
    raise.mutate(
      { text: text.trim(), media },
      {
        onSuccess: () => {
          toast.success('Requirement added. The team has been told.');
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Additional requirement</DialogTitle>
            <DialogDescription>
              What else the site needs. Handover waits until every requirement is resolved.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="What is needed"
            rows={3}
            maxLength={2000}
            placeholder="e.g. Customer wants an extra loft shutter above the fridge"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" asChild disabled={busy}>
              <label className="cursor-pointer">
                <Paperclip /> Photo / video / file
                <input
                  type="file"
                  multiple
                  accept="image/*,video/*,audio/*,.pdf,.xlsx,.xls,.csv,.doc,.docx"
                  className="sr-only"
                  onChange={(e) => {
                    const picked = [...(e.target.files ?? [])].map((file) => pending(file));
                    setFiles((cur) => [...cur, ...picked].slice(0, 20));
                    e.target.value = '';
                  }}
                />
              </label>
            </Button>
            <VoiceRecorder
              disabled={busy}
              onRecorded={(file, seconds) => setFiles((cur) => [...cur, pending(file, seconds)])}
            />
          </div>
          {files.length > 0 && (
            <ul className="space-y-1 text-sm">
              {files.map((f, i) => (
                <li
                  key={f.preview}
                  className="flex items-center justify-between gap-2 rounded-md border p-1.5"
                >
                  {f.file.type.startsWith('audio/') ? (
                    <VoicePlayer url={f.preview} durationSec={f.seconds ?? null} />
                  ) : (
                    <span className="flex min-w-0 items-center gap-2">
                      {f.file.type.startsWith('image/') && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.preview} alt="" className="size-10 rounded object-cover" />
                      )}
                      <span className="truncate">{f.file.name}</span>
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${f.file.name}`}
                    className="text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      URL.revokeObjectURL(f.preview);
                      setFiles((cur) => cur.filter((_, j) => j !== i));
                    }}
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {uploading ? 'Uploading…' : raise.isPending ? 'Saving…' : 'Add requirement'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
