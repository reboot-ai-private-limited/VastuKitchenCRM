'use client';

import { MessagesSquare } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useWhatsappConversationByPhone } from '@/lib/api/whatsapp';

/** The in-app chat for a phone number: opens the thread, or starts one with a template. */
export function openChatHref(phone: string, conversationId: string | null | undefined): string {
  return conversationId
    ? `/whatsapp?conversation=${encodeURIComponent(conversationId)}`
    : `/whatsapp?phone=${encodeURIComponent(phone)}`;
}

/**
 * Hidden when the person has no WhatsApp access (the lookup errors) so it never shows a dead end.
 */
export function OpenWhatsappChatButton({
  phone,
  size,
}: {
  phone: string;
  size?: 'sm' | 'default';
}) {
  const chat = useWhatsappConversationByPhone(phone);
  if (chat.isLoading || chat.isError) return null;
  const existing = chat.data ?? null;
  return (
    <Button variant="outline" size={size ?? 'default'} asChild>
      <Link href={openChatHref(phone, existing?.id)}>
        <MessagesSquare /> {existing ? 'Open chat' : 'Start chat'}
      </Link>
    </Button>
  );
}
