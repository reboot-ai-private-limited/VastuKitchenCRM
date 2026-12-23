import { useState } from 'react';
import { View } from 'react-native';
import type { LeadDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { PriorityChips } from './lead-fields';
import { useUpdateLead } from './use-leads';

/** Change a lead's priority in one tap. Open while `lead` is given. Online only. */
export function PrioritySheet({ lead, onClose }: { lead: LeadDto | null; onClose: () => void }) {
  const update = useUpdateLead(lead?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  return (
    <BottomSheet visible={!!lead} onClose={onClose} title="Priority" subtitle={lead?.name}>
      {lead ? (
        <View>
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
        </View>
      ) : null}
    </BottomSheet>
  );
}
