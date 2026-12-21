'use client';

import { Check, Copy, Link2, MessageCircle, Star } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { ReviewShareChannel } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useHandoverReview, useReviewActions, useSignUpload } from '@/lib/api/projects';
import { formatDate } from '@/lib/format';
import { whatsappUrl } from '@/lib/leads';
import { imageProblem, uploadToTicket } from '@/lib/upload';

const VIA: Record<ReviewShareChannel, string> = {
  WHATSAPP: 'on WhatsApp',
  MESSAGE: 'as a copied message',
  LINK: 'as a copied link',
};

const fail = (e: unknown) =>
  toast.error(e instanceof Error ? e.message : 'Couldn’t save that. Try again.');

/** The Google review asked for before handover: send the link, then confirm it was left. */
export function ReviewPanel({ projectId }: { projectId: string }) {
  const q = useHandoverReview(projectId);
  const actions = useReviewActions(projectId);
  const sign = useSignUpload(projectId);
  const [proof, setProof] = useState<File | null>(null);
  const [reason, setReason] = useState('');
  const [waiving, setWaiving] = useState(false);
  const [uploading, setUploading] = useState(false);

  if (q.isPending) return <Skeleton className="h-24 w-full" />;
  if (q.isError)
    return q.error instanceof ApiError && q.error.isNotFound ? null : (
      <p className="text-danger text-sm">Couldn’t load the review status.</p>
    );
  const r = q.data;
  const cleared = !!r.done || !!r.waived;

  async function copy(text: string, via: ReviewShareChannel) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return toast.error('Couldn’t copy. Select the text and copy it yourself.');
    }
    toast.success(via === 'LINK' ? 'Link copied' : 'Message copied');
    actions.shared.mutate(via, { onError: fail });
  }

  function send() {
    window.open(
      `${whatsappUrl(r.customer.phone)}?text=${encodeURIComponent(r.message!)}`,
      '_blank',
      'noopener',
    );
    actions.shared.mutate('WHATSAPP', { onError: fail });
  }

  async function markDone() {
    try {
      let uploaded;
      if (proof) {
        const problem = imageProblem(proof);
        if (problem) return toast.error(problem);
        setUploading(true);
        uploaded = await uploadToTicket(await sign.mutateAsync(), proof, () => undefined);
      }
      await actions.done.mutateAsync(uploaded ? { proof: uploaded } : {});
      toast.success('Review marked done');
    } catch (e) {
      fail(e);
    } finally {
      setUploading(false);
    }
  }

  const busy = uploading || actions.done.isPending;

  return (
    <section aria-label="Google review" className="space-y-3 rounded-lg border p-3 text-sm">
      <div className="flex items-center gap-2">
        <Star className="text-warning size-4" aria-hidden />
        <h3 className="font-semibold">Google review</h3>
        {r.done ? (
          <span className="text-success ml-auto inline-flex items-center gap-1 text-xs">
            <Check className="size-3.5" aria-hidden /> Done
          </span>
        ) : (
          <span className="text-muted-foreground ml-auto text-xs">
            {r.waived ? 'Not required' : 'Needed before handover'}
          </span>
        )}
      </div>

      {r.shared && (
        <p className="text-muted-foreground text-xs">
          Link sent {VIA[r.shared.via]} by {r.shared.by.name} on {formatDate(r.shared.at)}.
        </p>
      )}
      {r.done && (
        <p className="text-muted-foreground text-xs">
          Confirmed by {r.done.by.name} on {formatDate(r.done.at)}.{' '}
          {r.done.proofUrl && (
            <a
              href={r.done.proofUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline"
            >
              View screenshot
            </a>
          )}
        </p>
      )}
      {r.waived && !r.done && (
        <p className="text-muted-foreground text-xs">
          {r.waived.by.name} allowed handover without a review: {r.waived.reason}
        </p>
      )}

      {r.canAct && !r.done && (
        <>
          {r.link ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={send} disabled={!r.customer.phone}>
                <MessageCircle /> Send on WhatsApp
              </Button>
              <Button size="sm" variant="outline" onClick={() => copy(r.message!, 'MESSAGE')}>
                <Copy /> Copy message
              </Button>
              <Button size="sm" variant="outline" onClick={() => copy(r.link!, 'LINK')}>
                <Link2 /> Copy link
              </Button>
            </div>
          ) : (
            <p className="bg-warning-soft text-warning rounded-md px-3 py-2">
              No Google review link yet. An Admin adds it in Settings → Projects.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <label className="text-muted-foreground text-xs">
              Screenshot (optional)
              <Input
                type="file"
                accept="image/*"
                className="mt-1 max-w-56"
                onChange={(e) => setProof(e.target.files?.[0] ?? null)}
              />
            </label>
            <Button size="sm" variant="secondary" disabled={busy} onClick={markDone}>
              <Check /> {busy ? 'Saving…' : 'Review done'}
            </Button>
          </div>
        </>
      )}

      {r.canWaive && !cleared && !waiving && (
        <Button size="xs" variant="ghost" onClick={() => setWaiving(true)}>
          Hand over without a review…
        </Button>
      )}
      {r.canWaive && !cleared && waiving && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            actions.waive.mutate(reason.trim(), { onError: fail });
          }}
        >
          <Input
            aria-label="Why is there no review?"
            placeholder="Why is there no review?"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            size="sm"
            type="submit"
            disabled={reason.trim().length < 3 || actions.waive.isPending}
          >
            Allow
          </Button>
        </form>
      )}
    </section>
  );
}
