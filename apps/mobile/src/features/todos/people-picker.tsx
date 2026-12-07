/** Choose project people: searchable, each shown as "Name (Team)". */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ProjectMemberDto } from '@vastu/contracts';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { matchesPerson, pickerName } from './todo-helpers';

export function PeoplePicker({
  label,
  members,
  selected,
  onChange,
  meId,
}: {
  label: string;
  members: ProjectMemberDto[];
  selected: string[];
  onChange: (next: string[]) => void;
  meId?: string | null;
}) {
  const [query, setQuery] = useState('');
  // The chosen stay visible whatever is typed, so nothing is selected out of sight.
  const shown = members.filter((m) => selected.includes(m.id) || matchesPerson(m, query));
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" color={colors.inkDeep}>
        {label}
      </Text>
      <Input
        value={query}
        onChangeText={setQuery}
        placeholder="Search name or team"
        accessibilityLabel={`Search people for ${label}`}
      />
      <View style={styles.chips}>
        {shown.map((m) => {
          const active = selected.includes(m.id);
          return (
            <PressableScale
              key={m.id}
              onPress={() => toggle(m.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              style={[styles.chip, active && styles.active]}
            >
              <Text
                variant="caption"
                color={active ? colors.primaryForeground : colors.inkDeep}
                style={{ fontFamily: active ? font.semibold : font.medium }}
              >
                {pickerName(m, meId)}
              </Text>
            </PressableScale>
          );
        })}
        {shown.length === 0 ? (
          <Text variant="caption" muted>
            Nobody on this project matches.
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: space[3],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  active: { backgroundColor: colors.primary, borderColor: colors.primary },
});
