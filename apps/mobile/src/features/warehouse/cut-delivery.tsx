/** One cut line at delivery: units used, leftover pieces picked, and every piece left. */
import { View } from 'react-native';
import { boxText, type DeliveryDto } from '@vastu/contracts';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { blankDraft, cutSomething, type CutState } from './cut-helpers';
import { SizeRows } from './size-fields';
import { useFreePieces, useLocations } from './use-warehouse';

export function CutDelivery({ line, state, onChange }: { line: DeliveryDto['lines'][number]; state: CutState; onChange: (s: CutState) => void }) {
  const free = useFreePieces(line.variantId);
  const locations = useLocations(true);
  const pieces = [...line.pieces, ...(free.data?.items ?? [])];
  const set = (p: Partial<CutState>) => onChange({ ...state, ...p });
  const toggle = (id: string) => set({ pieceIds: state.pieceIds.includes(id) ? state.pieceIds.filter((x) => x !== id) : [...state.pieceIds, id] });
  return (
    <View style={{ gap: space[2], marginTop: space[2] }}>
      <Text variant="label" color={colors.inkDeep}>
        Cut: {line.label} to {line.cutTo ? boxText(line.cutTo) : ''}
      </Text>
      <Input
        label={`Whole units cut${line.unitsAside ? ` (${line.unitsAside} set aside)` : ''}`}
        keyboardType="number-pad"
        value={state.used}
        onChangeText={(used) => set({ used })}
      />
      {pieces.length > 0 ? (
        <>
          <Text variant="caption" color={colors.inkDeep}>
            Leftover pieces that were cut
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
            {pieces.map((p) => (
              <Chip key={p.id} label={`${p.code} · ${boxText(p.size)} · ${p.location}`} active={state.pieceIds.includes(p.id)} onPress={() => toggle(p.id)} />
            ))}
          </View>
        </>
      ) : null}
      {cutSomething(state) ? (
        <>
          <Text variant="caption" color={colors.inkDeep}>
            What is left (required)
          </Text>
          {state.nothingLeft ? null : (
            <SizeRows
              name={`Leftover of ${line.code}`}
              rows={state.leftovers}
              blank={(last) => ({ ...blankDraft(last.unit), locationId: last.locationId })}
              onChange={(leftovers) => set({ leftovers })}
              extra={(row, patch) => (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
                  {(locations.data ?? []).map((l) => (
                    <Chip key={l.id} label={l.fullName ?? l.name} active={row.locationId === l.id} onPress={() => patch({ locationId: l.id })} />
                  ))}
                </View>
              )}
            />
          )}
          <Chip label="Nothing left" active={state.nothingLeft} onPress={() => set({ nothingLeft: !state.nothingLeft })} />
        </>
      ) : null}
    </View>
  );
}
