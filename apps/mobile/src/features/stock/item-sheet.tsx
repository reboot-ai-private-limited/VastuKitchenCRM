import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { STOCK_UNITS, type StockItemDto, type StockUnit } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { formatQty, itemFormProblem, parseQty } from './stock-helpers';
import { useSaveStockItem } from './use-stock';

/** Add a new item, or edit one. Mounted only while open. */
export function ItemSheet({
  item,
  categories,
  onClose,
}: {
  item?: StockItemDto;
  categories: string[];
  onClose: () => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState<StockUnit>(item?.unit ?? 'pcs');
  const [category, setCategory] = useState(item?.category ?? '');
  const [minLevel, setMinLevel] = useState(item ? formatQty(item.minLevel) : '');
  const [rate, setRate] = useState(item?.rate != null ? String(item.rate) : '');
  const [openingQuantity, setOpeningQuantity] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useSaveStockItem();
  const offline = useNetInfo().isConnected === false;

  const close = () => {
    if (!save.isPending) onClose();
  };

  const submit = () => {
    if (save.isPending) return;
    const problem = itemFormProblem({ name, minLevel, rate, openingQuantity });
    setError(problem);
    if (problem) return;
    const fields = {
      name: name.trim(),
      unit,
      category: category.trim() || null,
      rate: rate.trim() ? Number(rate) : null,
      minLevel: parseQty(minLevel) ?? 0,
    };
    save.mutate(
      item
        ? { id: item.id, body: fields }
        : { create: { ...fields, openingQuantity: parseQty(openingQuantity) ?? 0 } },
      {
        onSuccess: onClose,
        onError: (e) =>
          setError(
            e instanceof ApiError
              ? e.message
              : item
                ? 'Could not reach the server. Try again.'
                : 'Could not reach the server. Check the list before adding it again.',
          ),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={close}
      title={item ? 'Edit item' : 'Add item'}
      footer={
        <Button
          title={item ? 'Save changes' : 'Add item'}
          onPress={submit}
          loading={save.isPending}
          disabled={offline || !name.trim()}
          fullWidth
        />
      }
    >
      <Input
        label="Item name"
        value={name}
        onChangeText={setName}
        placeholder="Plywood 18mm"
        maxLength={120}
      />

      <View>
        <Text variant="label" color={colors.inkDeep}>
          Counted in
        </Text>
        <View style={styles.chips}>
          {STOCK_UNITS.map((u) => (
            <Chip key={u} label={u} active={unit === u} onPress={() => setUnit(u)} />
          ))}
        </View>
      </View>

      <View>
        <Input
          label="Category (optional)"
          value={category}
          onChangeText={setCategory}
          placeholder="Hardware, Board…"
          maxLength={60}
        />
        {categories.length > 0 ? (
          <View style={styles.chips}>
            {categories.map((c) => (
              <Chip
                key={c}
                label={c}
                active={category.trim() === c}
                onPress={() => setCategory(category.trim() === c ? '' : c)}
              />
            ))}
          </View>
        ) : null}
      </View>

      <View style={styles.pair}>
        <View style={styles.half}>
          <Input
            label="Low stock at"
            value={minLevel}
            onChangeText={setMinLevel}
            keyboardType="decimal-pad"
            placeholder="0"
            maxLength={10}
          />
        </View>
        <View style={styles.half}>
          <Input
            label="Rate ₹ (optional)"
            value={rate}
            onChangeText={setRate}
            keyboardType="number-pad"
            placeholder="Per unit"
            maxLength={9}
          />
        </View>
      </View>

      {item ? null : (
        <Input
          label={`Opening quantity (${unit})`}
          value={openingQuantity}
          onChangeText={setOpeningQuantity}
          keyboardType="decimal-pad"
          placeholder="0"
          maxLength={10}
        />
      )}

      {offline ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          You’re offline. Connect to the internet to save.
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
  pair: { flexDirection: 'row', gap: space[3] },
  half: { flex: 1 },
});
