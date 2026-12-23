/** The lead fields the add and edit forms share: priority, country, address, point of contact. */
import { View } from 'react-native';
import { LEAD_PRIORITIES, type LeadPriority } from '@vastu/contracts';
import { Chip } from '@/components/ui/chip';
import { CountryField } from '@/components/ui/country-field';
import { FormField } from '@/components/ui/form-field';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/theme';
import { PRIORITY_LABEL } from './lead-meta';

export function PriorityChips({
  value,
  onChange,
}: {
  value: LeadPriority | null;
  onChange: (p: LeadPriority | null) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] }}>
      <Chip label="None" active={value === null} onPress={() => onChange(null)} />
      {LEAD_PRIORITIES.map((p) => (
        <Chip key={p} label={PRIORITY_LABEL[p]} active={value === p} onPress={() => onChange(p)} />
      ))}
    </View>
  );
}

export interface LeadExtra {
  priority: LeadPriority | null;
  country: string;
  address: string;
  contactName: string;
}

export function LeadExtraFields({
  value,
  onChange,
}: {
  value: LeadExtra;
  onChange: (patch: Partial<LeadExtra>) => void;
}) {
  return (
    <View style={{ gap: space[3] }}>
      <View>
        <Text variant="caption" muted>
          Priority
        </Text>
        <PriorityChips value={value.priority} onChange={(priority) => onChange({ priority })} />
      </View>
      <CountryField value={value.country} onChange={(country) => onChange({ country })} />
      <FormField
        label="Address"
        value={value.address}
        onChangeText={(address) => onChange({ address })}
        placeholder="Optional"
        maxLength={500}
      />
      <FormField
        label="Point of contact"
        value={value.contactName}
        onChangeText={(contactName) => onChange({ contactName })}
        placeholder="Optional, if someone else to deal with"
        maxLength={120}
      />
    </View>
  );
}
