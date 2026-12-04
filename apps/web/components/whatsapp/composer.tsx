'use client';

import { SendHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

export interface ComposerSendOutcome {
  clearDraft: boolean;
  error?: string | null;
  notice?: string | null;
}

function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Enter sends, Shift+Enter adds a line.
 * Keeps a stable `clientRequestId` across accidental double-clicks; preserves the draft on a
 * confirmed failure so staff can retry, and clears it on accepted/deduplicated/uncertain outcomes.
 */
export function Composer({
  onSend,
  disabled = false,
  placeholder = 'Type a message',
}: {
  onSend: (text: string, clientRequestId: string) => Promise<ComposerSendOutcome>;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const requestIdRef = useRef<string>(makeRequestId());
  const inFlightRef = useRef(false);

  const submit = async () => {
    const trimmed = text.trim();
    if (disabled || !trimmed || inFlightRef.current) return;

    inFlightRef.current = true;
    setSending(true);
    setError(null);
    setNotice(null);
    const reqId = requestIdRef.current;

    try {
      const outcome = await onSend(trimmed, reqId);
      if (outcome.clearDraft) {
        setText('');
        requestIdRef.current = makeRequestId();
      } else {
        // Confirmed failure: preserve draft text and mint a fresh request ID for the explicit retry.
        requestIdRef.current = makeRequestId();
      }
      if (outcome.error) setError(outcome.error);
      if (outcome.notice) setNotice(outcome.notice);
    } finally {
      inFlightRef.current = false;
      setSending(false);
    }
  };

  return (
    <div className="border-t bg-[#f0f2f5]">
      {error && (
        <p role="alert" className="text-destructive px-4 pt-2 text-xs">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="px-4 pt-2 text-xs text-amber-700">
          {notice}
        </p>
      )}
      <form
        className="flex items-end gap-2 px-3 py-2.5 sm:px-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={1}
          disabled={disabled || sending}
          placeholder={placeholder}
          aria-label="Message"
          className="field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-3xl border-0 bg-white px-4 py-2.5 text-[0.9375rem] text-[#111b21] shadow-sm outline-none placeholder:text-[#667781] focus-visible:ring-2 focus-visible:ring-[#00a884]/40 disabled:cursor-not-allowed disabled:opacity-60"
        />
        <Button
          type="submit"
          size="icon"
          className="size-11 shrink-0 rounded-full bg-[#00a884] text-white hover:bg-[#008f6f]"
          aria-label="Send"
          disabled={disabled || sending || !text.trim()}
        >
          <SendHorizontal />
        </Button>
      </form>
    </div>
  );
}
