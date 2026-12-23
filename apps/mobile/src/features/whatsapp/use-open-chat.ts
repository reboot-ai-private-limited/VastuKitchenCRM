import { useCallback, useRef } from 'react';
import { Alert } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { toWaDigits } from '@vastu/contracts';
import { useMyPermissions } from '@/features/hr/use-hr';
import { ApiError } from '@/lib/api/client';
import { openWhatsappChat } from '@/lib/api/endpoints/whatsapp';
import { useSession } from '@/lib/auth/session';
import { openLink } from '@/lib/phone';

/**
 * What "WhatsApp" does on a lead or customer: that number's chat room in our inbox, or WhatsApp on
 * the phone for someone who has no inbox.
 */
export function useOpenChat() {
  const { user } = useSession();
  const perms = useMyPermissions();
  const router = useRouter();
  const qc = useQueryClient();
  const busy = useRef(false);

  return useCallback(
    /** `leave` closes whatever covers the screen (a sheet) before moving to the chat. */
    async (phone: string, name?: string, leave?: () => void) => {
      const own = () => void openLink(`https://wa.me/${toWaDigits(phone)}`);
      const noInbox =
        user?.role !== 'ADMIN' && !!perms.data && (perms.data.whatsapp?.level ?? 'NONE') === 'NONE';
      if (noInbox) return own();
      if (busy.current) return;
      busy.current = true;
      try {
        const chat = await openWhatsappChat({ phone, ...(name ? { name } : {}) });
        qc.setQueryData(['whatsapp', 'conversation', chat.id], chat);
        leave?.();
        router.push(`/whatsapp/${chat.id}` as Href);
      } catch (e) {
        // The inbox is closed to this person (it can be limited to Admins).
        if (e instanceof ApiError && e.status === 403) own();
        else Alert.alert('Could not open the chat', e instanceof Error ? e.message : 'Try again.');
      } finally {
        busy.current = false;
      }
    },
    [user?.role, perms.data, router, qc],
  );
}
