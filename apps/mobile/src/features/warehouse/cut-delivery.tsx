/** One cut line at delivery: what to cut, every piece left, and any old leftover used. */
import { useState } from 'react';
import { View } from 'react-native';
import { boxText, cutsText, type DeliveryDto } from '@vastu/contracts';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { blankDraft, type CutState } from './cut-helpers';
import { SizeRows } from './size-fields';
import { useFreePieces, useLocations } from './use-warehouse';

export function CutDelivery({ line, state, onChange }: { line: DeliveryDto['lines'][number]; state: CutState; onChange: (s: CutState) => void }) {
  const free = useFreePieces(line.variantId);
  const locations = useLocations(true);
  const [old, setOld] = useState(state.pieceIds.length > 0);
  const pieces = [...line.pieces, ...(free.data?.items ?? [])];
  const set = (p: Partial<CutState>) => onChange({ ...state, ...p });
  const toggle = (id: string) => set({ pieceIds: state.pieceIds.includes(id) ? state.pieceIds.filter((x) => x !== id) : [...state.pieceIds, id] });
  return (
    <View style={{ gap: space[2], marginTop: space[2] }}>
      <Text variant="label" color={colors.inkDeep}>
        {line.label}
      </Text>
      <Text color={colors.inkDeep}>Cut: {cutsText(line.cuts)}</Text>
      <Text variant="caption" color={colors.inkDeep}>
        Left-over piece (required)
      </Text>
      {state.nothingLeft ? null : (
        <SizeRows
          name={`Left-over of ${line.code}`}
          unit={line.unit}
          rows={state.leftovers}
          blank={(last) => ({ ...blankDraft(line.unit), unit: last.unit, locationId: last.locationId })}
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
      {pieces.length > 0 ? (
        <>
          <Chip label="Used an old left-over piece" active={old} onPress={() => setOld(!old)} />
          {old ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
              {pieces.map((p) => (
                <Chip key={p.id} label={`${p.code} · ${boxText(p.size)} · ${p.location}`} active={state.pieceIds.includes(p.id)} onPress={() => toggle(p.id)} />
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
