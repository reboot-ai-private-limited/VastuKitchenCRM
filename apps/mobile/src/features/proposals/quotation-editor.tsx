import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  GST_RATES,
  QUOTE_UNITS,
  carriedOver,
  lineFromItem,
  unitLabel,
  type CatalogItemDto,
  type CubicleOptions,
} from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatINR } from '@/lib/format';
import { lineOf, newRow, quoteTotals, type QuoteForm, type QuoteRow } from '@/lib/quotation';
import { ItemSheet, LineChoices } from './cubicle';
import { useCatalog } from './use-proposals';

/** Line items with unit, rate, discount and GST; the grand total is what the customer pays. */
export function QuotationEditor({
  value,
  onChange,
  disabled,
  cubicle,
}: {
  value: QuoteForm;
  onChange: (f: QuoteForm) => void;
  disabled?: boolean;
  /** Set for a cubicle quotation: items from the price list, and choices on each line. */
  cubicle?: CubicleOptions | null;
}) {
  const t = quoteTotals(value);
  const [picking, setPicking] = useState<string | null>(null);
  const set = (key: string, patch: Partial<QuoteRow>) =>
    onChange({ ...value, rows: value.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });

  return (
    <View style={{ gap: space[3] }}>
      <Text variant="section">Quotation items</Text>
      {value.rows.map((r, i) => (
        <Card key={r.key} style={{ gap: space[2] }}>
          <View style={styles.rowHead}>
            <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
              Item {i + 1} · {formatINR(lineOf(r))}
            </Text>
            {value.rows.length > 1 || cubicle ? (
              <PressableScale
                disabled={disabled}
                onPress={() => {
                  const rows = value.rows.filter((x) => x.key !== r.key);
                  // Removing the last line leaves a fresh empty one.
                  onChange({
                    ...value,
                    rows: rows.length > 0 ? rows : [newRow(cubicle ? { panel: true } : {})],
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel={`Remove item ${i + 1}`}
                hitSlop={8}
              >
                <Feather name="trash-2" size={16} color={colors.destructive} />
              </PressableScale>
            ) : null}
          </View>
          <PressableScale
            disabled={disabled}
            onPress={() => setPicking(r.key)}
            accessibilityRole="button"
            accessibilityLabel={`Item ${i + 1} product`}
            style={[styles.input, styles.picker]}
          >
            <Text numberOfLines={1} color={r.title ? colors.foreground : colors.placeholder} style={{ flex: 1 }}>
              {r.title || 'Search a product or type an item…'}
            </Text>
            <Feather name="search" size={16} color={colors.mutedForeground} />
          </PressableScale>
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <TextInput
              value={r.quantity}
              onChangeText={(v) => set(r.key, { quantity: v.replace(/[^0-9.]/g, '') })}
              editable={!disabled}
              keyboardType="decimal-pad"
              placeholder="Qty"
              placeholderTextColor={colors.placeholder}
              style={[styles.input, { flex: 1 }]}
              accessibilityLabel={`Item ${i + 1} quantity`}
            />
            <TextInput
              value={r.rate}
              onChangeText={(v) => set(r.key, { rate: v.replace(/[^0-9,]/g, '') })}
              editable={!disabled}
              keyboardType="number-pad"
              placeholder="Rate (₹)"
              placeholderTextColor={colors.placeholder}
              style={[styles.input, { flex: 2 }]}
              accessibilityLabel={`Item ${i + 1} rate`}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chips}>
              {QUOTE_UNITS.map((u) => (
                <Chip key={u} label={unitLabel(u)} active={r.unit === u} disabled={disabled} onPress={() => set(r.key, { unit: u })} />
              ))}
            </View>
          </ScrollView>
          {cubicle && r.title.trim() ? (
            <LineChoices
              row={r}
              number={i + 1}
              options={cubicle}
              disabled={disabled}
              onChange={(patch) => set(r.key, patch)}
              onCopy={() =>
                onChange({
                  ...value,
                  rows: [
                    ...value.rows.slice(0, i + 1),
                    newRow({ ...r, key: undefined }),
                    ...value.rows.slice(i + 1),
                  ],
                })
              }
            />
          ) : null}
          {r.description || (!cubicle && !disabled) ? (
            <View style={{ gap: space[1] }}>
              <Text variant="caption" muted>{cubicle ? 'Specification' : 'Product description (optional)'}</Text>
              <TextInput
                value={r.description ?? ''}
                onChangeText={(description) => set(r.key, { description })}
                editable={!disabled}
                multiline
                maxLength={1000}
                placeholder={cubicle ? undefined : 'Add specifications, finish or other details…'}
                style={[styles.input, styles.details, !cubicle && { minHeight: 96 }]}
                accessibilityLabel={`Item ${i + 1} details`}
              />
            </View>
          ) : null}
        </Card>
      ))}
      <Button
        title="Add item"
        variant="outline"
        disabled={disabled}
        onPress={() =>
          onChange({
            ...value,
            rows: [...value.rows, newRow(cubicle ? carriedOver(value.rows.at(-1)) : {})],
          })
        }
        fullWidth
      />

      <View style={{ gap: space[1] }}>
        <Text variant="caption" muted>Discount (₹)</Text>
        <TextInput
          value={value.discount}
          onChangeText={(v) => onChange({ ...value, discount: v.replace(/[^0-9,]/g, '') })}
          editable={!disabled}
          keyboardType="number-pad"
          style={styles.input}
          accessibilityLabel="Discount"
        />
      </View>
      <View style={{ gap: space[1] }}>
        <Text variant="caption" muted>GST</Text>
        <View style={styles.chips}>
          {GST_RATES.map((g) => (
            <Chip key={g} label={g === 0 ? 'None' : `${g}%`} active={value.gst === g} disabled={disabled} onPress={() => onChange({ ...value, gst: g })} />
          ))}
        </View>
      </View>

      <Card style={{ gap: space[1] }}>
        <Line label="Subtotal" value={formatINR(t.subtotal)} />
        {t.subtotal - t.taxable > 0 ? <Line label="Discount" value={`− ${formatINR(t.subtotal - t.taxable)}`} /> : null}
        {value.gst > 0 ? <Line label={`GST ${value.gst}%`} value={formatINR(t.taxAmount)} /> : null}
        <Line label="Grand total" value={formatINR(t.total)} bold />
      </Card>

      <ItemSheet
        visible={!!cubicle && picking !== null}
        list={cubicle?.list ?? null}
        current={value.rows.find((r) => r.key === picking)?.title ?? ''}
        onClose={() => setPicking(null)}
        onPick={(item) => {
          if (picking) set(picking, lineFromItem(item));
          setPicking(null);
        }}
        onCustom={(text) => {
          if (picking) set(picking, { title: text.slice(0, 200) });
          setPicking(null);
        }}
      />
      <ProductSheet
        visible={!cubicle && picking !== null}
        onClose={() => setPicking(null)}
        current={value.rows.find((r) => r.key === picking)?.title ?? ''}
        onPick={(p: CatalogItemDto) => {
          if (picking) set(picking, { title: p.name, unit: p.unit, rate: p.rate !== null ? String(p.rate) : '' });
          setPicking(null);
        }}
        onCustom={(text) => {
          if (picking) set(picking, { title: text.slice(0, 200) });
          setPicking(null);
        }}
      />
    </View>
  );
}

/** Search the product list (stock items) or type your own item. A picked product fills name, unit and rate. */
function ProductSheet({
  visible,
  onClose,
  current,
  onPick,
  onCustom,
}: {
  visible: boolean;
  onClose: () => void;
  current: string;
  onPick: (p: CatalogItemDto) => void;
  onCustom: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const query = useDebouncedValue(text.trim(), 250);
  const catalog = useCatalog(query, visible);
  const items = catalog.data ?? [];
  const exact = items.some((i) => i.name.toLowerCase() === text.trim().toLowerCase());
  const close = () => {
    setText('');
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={close} title="Choose an item" subtitle={current || undefined}>
      <View style={{ gap: space[2] }}>
        <TextInput
          value={text}
          onChangeText={setText}
          autoFocus
          placeholder="Search products…"
          placeholderTextColor={colors.placeholder}
          style={styles.input}
          accessibilityLabel="Search products"
        />
        {text.trim() && !exact ? (
          <Button
            title={`Use “${text.trim()}” as a custom item`}
            variant="outline"
            onPress={() => {
              onCustom(text.trim());
              setText('');
            }}
            fullWidth
          />
        ) : null}
        {catalog.isPending ? <Skeleton height={44} /> : null}
        {catalog.isError ? <Text variant="caption" color={colors.destructive}>Could not load products. You can still type your own item.</Text> : null}
        {!catalog.isPending && !catalog.isError && items.length === 0 ? <Text muted>No product found.</Text> : null}
        {items.map((i) => (
          <PressableScale
            key={i.id}
            onPress={() => {
              onPick(i);
              setText('');
            }}
            accessibilityRole="button"
            accessibilityLabel={i.name}
            style={styles.product}
          >
            <Text numberOfLines={1} style={{ flex: 1 }} color={i.name === current ? colors.primary : colors.foreground}>
              {i.name}
            </Text>
            <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
              {i.rate !== null ? `${formatINR(i.rate)} / ${i.unit}` : i.unit}
            </Text>
          </PressableScale>
        ))}
      </View>
    </BottomSheet>
  );
}

function Chip({ label, active, disabled, onPress }: { label: string; active: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <PressableScale
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text variant="caption" color={active ? colors.primaryForeground : colors.inkDeep} style={{ fontFamily: active ? font.semibold : font.medium }}>
        {label}
      </Text>
    </PressableScale>
  );
}

function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text variant={bold ? 'section' : undefined} muted={!bold}>{label}</Text>
      <Text variant={bold ? 'section' : undefined} style={{ fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: {
    minHeight: hit,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
  },
  details: { minHeight: 72, paddingVertical: space[2], textAlignVertical: 'top', fontSize: 14 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: 34,
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.tealStrong, borderColor: colors.tealStrong },
  product: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: hit,
    paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});
