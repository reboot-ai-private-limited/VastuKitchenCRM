/** The Final BOQ to-do on the phone: the products a project needs, their stock, share with Back office. */
import { useState } from 'react';
import { Alert, Share, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BOQ_GROUP_LABEL, type BoqDto, type CatalogVariantDto, formatSize} from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { ApiError } from '@/lib/api/client';
import { getBoq, saveBoq, searchBoqProducts } from '@/lib/api/endpoints/boq';
import { badRow, boqText, cutPlanText, isDirty, keyed, nextGroup, parseQty, type BoqRow } from './boq-helpers';
import { refreshTodos } from './use-todo-actions';

const STOCK = {
  AVAILABLE: { label: 'In stock', t: 'success' },
  PARTIAL: { label: 'Part in stock', t: 'warning' },
  NONE: { label: 'Not in stock', t: 'neutral' },
} as const;

const say = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function BoqPanel({ projectId, projectName }: { projectId: string; projectName: string }) {
  const q = useQuery({ queryKey: ['projects', 'boq', projectId], queryFn: ({ signal }) => getBoq(projectId, signal) });
  // No access to the BOQ (or an older server): show nothing rather than an error.
  if (q.isError) return null;
  if (!q.data)
    return (
      <View style={styles.card}>
        <Skeleton height={64} />
      </View>
    );
  return <Editor key={q.dataUpdatedAt} projectId={projectId} projectName={projectName} boq={q.data} />;
}

