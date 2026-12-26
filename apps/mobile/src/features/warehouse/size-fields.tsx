/** A size typed as numbers: one box for length, weight or volume; length and width for the rest. */
import { View } from 'react-native';
import { oneNumberUnit } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { cutDraft, rememberUnit, SIDE_UNITS, type CutDraft, type Draft } from './cut-helpers';

const LABEL = { length: 'Length', width: 'Width', height: 'Height' } as const;

export function SizeFields({ name, unit, value, onChange }: { name: string; unit: string | null | undefined; value: Draft; onChange: (patch: Partial<Draft>) => void }) {
  const one = oneNumberUnit(unit);
  // A piece saved with a height keeps it in view.
  const sides = one ? (['length'] as const) : value.height ? (['length', 'width', 'height'] as const) : (['length', 'width'] as const);
  const units: string[] = (SIDE_UNITS as readonly string[]).includes(value.unit) ? [...SIDE_UNITS] : [...SIDE_UNITS, value.unit];
  return (
    <View style={{ gap: space[1] }}>
      <View style={{ flexDirection: 'row', gap: space[1], alignItems: 'center' }}>
        {sides.map((side) => (
          <View key={side} style={{ flex: 1 }}>
            <Input
              value={value[side]}
              keyboardType="decimal-pad"
              placeholder={one ? 'Size' : LABEL[side]}
              accessibilityLabel={`${name} ${one ? 'size' : side}`}
              onChangeText={(t) => onChange({ [side]: t })}
            />
          </View>
        ))}
        {one ? <Text muted>{value.unit}</Text> : null}
      </View>
      {one ? null : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
          {units.map((u) => (
            <Chip
              key={u}
              label={u}
              active={value.unit === u}
              onPress={() => {
                rememberUnit(u);
                onChange({ unit: u });
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** One row per piece, with a button for another; `extra` adds what a row needs besides its size. */
export function SizeRows<T extends Draft>({ name, unit, rows, blank, onChange, extra }: {
  name: string;
  unit: string | null | undefined;
  rows: T[];
  /** A new row, built from the last one. */
  blank: (last: T) => T;
  onChange: (rows: T[]) => void;
  extra?: (row: T, patch: (p: Partial<T>) => void) => React.ReactNode;
}) {
  const patch = (i: number) => (p: Partial<T>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <View style={{ gap: space[3] }}>
      {rows.map((r, i) => (
        <View key={i} style={{ gap: space[1] }}>
          <SizeFields name={`${name} ${i + 1}`} unit={unit} value={r} onChange={(p) => patch(i)(p as Partial<T>)} />
          {extra?.(r, patch(i))}
        </View>
      ))}
      <Button title="Another piece" size="sm" variant="outline" onPress={() => onChange([...rows, blank(rows[rows.length - 1]!)])} />
    </View>
  );
}

/** The "Cut piece" button on a BOQ line, and the sizes once pressed. */
export function CutRows({ name, unit, rows, onChange }: { name: string; unit: string | null | undefined; rows: CutDraft[]; onChange: (rows: CutDraft[]) => void }) {
  if (rows.length === 0) return <Button title="✂ Cut piece" size="sm" variant="ghost" onPress={() => onChange([cutDraft(unit)])} />;
  const patch = (i: number, p: Partial<CutDraft>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="caption" color={colors.inkMuted}>
        Cut these pieces from it
      </Text>
      {rows.map((r, i) => (
        <View key={i} style={{ gap: space[1] }}>
          <SizeFields name={`${name} cut ${i + 1}`} unit={unit} value={r} onChange={(p) => patch(i, p)} />
          <Input label="How many" keyboardType="number-pad" value={r.count} onChangeText={(count) => patch(i, { count })} />
          <Button title="Remove this size" size="sm" variant="ghost" onPress={() => onChange(rows.filter((_, k) => k !== i))} />
        </View>
      ))}
      <Button title="Another size" size="sm" variant="outline" onPress={() => onChange([...rows, { ...cutDraft(unit), unit: rows[rows.length - 1]!.unit }])} />
    </View>
  );
}
