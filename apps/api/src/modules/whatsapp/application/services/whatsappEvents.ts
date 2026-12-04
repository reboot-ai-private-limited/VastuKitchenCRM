import type { WhatsappStreamEventDto } from '@vastu/contracts';

export type WhatsappStreamEvent = WhatsappStreamEventDto & {
  /** Set for `read.updated`: only this user's own streams receive it. */
  userId?: string;
};

type Listener = (event: WhatsappStreamEvent) => void;

/**
 * In-process pub/sub for the live inbox. Events carry ids only; every subscriber re-checks access
 * before forwarding, and clients refetch through the scoped REST routes.
 * Per-process by design: run one API instance, or back this with Redis later.
 */
export class WhatsappEventBus {
  private readonly listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Never throws: a failing listener must not break a webhook acknowledgement. */
  publish(event: WhatsappStreamEvent): void {
    for (const fn of [...this.listeners]) {
      try {
        fn(event);
      } catch {
        /* ignore */
      }
    }
  }

  get size(): number {
    return this.listeners.size;
  }
}

export interface WhatsappEventPublisher {
  publish(event: WhatsappStreamEvent): void;
}
