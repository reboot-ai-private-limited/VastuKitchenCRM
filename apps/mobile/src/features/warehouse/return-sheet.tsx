import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import type { ReturnableDto, ReturnKind } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, hit, radius, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ApiError } from '@/lib/api/client';
import { softTick } from '@/lib/haptics';
import { newRequestId } from '@/lib/request-id';
import { useCreateReturn, useLocations, useReturnable, useReturnOrders } from './use-warehouse';
import { parseReturn, type ReturnEntry } from './warehouse-helpers';

const EMPTY: ReturnEntry = { quantity: '', damaged: '', locationId: null };

/** Record goods coming back from a customer, or going back to a vendor, against their order. */
export function ReturnSheet({ kind, orderId, onClose }: { kind: ReturnKind; orderId: string | null; onClose: () => void }) {
  const customer = kind === 'CUSTOMER';
  const [picked, setPicked] = useState(orderId);
  const [search, setSearch] = useState('');
  const orders = useReturnOrders(kind, useDebouncedValue(search.trim()), !picked);
  const data = useReturnable(kind, picked);
  const title = customer ? 'Return from customer' : 'Return to vendor';

  if (data.data) return <ReturnForm key={data.data.id} data={data.data} title={title} onClose={onClose} />;

  const failed = picked ? data.error : orders.error;
  return (
    <BottomSheet visible onClose={onClose} title={title} subtitle={picked ? undefined : 'Pick the order the goods belong to.'}>
      {picked ? null : (
        <Input
          placeholder={`Search ${customer ? 'SO number, customer' : 'PO number, vendor'} or project`}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
        />
      )}
      {failed ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {failed instanceof ApiError ? failed.message : 'Could not reach the server.'}
        </Text>
      ) : picked || orders.isPending ? (
        <Text muted>Loading…</Text>
      ) : orders.data?.length === 0 ? (
        <Text muted>No order found.</Text>
      ) : (
        orders.data?.map((o) => (
          <PressableScale key={o.id} onPress={() => setPicked(o.id)} style={styles.order} accessibilityRole="button">
            <Text color={colors.inkDeep}>
              {o.number} · {o.partyName}
            </Text>
            {o.projectName ? (
              <Text variant="caption" color={colors.inkMuted}>
                {o.projectName}
              </Text>
            ) : null}
          </PressableScale>
        ))
      )}
    </BottomSheet>
  );
}

