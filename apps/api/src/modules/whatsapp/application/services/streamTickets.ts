import { randomBytes } from 'node:crypto';
import type { WhatsappActor } from './whatsappAccess.js';

const TTL_MS = 30_000;

/**
 * Single-use, 30-second tickets that let a browser open an `EventSource` (which cannot send an
 * Authorization header) without putting the staff JWT in a URL.
 */
export class StreamTicketStore {
  private readonly tickets = new Map<string, { actor: WhatsappActor; expiresAt: number }>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  issue(actor: WhatsappActor): string {
    this.sweep();
    const ticket = randomBytes(24).toString('base64url');
    this.tickets.set(ticket, { actor, expiresAt: this.now() + TTL_MS });
    return ticket;
  }

  /** Returns the actor once; the ticket is gone after that or after it expires. */
  redeem(ticket: string): WhatsappActor | null {
    const entry = this.tickets.get(ticket);
    if (!entry) return null;
    this.tickets.delete(ticket);
    return entry.expiresAt > this.now() ? entry.actor : null;
  }

  private sweep(): void {
    const now = this.now();
    for (const [k, v] of this.tickets) if (v.expiresAt <= now) this.tickets.delete(k);
  }
}