function Editor({ projectId, projectName, boq }: { projectId: string; projectName: string; boq: BoqDto }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<BoqRow[]>(() => boq.lines.map(keyed));
  const [qtyText, setQtyText] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const dirty = isDirty(rows, boq.lines);
  const bad = rows.some(badRow);
  const [cutText, setCutText] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: () =>
      saveBoq(projectId, {
        lines: rows.map((r) => ({
          variantId: r.variantId,
          cutLength: r.cutLength || null,
          cutWidth: r.cutLength && r.barWidth ? r.cutWidth : null,
          group: r.group,
          quantity: r.quantity,
          discountPercent: r.discountPercent,
          freeQuantity: Math.min(r.freeQuantity, r.quantity),
          note: r.note,
        })),
      }),
    networkMode: 'always',
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['projects', 'boq', projectId] });
      refreshTodos(qc);
    },
    onError: (e) => Alert.alert('Could not save the BOQ', say(e, 'Could not reach the server.')),
  });

  const change = (key: string, patch: Partial<BoqRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const add = (v: CatalogVariantDto) => {
    setRows((rs) =>
      // A product that can be cut may be listed once per length.
      !v.barLength && rs.some((r) => r.variantId === v.variantId)
        ? rs
        : [
            ...rs,
            {
              key: `new-${Date.now()}-${rs.length}`,
              cutLength: null,
              cutWidth: null,
              barLength: v.barLength ?? null,
              barWidth: v.barWidth ?? null,
              variantId: v.variantId,
              code: v.code,
              label: v.label,
              unit: v.unit,
              group: 'MATERIAL',
              quantity: 1,
              discountPercent: 0,
              freeQuantity: 0,
              note: null,
            },
          ],
    );
    setAdding(false);
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text variant="section" color={colors.inkDeep} style={{ flex: 1 }}>
          Products needed
        </Text>
        {boq.canEdit ? <Button title="Add product" size="sm" variant="outline" onPress={() => setAdding(true)} /> : null}
      </View>
      {boq.locked ? (
        <Text variant="caption" color={colors.inkMuted}>
          Marked done: reopen the to-do to change the products.
        </Text>
      ) : null}
      {rows.length === 0 ? <Text muted>No products yet.</Text> : null}
      {rows.map((r) => (
        <View key={r.key} style={styles.item}>
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text color={colors.inkDeep} style={{ fontFamily: font.medium }}>
                {r.label}
              </Text>
              <Text variant="caption" color={colors.inkMuted}>
                {r.code}
                {r.free !== undefined ? ` · ${formatQty(r.free)} free${r.incoming ? `, ${formatQty(r.incoming)} on order` : ''}` : ''}
              </Text>
            </View>
            {r.status && !dirty ? <Badge label={STOCK[r.status].label} t={STOCK[r.status].t} /> : null}
          </View>
          {!dirty && !boq.orders && cutPlanText(r) ? (
            <Text variant="caption" color={colors.inkDeep}>
              {cutPlanText(r)}
            </Text>
          ) : null}
          <View style={styles.head}>
            {boq.canEdit ? (
              <>
                {r.barLength ? (
                  <>
                    {(r.barWidth ? (['cutLength', 'cutWidth'] as const) : (['cutLength'] as const)).map((side) => (
                      <View key={side} style={{ width: 90 }}>
                        <Input
                          value={cutText[`${r.key}:${side}`] ?? (r[side] ? String(r[side]) : '')}
                          placeholder={side === 'cutWidth' ? 'Width' : 'Full'}
                          keyboardType="decimal-pad"
                          accessibilityLabel={`Cut ${side === 'cutWidth' ? 'width' : 'length'} of ${r.label}, in feet`}
                          onChangeText={(t) => {
                            setCutText((m) => ({ ...m, [`${r.key}:${side}`]: t }));
                            change(r.key!, { [side]: parseQty(t) });
                          }}
                        />
                      </View>
                    ))}
                    <Text muted>ft ×</Text>
                  </>
                ) : null}
                <View style={{ width: 90 }}>
                  <Input
                    value={qtyText[r.key!] ?? String(r.quantity)}
                    keyboardType="decimal-pad"
                    accessibilityLabel={`Quantity of ${r.label}`}
                    onChangeText={(t) => {
                      setQtyText((m) => ({ ...m, [r.key!]: t }));
                      change(r.key!, { quantity: parseQty(t) ?? 0 });
                    }}
                  />
                </View>
                {r.cutLength ? <Text muted>pieces</Text> : r.unit ? <Text muted>{r.unit}</Text> : null}
                <Chip
                  label={BOQ_GROUP_LABEL[r.group]}
                  active={false}
                  onPress={() => change(r.key!, { group: nextGroup(r.group) })}
                />
                <Button
                  title="Remove"
                  size="sm"
                  variant="ghost"
                  onPress={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                />
              </>
            ) : (
              <Text>
                {r.cutLength ? `${formatQty(r.quantity)} × ${formatSize({ length: r.cutLength, width: r.cutWidth })}` : `${formatQty(r.quantity)}${r.unit ? ` ${r.unit}` : ''}`} · {BOQ_GROUP_LABEL[r.group]}
              </Text>
            )}
          </View>
        </View>
      ))}
      <View style={styles.head}>
        {boq.canEdit ? (
          <Button
            title="Save BOQ"
            size="sm"
            loading={save.isPending}
            disabled={!dirty || bad}
            onPress={() => save.mutate()}
          />
        ) : null}
        {boq.lines.length > 0 && !dirty ? (
          <Button
            title="Share with Back office"
            size="sm"
            variant="outline"
            onPress={() => void Share.share({ message: boqText(projectName, boq.lines) })}
          />
        ) : null}
        {dirty ? <Text variant="caption" color={colors.inkMuted}>Unsaved changes</Text> : null}
      </View>
      {adding ? <ProductSheet projectId={projectId} onPick={add} onClose={() => setAdding(false)} /> : null}
    </View>
  );
}

function ProductSheet({
  projectId,
  onPick,
  onClose,
}: {
  projectId: string;
  onPick: (v: CatalogVariantDto) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const q = useQuery({
    queryKey: ['projects', 'boq', projectId, 'products', text.trim()],
    queryFn: ({ signal }) => searchBoqProducts(projectId, text.trim(), signal),
  });
  return (
    <BottomSheet visible onClose={onClose} title="Add product">
      <Input value={text} onChangeText={setText} placeholder="Search name or code" autoFocus />
      {q.isPending ? <Text muted>Searching…</Text> : null}
      {q.data?.length === 0 ? <Text muted>No product found.</Text> : null}
      {q.data?.map((v) => (
        <PressableScale key={v.variantId} onPress={() => onPick(v)} style={styles.pick}>
          <Text color={colors.inkDeep} style={{ flex: 1 }}>
            {v.label}
          </Text>
          <Text variant="caption" color={colors.inkMuted}>
            {v.code} · {formatQty(v.free)} free
          </Text>
        </PressableScale>
      ))}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  item: { gap: space[1], paddingVertical: space[1], borderTopWidth: 1, borderTopColor: colors.cardBorder },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2] },
});