function ReturnForm({ data, title, onClose }: { data: ReturnableDto; title: string; onClose: () => void }) {
  const customer = data.kind === 'CUSTOMER';
  const locations = useLocations(customer);
  const [typed, setTyped] = useState<Record<string, ReturnEntry>>({});
  const [reason, setReason] = useState('');
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = useCreateReturn();
  const offline = useNetInfo().isConnected === false;
  // Same entry, same id: pressing again after a dropped connection counts once.
  const requestId = useRef<string | null>(null);

  const changed = () => {
    requestId.current = null;
    setError(null);
  };
  const entry = (l: ReturnableDto['lines'][number]): ReturnEntry =>
    typed[l.variantId] ?? { ...EMPTY, locationId: l.racks.length === 1 ? l.racks[0]!.locationId : null };
  const set = (l: ReturnableDto['lines'][number], patch: Partial<ReturnEntry>) => {
    changed();
    setTyped((s) => ({ ...s, [l.variantId]: { ...entry(l), ...patch } }));
  };
  const parsed = parseReturn(data.kind, data.lines, Object.fromEntries(data.lines.map((l) => [l.variantId, entry(l)])));
  const started = Object.values(typed).some((e) => e.quantity.trim() || e.damaged.trim());

  const send = async () => {
    if (!parsed.ok || create.isPending) return;
    requestId.current ??= newRequestId();
    setError(null);
    try {
      const saved = await create.mutateAsync({
        kind: data.kind,
        orderId: data.id,
        reason: reason.trim() || null,
        expectReplacement: replace,
        requestId: requestId.current,
        lines: parsed.lines,
      });
      softTick();
      onClose();
      Alert.alert(
        `${saved.number} saved`,
        saved.replacementNumber ? `Waiting for the replacement ${saved.replacementNumber}.` : 'Stock is updated.',
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server. Press again: it will not be counted twice.');
    }
  };

  return (
    <BottomSheet
      visible
      onClose={() => !create.isPending && onClose()}
      title={title}
      subtitle={[data.number, data.partyName, data.projectName].filter(Boolean).join(' · ')}
      footer={
        <Button
          title="Save return"
          onPress={() => void send()}
          disabled={!parsed.ok || offline}
          loading={create.isPending}
          fullWidth
        />
      }
    >
      {data.lines.length === 0 ? <Text muted>Nothing on this order has moved yet.</Text> : null}
      {data.lines.map((l) => {
        const e = entry(l);
        const places = customer
          ? (locations.data ?? []).map((x) => ({ id: x.id, name: x.fullName ?? x.name }))
          : l.racks.map((r) => ({ id: r.locationId, name: `${r.name} (${formatQty(r.free)} free)` }));
        return (
          <View key={l.variantId} style={styles.line}>
            <Text color={colors.inkDeep}>{l.label}</Text>
            <Text variant="caption" color={colors.inkMuted}>
              {customer ? 'Delivered' : 'Received'} {formatQty(l.shipped)} {l.unit ?? ''}
              {l.returned > 0 ? ` · returned ${formatQty(l.returned)}` : ''} · can return {formatQty(l.returnable)}
            </Text>
            {l.returnable > 0 ? (
              <>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Input
                      label="Quantity"
                      accessibilityLabel={`Return ${l.label}`}
                      keyboardType="decimal-pad"
                      value={e.quantity}
                      onChangeText={(quantity) => set(l, { quantity })}
                    />
                  </View>
                  {customer ? (
                    <View style={{ flex: 1 }}>
                      <Input
                        label="Of it damaged"
                        accessibilityLabel={`Damaged ${l.label}`}
                        keyboardType="decimal-pad"
                        value={e.damaged}
                        onChangeText={(damaged) => set(l, { damaged })}
                      />
                    </View>
                  ) : null}
                </View>
                <Text variant="caption" color={colors.inkDeep}>
                  {customer ? 'Put into' : 'Take from'}
                </Text>
                <View style={styles.chips}>
                  {places.map((p) => (
                    <Chip key={p.id} label={p.name} active={e.locationId === p.id} onPress={() => set(l, { locationId: p.id })} />
                  ))}
                </View>
                {!customer && places.length === 0 ? (
                  <Text variant="caption" color={colors.inkMuted}>
                    No free stock of it anywhere.
                  </Text>
                ) : null}
              </>
            ) : null}
          </View>
        );
      })}
      <Input
        label="Reason (optional)"
        value={reason}
        maxLength={500}
        onChangeText={(t) => {
          changed();
          setReason(t);
        }}
      />
      <Chip
        label={replace ? 'Replacement expected ✓' : 'Expect replacement'}
        active={replace}
        onPress={() => {
          changed();
          setReplace((v) => !v);
        }}
      />
      {replace ? (
        <Text variant="caption" color={colors.inkMuted}>
          Opens a new waiting {customer ? 'delivery' : 'receipt'} on the same order.
        </Text>
      ) : null}
      {offline ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          You’re offline. Connect to the internet to save.
        </Text>
      ) : error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {error}
        </Text>
      ) : started && !parsed.ok ? (
        <Text variant="caption" color={colors.inkMuted}>
          {parsed.problem}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  order: {
    minHeight: hit,
    justifyContent: 'center',
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  line: { gap: space[2], paddingVertical: space[2], borderBottomWidth: 1, borderBottomColor: colors.cardBorder },
  row: { flexDirection: 'row', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
