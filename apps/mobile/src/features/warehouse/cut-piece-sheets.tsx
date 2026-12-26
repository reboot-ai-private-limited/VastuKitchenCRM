/** The sheets for cut pieces: save new ones, and cut, correct, move or remove one. */
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { boxText, type CatalogVariantDto, type CutPieceDto, type DeliveryDto } from '@vastu/contracts';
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
import { blankDraft, boxOf, draftOf, leftoverLines, sizesOf, type Draft } from './cut-helpers';
import { SizeFields, SizeRows } from './size-fields';
import { useCreateCutPieces, useCutPieceAction, useCutRacks, useLocations, useWarehouseCatalog } from './use-warehouse';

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

/** A product picker with its own search; folds away once one is picked. */
function ProductPicker({
  options,
  value,
  onPick,
  onSearch,
}: {
  options: { id: string; label: string; unit: string | null }[];
  value: string | null;
  onPick: (id: string | null, unit: string | null) => void;
  /** Given when the list is searched on the server. */
  onSearch?: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  if (value) return <Chip label={`${name}  ✕`} active onPress={() => onPick(null, null)} />;
  const term = text.trim().toLowerCase();
  const found = onSearch ? options : options.filter((o) => o.label.toLowerCase().includes(term));
  return (
    <View style={{ gap: space[1] }}>
      <Input
        placeholder="Search product"
        value={text}
        autoCorrect={false}
        onChangeText={(t) => {
          setText(t);
          onSearch?.(t);
        }}
      />
      {found.slice(0, 30).map((o) => (
        <PressableScale
          key={o.id}
          onPress={() => {
            setName(o.label);
            onPick(o.id, o.unit);
          }}
          style={styles.option}
          accessibilityRole="button"
        >
          <Text color={colors.inkDeep}>{o.label}</Text>
        </PressableScale>
      ))}
      {found.length === 0 ? <Text muted>No product found.</Text> : null}
    </View>
  );
}

/** The racks holding one product, to take a whole unit from. */
function FromRack({ variantId, value, onPick }: { variantId: string; value: string | null; onPick: (id: string) => void }) {
  const q = useCutRacks(variantId);
  return (
    <>
      <Label>Take it from</Label>
      <View style={styles.wrap}>
        {q.data?.map((r) => (
          <Chip key={r.locationId} label={`${r.location} (${formatQty(r.quantity)})`} active={value === r.locationId} onPress={() => onPick(r.locationId)} />
        ))}
      </View>
      {q.data?.length === 0 ? <Text muted>None in stock.</Text> : null}
    </>
  );
}

/** Cut a whole unit from stock, note a piece already lying around, or save what a delivery left over. */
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
  const [search, setSearch] = useState('');
  const catalog = useWarehouseCatalog(search, undefined, !delivery);
  const create = useCreateCutPieces();
  const [variantId, setVariant] = useState<string | null>(null);
  const [bar, setBar] = useState<string | null>(null);
  const [keep, setKeep] = useState<string | null>(null);
  // Which boxes to show is known once the product is picked.
  const [unit, setUnit] = useState<string | null>(null);
  const [pieces, setPieces] = useState<Draft[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const options = delivery
    ? leftoverLines(delivery).map((l) => ({ id: l.variantId, label: l.label, unit: l.unit }))
    : (catalog.data ?? []).map((v: CatalogVariantDto) => ({ id: v.variantId, label: v.label, unit: v.unit }));

  const save = () => {
    const typed = sizesOf(pieces);
    if (!variantId) return setError('Pick the product.');
    if (cutting && !bar) return setError('Pick where it is taken from.');
    if (typeof typed === 'string') return setError(typed);
    if (typed.length === 0) return setError('Type the size of each piece you keep.');
    const locationId = keep ?? bar;
    if (!locationId) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      { source, variantId, locationId, barLocationId: cutting ? bar : null, deliveryId: delivery?.id ?? null, pieces: typed, note: note.trim() || null },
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
      title={cutting ? 'Cut from stock' : delivery ? 'Save leftover' : 'Add a leftover piece'}
      subtitle={
        cutting
          ? 'One whole unit leaves stock and the pieces you keep are saved.'
          : delivery
            ? `${delivery.number} · ${delivery.customerName ?? delivery.salesOrderNumber}`
            : 'For a piece that is already there. Stock does not change.'
      }
      footer={<Button title="Save" onPress={save} loading={create.isPending} fullWidth />}
    >
      <Label>Product</Label>
      <ProductPicker
        options={options}
        value={variantId}
        {...(delivery ? {} : { onSearch: setSearch })}
        onPick={(id, picked) => {
          setVariant(id);
          setUnit(picked);
          setPieces([blankDraft(picked)]);
          setBar(null);
        }}
      />
      {cutting && variantId ? <FromRack variantId={variantId} value={bar} onPick={setBar} /> : null}
      {variantId ? (
        <>
          <Label>Size of each piece you keep</Label>
          <SizeRows name="Piece" unit={unit} rows={pieces} blank={(last) => ({ ...blankDraft(unit), unit: last.unit })} onChange={setPieces} />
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
  const [size, setSize] = useState<Draft>(() => draftOf(piece.size));
  const [nothingLeft, setNothingLeft] = useState(false);
  const [why, setWhy] = useState('');
  const [left, setLeft] = useState<Draft[]>(() => [blankDraft(piece.unit)]);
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
    cut: `${boxText(piece.size)} is here. Type every piece that is left after the cut. The first keeps this code.`,
    correct: `Now ${boxText(piece.size)}. For a wrong measurement or a damaged end.`,
    move: `Now in ${piece.location}.`,
    remove: 'For scrap, damage or a wrong entry. It does not go back into stock.',
    history: `Saved by ${piece.by?.name ?? 'Staff'}, ${formatDay(piece.at.slice(0, 10))}.`,
  }[action];

  const save = () => {
    if (action === 'history') return;
    let body: unknown;
    if (action === 'cut') {
      const kept = nothingLeft ? [] : sizesOf(left);
      if (typeof kept === 'string') return setError(kept);
      if (!nothingLeft && kept.length === 0) return setError('Type what is left, or tick "Nothing left".');
      body = { left: kept, nothingLeft, note: null };
    } else if (action === 'correct') {
      const right = boxOf(size);
      if (!right) return setError('Enter the right size.');
      if (!why.trim()) return setError('Say why.');
      body = { size: right, reason: why.trim() };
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
          <Label>What is left</Label>
          {nothingLeft ? null : <SizeRows name="Piece left" unit={piece.unit} rows={left} blank={(last) => ({ ...blankDraft(piece.unit), unit: last.unit })} onChange={setLeft} />}
          <Chip label="Nothing left" active={nothingLeft} onPress={() => setNothingLeft(!nothingLeft)} />
        </>
      ) : null}
      {action === 'correct' ? (
        <>
          <Label>Right size</Label>
          <SizeFields name="Right" unit={piece.unit} value={size} onChange={(p) => setSize((v) => ({ ...v, ...p }))} />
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  option: { minHeight: hit, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: colors.cardBorder },
});
