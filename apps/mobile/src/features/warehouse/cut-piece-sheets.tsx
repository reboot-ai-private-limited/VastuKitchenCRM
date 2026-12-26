/** The sheets for cut pieces: save new ones, and cut, correct, move or remove one. */
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatFeet, formatSize, type CutPieceDto, type DeliveryDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, hit, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { ApiError } from '@/lib/api/client';
import { formatDay } from '@/lib/format';
import { softTick } from '@/lib/haptics';
import { blankDraft, leftoverLines, parseRecut, restOfBar, sizesOf, type Draft } from './cut-helpers';
import { useCreateCutPieces, useCutPieceAction, useCuttableSizes, useLocations } from './use-warehouse';

export type PieceAction = 'cut' | 'correct' | 'move' | 'remove' | 'history';

const say = (e: unknown) => (e instanceof ApiError ? e.message : 'Could not reach the server.');

function Problem({ text }: { text: string | null }) {
  return text ? (
    <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
      {text}
    </Text>
  ) : null;
}

function Label({ children }: { children: ReactNode }) {
  return (
    <Text variant="label" color={colors.inkDeep}>
      {children}
    </Text>
  );
}

function Locations({ value, onPick }: { value: string | null; onPick: (id: string) => void }) {
  const q = useLocations(true);
  return (
    <View style={styles.wrap}>
      {q.data?.map((l) => (
        <Chip key={l.id} label={l.fullName ?? l.name} active={value === l.id} onPress={() => onPick(l.id)} />
      ))}
      {q.isPending ? <Text muted>Loading locations…</Text> : null}
    </View>
  );
}

