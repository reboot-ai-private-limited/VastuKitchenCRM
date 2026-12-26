'use client';

import { type AiDesignDto, phoneSchema } from '@vastu/contracts';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { PhoneInput } from '@/components/ui/phone-input';
import { useSendAiDesign } from '@/lib/api/ai-designs';
import { ApiError } from '@/lib/api/client';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function SendDesignDialog({
  leadId,
  leadPhone,
  design,
  onClose,
}: {
  leadId: string;
  leadPhone: string;
  design: AiDesignDto;
  onClose: () => void;
}) {
  const send = useSendAiDesign(leadId);
  const admin = useAuth().user?.role === 'ADMIN';
  const [phone, setPhone] = useState(leadPhone);
  // One id for this box: pressing Send again after a slow reply does not send twice.
  const [requestId, setRequestId] = useState(newRequestId);
  const [error, setError] = useState<string | null>(null);
  const parsed = phoneSchema.safeParse(phone);
  const changed = parsed.success && parsed.data !== leadPhone;

  function submit() {
    setError(null);
    send.mutate(
      { id: design.id, requestId, ...(admin && changed ? { phone: parsed.data } : {}) },
      {
        onSuccess: () => {
          toast.success('Design sent on WhatsApp');
          onClose();
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !send.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send on WhatsApp</DialogTitle>
          <DialogDescription>
            {design.sentAt
              ? `Already sent on ${formatDate(design.sentAt)}. This sends it again.`
              : 'The picture and this message go from the business number.'}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="design-to">Send to</Label>
          <PhoneInput
            id="design-to"
            value={phone}
            disabled={!admin}
            aria-invalid={!parsed.success}
            onChange={(v) => {
              setPhone(v);
              setRequestId(newRequestId());
            }}
          />
          {changed && (
            <p className="text-muted-foreground text-xs">Only this message goes to this number. The lead keeps its own.</p>
          )}
        </div>
        <div className="bg-secondary space-y-2 rounded-xl p-3 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={design.url} alt="Concept design" className="max-h-52 w-full rounded-lg object-cover" />
          <p className="whitespace-pre-line">{design.message}</p>
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm break-words">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={send.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={send.isPending || !parsed.success} onClick={submit}>
            <Send /> {send.isPending ? 'Sending…' : 'Send'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
