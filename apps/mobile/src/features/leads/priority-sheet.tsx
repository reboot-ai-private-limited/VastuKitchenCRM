import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { LeadDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { PriorityChips } from './lead-fields';
import { useUpdateLead } from './use-leads';

/** A lead's quick actions (long press): priority in one tap, and its documents. Open while `lead` is given. */
export function PrioritySheet({ lead, onClose }: { lead: LeadDto | null; onClose: () => void }) {
  const update = useUpdateLead(lead?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <BottomSheet visible={!!lead} onClose={onClose} title="Priority" subtitle={lead?.name}>
      {lead ? (
        <View style={{ gap: space[4] }}>
          <PriorityChips
            value={lead.priority}
            onChange={(priority) => {
              setError(null);
              update.mutate(
                { priority },
                { onSuccess: onClose, onError: (e) => setError(e.message) },
              );
            }}
          />
          {error ? (
            <Text variant="caption" color={colors.destructive}>
              {error}
            </Text>
          ) : null}
          <Button
            title="Upload documents"
            variant="outline"
            onPress={() => {
              onClose();
              router.push({ pathname: '/leads/documents/[id]', params: { id: lead.id } });
            }}
            fullWidth
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}
