'use client';

import {
  formatInternationalPhone,
  phoneSchema,
  type ProposalDto,
  type SendProposalResponseDto,
  type SendProposalWhatsappResponseDto,
} from '@vastu/contracts';
import { Check, Copy, ExternalLink, MessageCircle, Send } from 'lucide-react';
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
import { Label } from '@/components/ui/label';
import { PhoneInput } from '@/components/ui/phone-input';
import { ApiError } from '@/lib/api/client';
import { useSendProposal, useSendProposalWhatsapp } from '@/lib/api/proposals';
import { useWhatsappTemplates } from '@/lib/api/whatsapp';
import { renderTemplatePreview, slotLabel } from '@/lib/whatsapp-template';
import { Input } from '@/components/ui/input';
import { SEND_MESSAGE_FROZEN, proposalMessagePreview } from '@/lib/proposals';

export async function copyLink(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.success('Link copied');
  } catch {
    toast.error('Couldn’t copy. Select the link and copy it by hand.');
  }
}

type Result =
  | { kind: 'sent'; data: SendProposalWhatsappResponseDto }
  | { kind: 'manual'; data: SendProposalResponseDto };

const firstNameOf = (p: ProposalDto) => p.customer.name.split(/\s+/)[0] ?? p.customer.name;

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Send on WhatsApp → confirm the number (the lead's by default, editable) → sent. The message is an
 * approved template with the proposal link, sent from the business number. A different number only
 * changes where this message goes: the lead keeps its own. Sending a draft freezes it. If WhatsApp
 * is not set up, or the person prefers it, the old manual link is one click away.
 */
export function SendFlow({
  proposal,
  open,
  onClose,
}: {
  proposal: ProposalDto;
  open: boolean;
  onClose: () => void;
}) {
  const sendWhatsapp = useSendProposalWhatsapp(proposal.id);
  const sendManual = useSendProposal(proposal.id);
  const [phone, setPhone] = useState(proposal.customer.phone);
  const [docTemplateId, setDocTemplateId] = useState('');
  const [docValues, setDocValues] = useState<Record<string, string>>({});
  const hasQuotation = proposal.items.length > 0;
  const templates = useWhatsappTemplates(open && hasQuotation);
  const docTemplates = (templates.data ?? []).filter((t) => t.headerMedia?.format === 'DOCUMENT');
  const docTemplate = docTemplates.find((t) => t.id === docTemplateId) ?? null;
  const docFields = (docTemplate?.variables ?? []).filter((v) => !v.id.startsWith('button.'));
  const docValue = (id: string) =>
    (docValues[id] ?? (id === 'body.1' ? firstNameOf(proposal) : '')).trim();
  const docMissing = docFields.some((v) => !docValue(v.id));
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const draft = proposal.status === 'DRAFT';
  const busy = sendWhatsapp.isPending || sendManual.isPending;
  const parsed = phoneSchema.safeParse(phone);
  const changed = parsed.success && parsed.data !== proposal.customer.phone;
  const firstName = proposal.customer.name.split(/\s+/)[0] ?? proposal.customer.name;

  function close() {
    if (busy) return;
    setResult(null);
    setError(null);
    setPhone(proposal.customer.phone);
    onClose();
  }

  function sendTemplate() {
    if (!parsed.success)
      return setError('Enter a valid mobile number (India +91, Bhutan +975, or Nepal +977).');
    setError(null);
    sendWhatsapp.mutate(
      {
        phone: parsed.data,
        requestId: newRequestId(),
        ...(docTemplate
          ? {
              attachPdf: true,
              template: {
                id: docTemplate.id,
                variables: {
                  ...Object.fromEntries(docFields.map((v) => [v.id, docValue(v.id)])),
                  ...Object.fromEntries(
                    docTemplate.variables
                      .filter((v) => v.id.startsWith('button.'))
                      .map((v) => [v.id, '']),
                  ),
                },
              },
            }
          : {}),
      },
      {
        onSuccess: (data) => setResult({ kind: 'sent', data }),
        onError: (e) =>
          setError(
            (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.') +
              (draft
                ? ' The proposal is now frozen: you can try again or share the link yourself.'
                : ''),
          ),
      },
    );
  }

  function shareManually() {
    setError(null);
    sendManual.mutate(undefined, {
      onSuccess: (data) => setResult({ kind: 'manual', data }),
      onError: (e) =>
        setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
    });
  }

  const link = result?.data.publicUrl ?? '';
  const notSetUp = result?.kind === 'sent' && result.data.delivery === 'not_configured';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-lg">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Check className="text-success size-5" aria-hidden />
                {result.kind === 'sent' && !notSetUp
                  ? `Sent to ${formatInternationalPhone(result.data.sentTo)}`
                  : `Proposal ${result.data.proposal.number} is ready to share`}
              </DialogTitle>
              <DialogDescription>
                {result.kind === 'sent' && !notSetUp
                  ? 'They get a WhatsApp message with a button that opens the proposal. You will see here when they open it.'
                  : notSetUp
                    ? 'Sending from here is not set up yet, so nothing was sent. The proposal is frozen: share the link yourself.'
                    : 'The customer’s link is the same every time you send this proposal.'}
              </DialogDescription>
            </DialogHeader>
            <p className="bg-secondary tabular min-w-0 rounded-md p-2.5 text-xs break-all">
              {link}
            </p>
            <DialogFooter className="flex-wrap sm:justify-between">
              <Button variant="outline" onClick={() => void copyLink(link)}>
                <Copy /> Copy link
              </Button>
              {result.kind === 'sent' && !notSetUp ? (
                <Button onClick={close}>Done</Button>
              ) : (
                <Button asChild>
                  <a
                    href={result.data.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={close}
                  >
                    <MessageCircle /> Open WhatsApp
                  </a>
                </Button>
              )}
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{draft ? 'Send on WhatsApp' : 'Send on WhatsApp again'}</DialogTitle>
              <DialogDescription>
                {draft
                  ? SEND_MESSAGE_FROZEN
                  : 'This uses the same link the customer already has. Nothing changes on the proposal.'}
              </DialogDescription>
            </DialogHeader>

            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="wa-to">Send to</Label>
              <PhoneInput
                id="wa-to"
                value={phone}
                aria-invalid={!parsed.success}
                onChange={setPhone}
              />
              <p className="text-muted-foreground text-xs">
                {changed
                  ? 'Different from the lead’s number. This only changes where this message goes: the lead keeps its own number.'
                  : `${proposal.customer.name}’s number from the lead. You can change it for this message.`}
              </p>
            </div>

            <div className="min-w-0 space-y-1.5">
              <p className="text-muted-foreground text-xs font-medium">The message they get</p>
              <div className="bg-secondary space-y-2 rounded-xl p-3 text-sm">
                <p>{proposalMessagePreview(firstName, proposal.number)}</p>
                <span className="bg-card text-primary inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium">
                  <ExternalLink className="size-3.5" aria-hidden /> View proposal
                </span>
              </div>
            </div>

            {hasQuotation && docTemplates.length > 0 && (
              <div className="min-w-0 space-y-2">
                <Label htmlFor="wa-doc-template">Attach the quotation PDF</Label>
                <select
                  id="wa-doc-template"
                  className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                  value={docTemplateId}
                  onChange={(e) => {
                    setDocTemplateId(e.target.value);
                    setDocValues({});
                  }}
                >
                  <option value="">No — send the link message</option>
                  {docTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      Yes — {t.name.replace(/[_-]+/g, ' ')}
                    </option>
                  ))}
                </select>
                {docTemplate && (
                  <>
                    {docFields.map((v) => (
                      <div key={v.id} className="space-y-1">
                        <Label htmlFor={`wa-doc-${v.id}`}>
                          {slotLabel(v.id, docTemplate.name)}
                        </Label>
                        <Input
                          id={`wa-doc-${v.id}`}
                          value={
                            docValues[v.id] ?? (v.id === 'body.1' ? firstNameOf(proposal) : '')
                          }
                          onChange={(e) => setDocValues((s) => ({ ...s, [v.id]: e.target.value }))}
                        />
                      </div>
                    ))}
                    <p className="bg-secondary rounded-xl p-3 text-sm whitespace-pre-wrap">
                      {renderTemplatePreview(docTemplate, {
                        'body.1': firstNameOf(proposal),
                        ...docValues,
                      })}
                    </p>
                  </>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={shareManually}
              className="text-muted-foreground hover:text-foreground w-fit cursor-pointer text-xs underline disabled:cursor-default disabled:opacity-50"
            >
              Share the link myself instead
            </button>

            {error && (
              <p role="alert" className="text-danger min-w-0 text-sm break-words">
                {error}
              </p>
            )}
            <DialogFooter className="flex-wrap">
              <Button variant="outline" onClick={close} disabled={busy}>
                Cancel
              </Button>
              <Button
                disabled={busy || !parsed.success || (!!docTemplate && docMissing)}
                onClick={sendTemplate}
              >
                <Send />
                {sendWhatsapp.isPending ? 'Sending…' : 'Send on WhatsApp'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
