/** One choice out of a list that may be long: tap to open, type to narrow. */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, hit, radius, space } from '@/constants/theme';

const SHOWN = 30;

export function PickField({
  label,
  none,
  value,
  options,
  onChange,
}: {
  label: string;
  /** What "nothing picked" reads as. */
  none: string;
  value: string | undefined;
  options: { id: string; name: string }[];
  onChange: (id: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const current = options.find((o) => o.id === value)?.name ?? none;
  const found = options.filter((o) => o.name.toLowerCase().includes(search.trim().toLowerCase()));
  const pick = (id: string | undefined) => {
    onChange(id);
    setOpen(false);
    setSearch('');
  };
  const row = (key: string, name: string, on: boolean, id: string | undefined) => (
    <PressableScale key={key} onPress={() => pick(id)} style={styles.option} accessibilityState={{ selected: on }}>
      <Text color={colors.inkDeep} style={{ flex: 1 }}>
        {name}
      </Text>
      {on ? <Feather name="check" size={18} color={colors.primary} /> : null}
    </PressableScale>
  );
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" color={colors.inkDeep}>
        {label}
      </Text>
      <PressableScale
        onPress={() => setOpen((v) => !v)}
        style={styles.field}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}`}
      >
        <Text color={value ? colors.inkDeep : colors.inkMuted} style={{ flex: 1 }} numberOfLines={1}>
          {current}
        </Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkMuted} />
      </PressableScale>
      {open ? (
        <View style={styles.list}>
          {options.length > 8 ? <Input placeholder="Type to search" value={search} onChangeText={setSearch} /> : null}
          {row('none', none, !value, undefined)}
          {found.slice(0, SHOWN).map((o) => row(o.id, o.name, o.id === value, o.id))}
          {found.length > SHOWN ? (
            <Text variant="caption" color={colors.inkMuted}>
              {found.length - SHOWN} more: type to narrow.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: hit,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
  },
  list: { borderWidth: 1, borderColor: colors.cardBorder, borderRadius: radius.lg, padding: space[2] },
  option: { minHeight: hit, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[2] },
});