/** Feet and inches, for a bar's length or both sides of a sheet. */
function SizeFields({ name, sheet, value, onChange }: { name: string; sheet: boolean; value: Draft; onChange: (v: Draft) => void }) {
  const sides = sheet ? (['length', 'width'] as const) : (['length'] as const);
  return (
    <View style={{ gap: space[1] }}>
      {sides.map((side) => (
        <View key={side} style={styles.size}>
          {(['ft', 'inch'] as const).map((unit) => (
            <View key={unit} style={{ flex: 1 }}>
              <Input
                value={value[side][unit]}
                keyboardType="decimal-pad"
                placeholder={`${sheet ? `${side === 'length' ? 'Length' : 'Width'}, ` : ''}${unit === 'ft' ? 'ft' : 'in'}`}
                accessibilityLabel={`${name} ${side}, ${unit === 'ft' ? 'feet' : 'inches'}`}
                onChangeText={(t) => onChange({ ...value, [side]: { ...value[side], [unit]: t } })}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** One row per piece, with a button for another. */
function Pieces({ sheet, values, onChange }: { sheet: boolean; values: Draft[]; onChange: (v: Draft[]) => void }) {
  return (
    <View style={{ gap: space[3] }}>
      {values.map((v, i) => (
        <SizeFields key={i} name={`Piece ${i + 1}`} sheet={sheet} value={v} onChange={(d) => onChange(values.map((x, k) => (k === i ? d : x)))} />
      ))}
      <Button title="Another piece" size="sm" variant="outline" onPress={() => onChange([...values, blankDraft()])} />
    </View>
  );
}

/** A product picker with its own search; folds away once one is picked. */
function ProductPicker({
  options,
  value,
  onPick,
}: {
  options: { id: string; label: string }[];
  value: string | null;
  onPick: (id: string | null) => void;
}) {
  const [text, setText] = useState('');
  const picked = options.find((o) => o.id === value);
  if (picked) return <Chip label={`${picked.label}  ✕`} active onPress={() => onPick(null)} />;
  const term = text.trim().toLowerCase();
  const found = options.filter((o) => o.label.toLowerCase().includes(term));
  return (
    <View style={{ gap: space[1] }}>
      <Input placeholder="Search product" value={text} onChangeText={setText} autoCorrect={false} />
      {found.slice(0, 30).map((o) => (
        <PressableScale key={o.id} onPress={() => onPick(o.id)} style={styles.option} accessibilityRole="button">
          <Text color={colors.inkDeep}>{o.label}</Text>
        </PressableScale>
      ))}
      {found.length === 0 ? <Text muted>No product found.</Text> : null}
    </View>
  );
}

/** Cut a bar from stock, note a piece already lying around, or save what a delivery left over. */
export function AddPieceSheet({
  source,
  delivery,
  onClose,
}: {
  source: 'CUT' | 'LEFTOVER' | 'DELIVERY';
  delivery?: DeliveryDto;
  onClose: () => void;
}) {
  const cutting = source === 'CUT';
  const sizes = useCuttableSizes();
  const create = useCreateCutPieces();
  const [variantId, setVariant] = useState<string | null>(null);
  const [bar, setBar] = useState<string | null>(null);
  const [keep, setKeep] = useState<string | null>(null);
  const [pieces, setPieces] = useState([blankDraft()]);
  const [scrap, setScrap] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const size = sizes.data?.find((s) => s.variantId === variantId);
  const options = delivery
    ? leftoverLines(delivery).map((l) => ({ id: l.variantId, label: `${l.label} (${formatSize({ length: l.barLength ?? 0, width: l.barWidth })})` }))
    : (sizes.data ?? []).map((s) => ({ id: s.variantId, label: `${s.label} (${formatSize(s)})` }));
  const sheet = delivery ? !!leftoverLines(delivery).find((l) => l.variantId === variantId)?.barWidth : !!size?.width;
  const parsed = sizesOf(pieces, sheet);
  // A bar has one rest to work out; what is left of a sheet is whatever staff list.
  const rest = cutting && size && !sheet && parsed?.lengths.length ? restOfBar(size.length, parsed.lengths) : 0;

  const save = () => {
    if (!variantId) return setError('Pick the product.');
    if (cutting && !bar) return setError('Pick where the bar is taken from.');
    if (!parsed || parsed.lengths.length === 0) return setError(sheet ? 'Enter both sides of each piece.' : 'Enter the length of each piece.');
    if (rest < -0.001) return setError('The pieces add up to more than the bar.');
    const locationId = keep ?? bar;
    if (!locationId) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      {
        source,
        variantId,
        locationId,
        barLocationId: cutting ? bar : null,
        deliveryId: delivery?.id ?? null,
        ...parsed,
        ...(rest > 0.001 && !scrap ? { lengths: [...parsed.lengths, rest] } : {}),
        note: note.trim() || null,
      },
      {
        onSuccess: () => {
          softTick();
          onClose();
        },
        onError: (e) => setError(say(e)),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={() => !create.isPending && onClose()}
      title={cutting ? 'Cut a bar' : delivery ? 'Save leftover' : 'Add a leftover piece'}
      subtitle={
        cutting
          ? 'One full bar leaves stock and the pieces you keep are saved.'
          : delivery
            ? `${delivery.number} · ${delivery.customerName ?? delivery.salesOrderNumber}`
            : 'For a piece that is already there. Stock does not change.'
      }
      footer={<Button title="Save" onPress={save} loading={create.isPending} fullWidth />}
    >
      <Label>Product</Label>
      {sizes.isPending && !delivery ? (
        <Text muted>Loading…</Text>
      ) : options.length === 0 ? (
        <Text muted>No product can be cut yet. Turn on “Can be cut” on the web.</Text>
      ) : (
        <ProductPicker options={options} value={variantId} onPick={(id) => { setVariant(id); setBar(null); setPieces([blankDraft()]); }} />
      )}
      {cutting && size ? (
        <>
          <Label>Take the bar from</Label>
          <View style={styles.wrap}>
            {size.racks.map((r) => (
              <Chip key={r.locationId} label={`${r.name} (${formatQty(r.free)} free)`} active={bar === r.locationId} onPress={() => setBar(r.locationId)} />
            ))}
          </View>
          {size.racks.length === 0 ? <Text muted>No full bar is free.</Text> : null}
        </>
      ) : null}
      <Label>{sheet ? 'Size of each piece you keep' : 'Length of each piece you keep'}</Label>
      <Pieces sheet={sheet} values={pieces} onChange={setPieces} />
      {rest > 0.001 ? (
        <>
          <Text variant="caption" color={colors.inkDeep}>
            {formatFeet(rest)} is left. {scrap ? 'It will be thrown away.' : 'It will be saved as another piece.'}
          </Text>
          <Chip label="Throw it away" active={scrap} onPress={() => setScrap(!scrap)} />
        </>
      ) : null}
      <Label>{cutting ? 'Keep the pieces in (blank: same place)' : 'Keep it in'}</Label>
      <Locations value={keep} onPick={setKeep} />
      <Input placeholder="Note (optional)" value={note} onChangeText={setNote} maxLength={300} />
      <Problem text={error} />
    </BottomSheet>
  );
}

export function PieceSheet({ piece, action, onClose }: { piece: CutPieceDto; action: PieceAction; onClose: () => void }) {
  const act = useCutPieceAction();
  const sheet = !!piece.width;
  const [size, setSize] = useState(blankDraft);
  const [why, setWhy] = useState('');
  const [split, setSplit] = useState([blankDraft()]);
  const [location, setLocation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const title = {
    cut: `Cut ${piece.code}`,
    correct: `Correct ${piece.code}`,
    move: `Move ${piece.code}`,
    remove: `Remove ${piece.code}`,
    history: `${piece.code} history`,
  }[action];
  const about = {
    cut: sheet
      ? `${formatSize(piece)} is here. Enter what you used, and every piece that is left. The first keeps this code.`
      : `${formatSize(piece)} is here. Enter what you used up, and any new pieces to keep. The rest stays on this piece.`,
    correct: `Now ${formatSize(piece)}. For a wrong measurement or a damaged end.`,
    move: `Now in ${piece.location}.`,
    remove: 'For scrap, damage or a wrong entry. It does not go back into stock.',
    history: `Saved at ${formatSize({ length: piece.originalLength, width: piece.originalWidth })} by ${piece.by?.name ?? 'Staff'}, ${formatDay(piece.at.slice(0, 10))}.`,
  }[action];

  const save = () => {
    if (action === 'history') return;
    let body: unknown;
    if (action === 'cut') {
      const r = parseRecut(piece, size, split);
      if (!r.ok) return setError(r.problem);
      body = r.body;
    } else if (action === 'correct') {
      const right = sizesOf([size], sheet);
      if (!right?.lengths.length) return setError('Enter the right size.');
      if (!why.trim()) return setError('Say why.');
      body = { length: right.lengths[0], ...(sheet ? { width: right.widths![0] } : {}), reason: why.trim() };
    } else if (action === 'move') {
      if (!location) return setError('Pick a location.');
      body = { locationId: location };
    } else {
      if (!why.trim()) return setError('Say why.');
      body = { reason: why.trim() };
    }
    setError(null);
    act.mutate(
      { id: piece.id, action, body },
      {
        onSuccess: () => {
          softTick();
          onClose();
        },
        onError: (e) => setError(say(e)),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={() => !act.isPending && onClose()}
      title={title}
      subtitle={about}
      footer={
        action === 'history' ? undefined : (
          <Button
            title={action === 'remove' ? 'Remove' : 'Save'}
            variant={action === 'remove' ? 'destructive' : 'default'}
            onPress={save}
            loading={act.isPending}
            fullWidth
          />
        )
      }
    >
      {action === 'cut' ? (
        <>
          <Label>Used</Label>
          <SizeFields name="Used" sheet={sheet} value={size} onChange={setSize} />
          <Label>{sheet ? 'Pieces left' : 'New pieces to keep (optional)'}</Label>
          <Pieces sheet={sheet} values={split} onChange={setSplit} />
        </>
      ) : null}
      {action === 'correct' ? (
        <>
          <Label>Right size</Label>
          <SizeFields name="Right" sheet={sheet} value={size} onChange={setSize} />
        </>
      ) : null}
      {action === 'correct' || action === 'remove' ? <Input label="Why" value={why} onChangeText={setWhy} maxLength={300} /> : null}
      {action === 'move' ? <Locations value={location} onPick={setLocation} /> : null}
      {action === 'history' ? (
        piece.history.length === 0 ? (
          <Text muted>Nothing done to it since.</Text>
        ) : (
          piece.history.map((h) => (
            <View key={h.at + h.text}>
              <Text color={colors.inkDeep}>{h.text}</Text>
              <Text variant="caption" color={colors.inkMuted}>
                {h.by}, {formatDay(h.at.slice(0, 10))}
              </Text>
            </View>
          ))
        )
      ) : null}
      <Problem text={error} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  size: { flexDirection: 'row', gap: space[1] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  option: { minHeight: hit, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: colors.cardBorder },
});
