import { View } from 'react-native';
import type { ReturnFiltersDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { DateField } from '@/components/ui/date-field';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { PickField } from './pick-field';
import type { ListFilters } from './warehouse-helpers';

/** Status (orders only), customer or vendor, project, product and dates. Applied as they are picked. */
export function FilterSheet({
  filters,
  choices,
  party,
  statuses,
  status,
  onStatus,
  onChange,
  onClear,
  onClose,
}: {
  filters: ListFilters;
  choices: ReturnFiltersDto | undefined;
  party: 'Customer' | 'Vendor';
  statuses: { value: string; label: string }[] | null;
  status: string;
  onStatus: (s: string) => void;
  onChange: (patch: ListFilters) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title="Filters"
      footer={
        <View style={{ gap: space[2] }}>
          <Button title="Show results" onPress={onClose} fullWidth />
          <Button title="Clear all" variant="outline" onPress={onClear} fullWidth />
        </View>
      }
    >
      {statuses ? (
        <>
          <Text variant="label" color={colors.inkDeep}>
            Status
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {statuses.map((s) => (
              <Chip key={s.label} label={s.label} active={status === s.value} onPress={() => onStatus(s.value)} />
            ))}
          </View>
        </>
      ) : null}
      <PickField
        label={party}
        none={`All ${party.toLowerCase()}s`}
        value={filters.partyId}
        options={choices?.parties ?? []}
        onChange={(partyId) => onChange({ partyId })}
      />
      <PickField
        label="Project"
        none="All projects"
        value={filters.projectId}
        options={choices?.projects ?? []}
        onChange={(projectId) => onChange({ projectId })}
      />
      <PickField
        label="Product"
        none="All products"
        value={filters.variantId}
        options={choices?.products ?? []}
        onChange={(variantId) => onChange({ variantId })}
      />
      <DateField label="From date" value={filters.from ?? ''} onChange={(v) => onChange({ from: v || undefined })} />
      <DateField label="To date" value={filters.to ?? ''} onChange={(v) => onChange({ to: v || undefined })} />
    </BottomSheet>
  );
}
