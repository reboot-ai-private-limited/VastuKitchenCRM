'use client';

import { MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useCanOpen } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { useWhatsappConversationByPhone } from '@/lib/api/whatsapp';
import { whatsappUrl } from '@/lib/leads';

/** The inbox page for a number: it opens that number's chat room, making it if there is none. */
export function openChatHref(phone: string, name?: string | null): string {
  const n = name?.trim();
  return `/whatsapp?phone=${encodeURIComponent(phone)}${n ? `&name=${encodeURIComponent(n)}` : ''}`;
}

/**
 * Where "WhatsApp" goes for this person: our inbox, or WhatsApp itself for someone without one.
 * Null until that is known.
 */
export function useWhatsappLink(
  phone: string | null | undefined,
  name?: string | null,
): { href: string; external: boolean } | null {
  const inbox = useCanOpen('whatsapp');
  // Only for its answer about access: the inbox may also be limited to Admins (a 403 here).
  const chat = useWhatsappConversationByPhone(inbox ? phone : null);
  if (!phone || (inbox && chat.isLoading)) return null;
  const refused = chat.error instanceof ApiError && chat.error.status === 403;
  return inbox && !refused
    ? { href: openChatHref(phone, name), external: false }
    : { href: whatsappUrl(phone), external: true };
}

export function WhatsappButton({
  phone,
  name,
  size,
}: {
  phone: string;
  /** The lead's/customer's name, so a new chat carries it. */
  name?: string | null;
  size?: 'sm' | 'default';
}) {
  const link = useWhatsappLink(phone, name);
  if (!link) return null;
  return (
    <Button variant="outline" size={size ?? 'default'} asChild>
      {link.external ? (
        <a href={link.href} target="_blank" rel="noopener noreferrer">
          <MessageCircle /> WhatsApp
        </a>
      ) : (
        <Link href={link.href}>
          <MessageCircle /> WhatsApp
        </Link>
      )}
    </Button>
  );
}
