'use client';

import { useQueryClient } from '@tanstack/react-query';
import { WHATSAPP_STREAM_EVENT_TYPES, type WhatsappStreamEventDto } from '@vastu/contracts';
import { useEffect, useState } from 'react';
import { api } from './api/client';
import { queryKeysForStreamEvent } from './api/whatsapp';
import { API_BASE } from './api/base';

/** 1s, 2s, 4s ... capped at 30s. */
export function streamBackoffMs(attempt: number): number {
  return Math.min(30_000, 1_000 * 2 ** Math.max(0, attempt));
}

/** Parses an SSE `data:` payload; returns null for anything that is not a stream event. */
export function parseStreamEvent(raw: string): WhatsappStreamEventDto | null {
  try {
    const v = JSON.parse(raw) as Partial<WhatsappStreamEventDto>;
    if (
      typeof v.conversationId === 'string' &&
      typeof v.type === 'string' &&
      (WHATSAPP_STREAM_EVENT_TYPES as readonly string[]).includes(v.type)
    ) {
      return v as WhatsappStreamEventDto;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Opens the live WhatsApp stream: asks for a single-use ticket, connects an EventSource, and marks
 * the affected queries stale on each event. Reconnects with backoff (re-ticketing each time).
 * While not connected, callers keep polling, so the inbox is never frozen.
 */
export function useWhatsappStream(enabled = true): { connected: boolean } {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    let stopped = false;
    let attempt = 0;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const catchUp = () => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp'] });
    };

    const schedule = () => {
      if (stopped) return;
      timer = setTimeout(() => void open(), streamBackoffMs(attempt++));
    };

    const open = async () => {
      try {
        const { ticket } = await api<{ ticket: string }>('/whatsapp/stream-ticket', {
          method: 'POST',
        });
        if (stopped) return;
        const es = new EventSource(`${API_BASE}/api/whatsapp/stream?ticket=${encodeURIComponent(ticket)}`);
        source = es;
        es.onopen = () => {
          attempt = 0;
          setConnected(true);
          catchUp(); // anything missed while disconnected
        };
        for (const type of WHATSAPP_STREAM_EVENT_TYPES) {
          es.addEventListener(type, (e) => {
            const event = parseStreamEvent((e as MessageEvent<string>).data);
            if (!event) return;
            for (const key of queryKeysForStreamEvent(event)) {
              void queryClient.invalidateQueries({ queryKey: key });
            }
          });
        }
        es.onerror = () => {
          // The ticket is single use, so a browser auto-retry would fail: close and re-ticket.
          es.close();
          if (source === es) source = null;
          setConnected(false);
          schedule();
        };
      } catch {
        setConnected(false);
        schedule();
      }
    };

    void open();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      source?.close();
      setConnected(false);
    };
  }, [enabled, queryClient]);

  return { connected };
}
