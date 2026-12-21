'use client';

import { GATE_PASS_STATUS_LABEL, type GatePassDto } from '@vastu/contracts';
import { Download, Share2, Truck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, apiBlob } from '@/lib/api/client';
import { useCancelGatePass, useGoneOut } from '@/lib/api/gatepass';
import { formatDate } from '@/lib/format';
import { formatQty } from '@/lib/stocks';

export const failGate = (e: unknown, fallback: string) =>
  toast.error(e instanceof ApiError ? e.message : fallback);

const TONE = {
  ISSUED: 'bg-warning-soft text-warning',
  GONE_OUT: 'bg-success-soft text-success',
  CANCELLED: 'bg-secondary text-muted-foreground',
} as const;

const pdfOf = async (p: GatePassDto) =>
  new File([await apiBlob(`/gate-passes/${p.id}/pdf`)], `${p.number}.pdf`, {
    type: 'application/pdf',
  });

function save(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One pass: what is on it, the slip to hand over, and "Gone out" at the gate. */
export function GatePassCard({
  pass,
  askEverything = false,
}: {
  pass: GatePassDto;
  askEverything?: boolean;
}) {
  const goneOut = useGoneOut();
  const cancel = useCancelGatePass();
  const [asking, setAsking] = useState<'gone' | 'cancel' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function slip(share: boolean) {
    setBusy(true);
    try {
      const file = await pdfOf(pass);
      // On a phone this offers WhatsApp; elsewhere the file is saved.
      if (share && navigator.canShare?.({ files: [file] }))
        await navigator.share({ files: [file], title: pass.number });
      else save(file);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        failGate(e, 'The slip could not be made.');
    } finally {
      setBusy(false);
    }
  }

  const go = (everything?: boolean) =>
    goneOut.mutate(
      { id: pass.id, ...(everything === undefined ? {} : { everything }) },
      {
        onSuccess: () => {
          setAsking(null);
          toast.success(`${pass.number} marked gone out`);
        },
        onError: (e) => failGate(e, 'Couldn’t mark it.'),
      },
    );

  return (
    <article className="bg-card space-y-2 rounded-lg border p-3 text-sm" aria-label={pass.number}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{pass.number}</span>
        <Badge className={TONE[pass.status]}>{GATE_PASS_STATUS_LABEL[pass.status]}</Badge>
        <span className="text-muted-foreground ml-auto text-xs">{formatDate(pass.issuedAt)}</span>
      </div>
      <p className="font-medium">
        {pass.projectName}
        {pass.siteAddress && (
          <span className="text-muted-foreground font-normal"> · {pass.siteAddress}</span>
        )}
      </p>
      <ul className="bg-muted/60 rounded-md px-2.5 py-1.5">
        {pass.items.map((i, n) => (
          <li key={n} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{i.label}</span>
            <span className="shrink-0 font-medium">
              {formatQty(i.quantity)} {i.unit}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs">
        Taken by {pass.carrierName}
        {pass.carrierPhone && `, ${pass.carrierPhone}`}
        {pass.vehicleNo && ` · ${pass.vehicleNo}`} · made by {pass.issuedBy.name}
        {pass.goneOut && ` · gone out ${formatDate(pass.goneOut.at)} (${pass.goneOut.by.name})`}
      </p>
      {pass.note && <p className="text-xs">{pass.note}</p>}
      {pass.cancelled && <p className="text-xs">Cancelled: {pass.cancelled.reason}</p>}
      {pass.notDeducted.length > 0 && (
        <p className="text-warning text-xs">
          Not taken off stock:{' '}
          {pass.notDeducted.map((n) => `${n.label} × ${formatQty(n.quantity)}`).join(', ')}
        </p>
      )}

      {pass.status !== 'CANCELLED' && asking === null && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void slip(true)}>
            <Share2 /> Share
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void slip(false)}>
            <Download /> PDF
          </Button>
          {pass.status === 'ISSUED' && (
            <>
              <Button
                size="sm"
                variant="ghost"
                className="text-danger ml-auto"
                onClick={() => setAsking('cancel')}
              >
                Cancel pass
              </Button>
              <Button size="sm" onClick={() => setAsking('gone')}>
                <Truck /> Gone out
              </Button>
            </>
          )}
        </div>
      )}
      {asking === 'gone' && (
        <div
          role="group"
          aria-label="Confirm gone out"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="mr-auto">
            {askEverything
              ? 'Checked at the gate. Is this everything for the project?'
              : 'Checked and counted at the gate?'}
          </span>
          <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
            Back
          </Button>
          {askEverything ? (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={goneOut.isPending}
                onClick={() => go(false)}
              >
                More to come
              </Button>
              <Button size="sm" disabled={goneOut.isPending} onClick={() => go(true)}>
                Yes, everything
              </Button>
            </>
          ) : (
            <Button size="sm" disabled={goneOut.isPending} onClick={() => go()}>
              Yes, gone out
            </Button>
          )}
        </div>
      )}
      {asking === 'cancel' && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            cancel.mutate(
              { id: pass.id, reason: reason.trim() },
              {
                onSuccess: () => setAsking(null),
                onError: (err) => failGate(err, 'Couldn’t cancel it.'),
              },
            );
          }}
        >
          <Input
            autoFocus
            aria-label="Why cancel?"
            placeholder="Why cancel?"
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
            className="min-w-40 flex-1"
          />
          <Button
            size="sm"
            type="submit"
            variant="destructive"
            disabled={reason.trim().length < 3 || cancel.isPending}
          >
            Cancel pass
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setAsking(null)}>
            Back
          </Button>
        </form>
      )}
    </article>
  );
}
