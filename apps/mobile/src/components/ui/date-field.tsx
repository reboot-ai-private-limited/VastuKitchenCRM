/** A date picked from a month grid. Plain JS (no native module), so it ships with any build. */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { addDays, businessDate, formatDay } from '@/lib/format';
import { monthGrid, monthTitle, shiftMonth } from '@/lib/month';
import { PressableScale } from './pressable-scale';
import { Text } from './text';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  /** `YYYY-MM-DD`, or '' for no date. */
  value: string;
  onChange: (next: string) => void;
}) {
  const today = businessDate();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState((value || today).slice(0, 7));

  const pick = (day: string) => {
    onChange(day);
    setOpen(false);
  };
  const chip = (text: string, onPress: () => void, color: string = colors.inkDeep) => (
    <PressableScale key={text} onPress={onPress} style={styles.chip}>
      <Text variant="caption" color={color}>
        {text}
      </Text>
    </PressableScale>
  );

  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" color={colors.inkDeep}>
        {label}
      </Text>
      <PressableScale
        onPress={() => {
          setMonth((value || today).slice(0, 7));
          setOpen((v) => !v);
        }}
        style={styles.field}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? formatDay(value) : 'not set'}`}
      >
        <Feather name="calendar" size={18} color={colors.inkMuted} />
        <Text color={value ? colors.inkDeep : colors.inkMuted} style={{ flex: 1 }}>
          {value ? formatDay(value) : 'Pick a date'}
        </Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkMuted} />
      </PressableScale>
      <View style={styles.chips}>
        {chip('Today', () => pick(today))}
        {chip('Tomorrow', () => pick(addDays(today, 1)))}
        {value ? chip('Clear', () => pick(''), colors.destructive) : null}
      </View>

      {open ? (
        <View style={styles.calendar}>
          <View style={styles.header}>
            <PressableScale onPress={() => setMonth(shiftMonth(month, -1))} style={styles.arrow} accessibilityLabel="Previous month">
              <Feather name="chevron-left" size={20} color={colors.inkDeep} />
            </PressableScale>
            <Text variant="label" color={colors.inkDeep}>
              {monthTitle(month)}
            </Text>
            <PressableScale onPress={() => setMonth(shiftMonth(month, 1))} style={styles.arrow} accessibilityLabel="Next month">
              <Feather name="chevron-right" size={20} color={colors.inkDeep} />
            </PressableScale>
          </View>
          <View style={styles.week}>
            {WEEKDAYS.map((d, i) => (
              <Text key={i} variant="caption" color={colors.inkMuted} style={styles.cellText}>
                {d}
              </Text>
            ))}
          </View>
          {monthGrid(month).map((week, i) => (
            <View key={i} style={styles.week}>
              {week.map((day, j) =>
                day === null ? (
                  <View key={j} style={styles.cell} />
                ) : (
                  <PressableScale
                    key={day}
                    onPress={() => pick(day)}
                    accessibilityLabel={formatDay(day)}
                    accessibilityState={{ selected: day === value }}
                    style={[styles.cell, day === today && styles.today, day === value && styles.selected]}
                  >
                    <Text
                      color={day === value ? colors.primaryForeground : colors.inkDeep}
                      style={{ fontFamily: day === value ? font.semibold : font.medium }}
                    >
                      {Number(day.slice(8))}
                    </Text>
                  </PressableScale>
                ),
              )}
            </View>
          ))}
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
    gap: space[3],
    paddingHorizontal: space[3],
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.lg,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: space[3],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  calendar: { borderWidth: 1, borderColor: colors.cardBorder, borderRadius: radius.lg, padding: space[2] },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  cell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  cellText: { flex: 1, textAlign: 'center' },
  today: { borderWidth: 1, borderColor: colors.primary },
  selected: { backgroundColor: colors.primary },
});
