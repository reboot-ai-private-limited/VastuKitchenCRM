'use client';

import { MessagesSquare } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useWhatsappConversationByPhone } from '@/lib/api/whatsapp';

/** The in-app chat for a phone number: opens the thread, or starts one with a template. */
export function openChatHref(
  phone: string,
  conversationId: string | null | undefined,
  name?: string | null,
): string {
  if (conversationId) return `/whatsapp?conversation=${encodeURIComponent(conversationId)}`;
  const n = name?.trim();
  return `/whatsapp?phone=${encodeURIComponent(phone)}${n ? `&name=${encodeURIComponent(n)}` : ''}`;
}

/**
 * Hidden when the person has no WhatsApp access (the lookup errors) so it never shows a dead end.
 */
export function OpenWhatsappChatButton({
  phone,
  name,
  size,
}: {
  phone: string;
  /** The lead's/customer's name, so a new chat opens with it already filled in. */
  name?: string | null;
  size?: 'sm' | 'default';
}) {
  const chat = useWhatsappConversationByPhone(phone);
  if (chat.isLoading || chat.isError) return null;
  const existing = chat.data ?? null;
  return (
    <Button variant="outline" size={size ?? 'default'} asChild>
      <Link href={openChatHref(phone, existing?.id, name)}>
        <MessagesSquare /> {existing ? 'Open chat' : 'Start chat'}
      </Link>
    </Button>
  );
}
