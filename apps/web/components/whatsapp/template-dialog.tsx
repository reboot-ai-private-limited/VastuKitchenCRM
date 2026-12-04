'use client';

import type { WhatsappConversationDto, WhatsappTemplateDto } from '@vastu/contracts';
import { useRef, useState } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import {
  useSendWhatsappTemplate,
  useStartWhatsappConversation,
  useWhatsappTemplates,
} from '@/lib/api/whatsapp';
import { renderTemplatePreview, slotLabel, templateFormState } from '@/lib/whatsapp-template';

function newRequestId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export type TemplateTarget =
  | { kind: 'conversation'; conversationId: string; label: string }
  | { kind: 'new'; phone?: string; name?: string };

/**
 * Sends an approved template: into an existing chat (also once the 24-hour window has closed), or
 * to any phone number to start a new chat. Keeps one request id per attempt so a double click or
 * a retry after a timeout sends a single message.
 */
export function TemplateDialog({
  open,
  onOpenChange,
  target,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: TemplateTarget;
  onSent?: (conversation: WhatsappConversationDto | null) => void;
}) {
  const templates = useWhatsappTemplates(open);
  const sendToConversation = useSendWhatsappTemplate();
  const startConversation = useStartWhatsappConversation();

  const [phone, setPhone] = useState(target.kind === 'new' ? (target.phone ?? '') : '');
  const [name, setName] = useState(target.kind === 'new' ? (target.name ?? '') : '');
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [headerLink, setHeaderLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(newRequestId());
  const inFlight = useRef(false);

  const list = templates.data ?? [];
  const template: WhatsappTemplateDto | null = list.find((t) => t.id === templateId) ?? null;
  const form = templateFormState(template, values, headerLink);
  const phoneOk = target.kind === 'conversation' || phone.replace(/\D/g, '').length >= 7;

  const submit = async () => {
    if (!template || !form.canSubmit || !phoneOk || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    const body = {
      templateId: template.id,
      variables: values,
      headerMediaLink: headerLink.trim() || undefined,
      clientRequestId: requestId.current,
    };
    try {
      const res =
        target.kind === 'conversation'
          ? await sendToConversation.mutateAsync({ ...body, conversationId: target.conversationId })
          : await startConversation.mutateAsync({
              ...body,
              phone: phone.trim(),
              name: name.trim() || undefined,
            });
      if (res.outcome === 'failed') {
        // Keep the form; a retry is a deliberate new attempt.
        requestId.current = newRequestId();
        setError(res.errorMessage ?? 'WhatsApp could not send this template.');
        return;
      }
      if (res.outcome === 'uncertain') {
        setNotice(
          res.errorMessage ?? 'Delivery could not be confirmed. Do not send a second copy yet.',
        );
        requestId.current = newRequestId();
        onSent?.('conversation' in res ? (res.conversation as WhatsappConversationDto) : null);
        return;
      }
      requestId.current = newRequestId();
      onSent?.('conversation' in res ? (res.conversation as WhatsappConversationDto) : null);
      onOpenChange(false);
    } catch (err) {
      requestId.current = newRequestId();
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not reach the server. Nothing was sent; try again.',
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const title =
    target.kind === 'conversation' ? `Send a template to ${target.label}` : 'Start a new chat';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] gap-3 overflow-y-auto p-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{title}</DialogTitle>
          <DialogDescription className="text-xs">
            Approved templates can be sent at any time, including after the 24-hour reply window.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {target.kind === 'new' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="wa-phone">Phone number</Label>
                <Input
                  id="wa-phone"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-name">Name (optional)</Label>
                <Input id="wa-name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="wa-template">Template</Label>
            {templates.isLoading ? (
              <p className="text-muted-foreground text-sm">Loading templates…</p>
            ) : templates.error ? (
              <p role="alert" className="text-destructive text-sm">
                Templates could not be loaded. Check the WhatsApp connection and try again.
              </p>
            ) : list.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No approved templates yet. Create and get one approved in the WA AGENT portal.
              </p>
            ) : (
              <Select
                value={templateId || undefined}
                onValueChange={(v) => {
                  setTemplateId(v);
                  setValues({});
                  setHeaderLink('');
                  requestId.current = newRequestId();
                }}
              >
                <SelectTrigger id="wa-template" className="h-9 w-full">
                  <SelectValue placeholder="Choose a template…" />
                </SelectTrigger>
                <SelectContent>
                  {list.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                      <span className="text-muted-foreground ml-2 text-xs">{t.language}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {template && (
            <>
              {template.variables.map((v) => (
                <div key={v.id} className="space-y-1.5">
                  <Label htmlFor={`wa-var-${v.id}`}>{slotLabel(v.id, template.name)}</Label>
                  <Input
                    id={`wa-var-${v.id}`}
                    value={values[v.id] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [v.id]: e.target.value }))}
                  />
                </div>
              ))}
              {form.allowsHeaderLink && (
                <div className="space-y-1">
                  <Label htmlFor="wa-header-link">
                    {template.headerMedia?.format.toLowerCase()} link
                    {form.needsHeaderLink ? '' : ' (optional)'}
                  </Label>
                  <Input
                    id="wa-header-link"
                    inputMode="url"
                    placeholder="https://…"
                    value={headerLink}
                    onChange={(e) => setHeaderLink(e.target.value)}
                    aria-invalid={form.headerLinkInvalid}
                  />
                  <p className="text-muted-foreground text-xs">
                    A public https link to the file. WhatsApp fetches it when sending.
                  </p>
                </div>
              )}
              <div className="bg-muted rounded-lg p-3 text-sm">
                <p className="text-muted-foreground mb-1 text-[0.6875rem] uppercase tracking-wide">
                  Preview
                </p>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {renderTemplatePreview(template, values)}
                </p>
                {!template.bodyText && (
                  <p className="text-muted-foreground mt-2 text-xs">
                    WhatsApp sends the approved wording of this template; its text is not shown
                    here. Your values are filled into its numbered fields in order.
                  </p>
                )}
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm text-amber-700">
              {notice}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button type="submit" disabled={busy || !template || !form.canSubmit || !phoneOk}>
              {busy ? 'Sending…' : 'Send template'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
