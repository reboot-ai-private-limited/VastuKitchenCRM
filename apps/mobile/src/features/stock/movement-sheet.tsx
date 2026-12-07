import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNetInfo } from '@react-native-community/netinfo';
import { stockLevelOf, type StockItemDto, type StockMovementType } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, control, font, radius, space, tone } from '@/constants/theme';
import { SlidingSwitch } from '@/features/projects/sliding-switch';
import { ApiError } from '@/lib/api/client';
import { softTick } from '@/lib/haptics';
import { newRequestId } from '@/lib/request-id';
import {
  balanceAfter,
  LEVEL_META,
  MOVEMENT_META,
  movementProblem,
  parseQty,
  stepQty,
  withUnit,
} from './stock-helpers';
import { useRecordMovement } from './use-stock';

export type MovementTarget = { item: StockItemDto; type: StockMovementType };

const OPTIONS = [
  { value: 'IN', label: 'Stock in', icon: 'arrow-down-circle' },
  { value: 'OUT', label: 'Stock out', icon: 'arrow-up-circle' },
  { value: 'ADJUST', label: 'Recount', icon: 'refresh-cw' },
] as const;

/** Stock in, out or a recount. Mounted only while open, so every opening starts empty. */
export function MovementSheet({
  target,
  onClose,
}: {
  target: MovementTarget;
  onClose: () => void;
}) {
  const { item } = target;
  const [type, setType] = useState<StockMovementType>(target.type);
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const record = useRecordMovement(item.id);
  const offline = useNetInfo().isConnected === false;
  // Same entry, same id: pressing Save again after a dropped connection records it once.
  const requestId = useRef<string | null>(null);

  const meta = MOVEMENT_META[type];
  const n = parseQty(qty);
  const problem = n === null ? null : movementProblem(type, item.quantity, n, item.unit);
  const ready = n !== null && problem === null && !offline;
  const after = n === null || problem ? null : balanceAfter(type, item.quantity, n);
  const level = after === null ? null : LEVEL_META[stockLevelOf(after, item.minLevel)];

  /** The entry changed, so it is a new movement. */
  const edited = () => {
    requestId.current = null;
    setError(null);
  };

  const close = () => {
    if (!record.isPending) onClose();
  };

  const save = () => {
    if (!ready || n === null || record.isPending) return;
    requestId.current ??= newRequestId();
    setError(null);
    record.mutate(
      { type, quantity: n, note: note.trim() || null, requestId: requestId.current },
      {
        onSuccess: () => {
          softTick();
          onClose();
        },
        onError: (e) =>
          setError(
            e instanceof ApiError
              ? e.message
              : 'Could not reach the server. Press save again: it will not be counted twice.',
          ),
      },
    );
  };

  const step = (delta: 1 | -1) => {
    softTick();
    edited();
    setQty((t) => stepQty(t, delta));
  };

  return (
    <BottomSheet
      visible
      onClose={close}
      title={item.name}
      subtitle={`In stock now: ${withUnit(item.quantity, item.unit)}`}
      footer={
        <Button
          title={meta.save}
          variant={type === 'OUT' ? 'destructive' : 'default'}
          onPress={save}
          disabled={!ready}
          loading={record.isPending}
          fullWidth
        />
      }
    >
      <SlidingSwitch
        options={OPTIONS}
        value={type}
        disabled={record.isPending}
        onChange={(next) => {
          edited();
          setType(next);
        }}
      />

      <View style={styles.field}>
        <Text variant="label" color={colors.inkDeep}>
          {meta.field} ({item.unit})
        </Text>
        <View style={styles.stepper}>
          <PressableScale
            onPress={() => step(-1)}
            disabled={record.isPending}
            accessibilityLabel="Decrease quantity"
            style={styles.stepBtn}
          >
            <Feather name="minus" size={20} color={colors.inkDeep} />
          </PressableScale>
          <TextInput
            value={qty}
            onChangeText={(t) => {
              edited();
              setQty(t);
            }}
            editable={!record.isPending}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.placeholder}
            accessibilityLabel={`${meta.field} in ${item.unit}`}
            maxLength={10}
            style={styles.qtyInput}
          />
          <PressableScale
            onPress={() => step(1)}
            disabled={record.isPending}
            accessibilityLabel="Increase quantity"
            style={styles.stepBtn}
          >
            <Feather name="plus" size={20} color={colors.inkDeep} />
          </PressableScale>
        </View>
        {problem || (qty && n === null) ? (
          <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
            {problem ?? 'Enter a number.'}
          </Text>
        ) : null}
      </View>

      <Input
        label="Note (optional)"
        value={note}
        onChangeText={(t) => {
          edited();
          setNote(t);
        }}
        editable={!record.isPending}
        placeholder={type === 'OUT' ? 'Which job or site?' : 'Supplier, bill number…'}
        maxLength={300}
      />

      {after !== null && level ? (
        <View style={[styles.preview, { backgroundColor: tone[meta.tone].bg }]}>
          <Text variant="label" color={tone[meta.tone].fg} style={{ flex: 1 }}>
            Stock after saving: {withUnit(after, item.unit)}
          </Text>
          <Badge label={level.label} t={level.tone} />
        </View>
      ) : null}

      {offline ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          You’re offline. Connect to the internet to record stock.
        </Text>
      ) : error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6, marginTop: space[2] },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  stepBtn: {
    width: control.lg,
    height: control.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    flex: 1,
    height: control.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    textAlign: 'center',
    fontFamily: font.semibold,
    fontSize: 22,
    color: colors.inkDeep,
    paddingVertical: 0,
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
  },
});
