/** Length, width, height and one unit, typed as numbers. Width and height may be left empty. */
import { View } from 'react-native';
import { SIZE_UNITS } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { space } from '@/constants/theme';
import type { Draft } from './cut-helpers';

const SIDES = [
  ['length', 'Length'],
  ['width', 'Width'],
  ['height', 'Height'],
] as const;

export function SizeFields({ name, value, onChange }: { name: string; value: Draft; onChange: (patch: Partial<Draft>) => void }) {
  return (
    <View style={{ gap: space[1] }}>
      <View style={{ flexDirection: 'row', gap: space[1] }}>
        {SIDES.map(([side, label]) => (
          <View key={side} style={{ flex: 1 }}>
            <Input
              value={value[side]}
              keyboardType="decimal-pad"
              placeholder={label}
              accessibilityLabel={`${name} ${side}`}
              onChangeText={(t) => onChange({ [side]: t })}
            />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
        {SIZE_UNITS.map((u) => (
          <Chip key={u} label={u} active={value.unit === u} onPress={() => onChange({ unit: u })} />
        ))}
      </View>
    </View>
  );
}

/** One row per piece, with a button for another; `extra` adds what a row needs besides its size. */
export function SizeRows<T extends Draft>({ name, rows, blank, onChange, extra }: {
  name: string;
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
          <SizeFields name={`${name} ${i + 1}`} value={r} onChange={(p) => patch(i)(p as Partial<T>)} />
          {extra?.(r, patch(i))}
        </View>
      ))}
      <Button title="Another piece" size="sm" variant="outline" onPress={() => onChange([...rows, blank(rows[rows.length - 1]!)])} />
    </View>
  );
}
