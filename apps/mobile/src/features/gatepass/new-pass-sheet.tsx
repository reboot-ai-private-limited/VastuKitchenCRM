import { gateKey } from '@vastu/contracts';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import type { ProjectGatePassDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors, control, font, radius, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { ApiError } from '@/lib/api/client';
import { softTick } from '@/lib/haptics';
import { allLeft, parsePass, type PassForm } from './gatepass-helpers';
import { useCreateGatePass } from './use-gatepass';

/** Make a pass: how much of each product goes now, anything else on the truck, and who takes it. */
export function NewPassSheet({ gate, onClose }: { gate: ProjectGatePassDto; onClose: () => void }) {
  const create = useCreateGatePass(gate.projectId);
  const offline = useNetInfo().isConnected === false;
  const [form, setForm] = useState<PassForm>({
    now: {},
    others: [],
    carrierName: '',
    carrierPhone: '',
    vehicleNo: '',
    siteAddress: gate.siteAddress ?? '',
    note: '',
  });
  const [error, setError] = useState<string | null>(null);
  const open = gate.lines.filter((l) => l.left > 0);
  const parsed = parsePass(gate.lines, form);
  const set = (patch: Partial<PassForm>) => {
    setError(null);
    setForm((f) => ({ ...f, ...patch }));
  };

  const send = () => {
    if (!parsed.ok || create.isPending) return;
    create.mutate(parsed.body, {
      onSuccess: () => {
        softTick();
        onClose();
      },
      onError: (e) =>
        setError(e instanceof ApiError ? e.message : 'Could not reach the server. Try again.'),
    });
  };

  return (
    <BottomSheet
      visible
      onClose={() => !create.isPending && onClose()}
      title="Make gate pass"
      subtitle={gate.projectName}
      footer={
        <Button
          title="Make gate pass"
          onPress={send}
          disabled={!parsed.ok || offline}
          loading={create.isPending}
          fullWidth
        />
      }
    >
      {open.length > 0 ? (
        <View style={{ gap: space[2] }}>
          <View style={styles.head}>
            <Text variant="label" color={colors.inkDeep} style={{ flex: 1 }}>
              Sending now
            </Text>
            <Button title="All that is left" variant="ghost" size="sm" onPress={() => set({ now: allLeft(gate.lines) })} />
          </View>
          {open.map((l) => (
            <View key={gateKey(l)} style={styles.row}>
              <Text numberOfLines={2} style={{ flex: 1 }} color={colors.inkDeep}>
                {l.label}
              </Text>
              <TextInput
                value={form.now[gateKey(l)] ?? ''}
                onChangeText={(t) => set({ now: { ...form.now, [gateKey(l)]: t } })}
                keyboardType="decimal-pad"
                maxLength={10}
                placeholder="0"
                placeholderTextColor={colors.placeholder}
                accessibilityLabel={`Sending now: ${l.label}`}
                style={styles.qty}
              />
              <Text variant="caption" color={colors.inkMuted} style={{ width: 70 }}>
                of {formatQty(l.left)} {l.unit ?? ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {form.others.map((o, i) => (
        <View key={i} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Input
              placeholder="What is it? e.g. Packed box"
              value={o.label}
              maxLength={200}
              onChangeText={(t) =>
                set({ others: form.others.map((x, n) => (n === i ? { ...x, label: t } : x)) })
              }
            />
          </View>
          <TextInput
            value={o.quantity}
            onChangeText={(t) =>
              set({ others: form.others.map((x, n) => (n === i ? { ...x, quantity: t } : x)) })
            }
            keyboardType="decimal-pad"
            maxLength={10}
            accessibilityLabel="How many"
            style={styles.qty}
          />
          <Button title="✕" variant="ghost" size="sm" onPress={() => set({ others: form.others.filter((_, n) => n !== i) })} />
        </View>
      ))}
      <Button
        title="Add other item"
        variant="outline"
        size="sm"
        onPress={() => set({ others: [...form.others, { label: '', quantity: '1' }] })}
      />

      <Input label="Taken by" value={form.carrierName} onChangeText={(t) => set({ carrierName: t })} maxLength={120} />
      <Input label="Phone" value={form.carrierPhone} onChangeText={(t) => set({ carrierPhone: t })} keyboardType="phone-pad" maxLength={20} />
      <Input label="Vehicle number" value={form.vehicleNo} onChangeText={(t) => set({ vehicleNo: t })} autoCapitalize="characters" maxLength={20} />
      <Input label="Site address" value={form.siteAddress} onChangeText={(t) => set({ siteAddress: t })} maxLength={300} />
      <Input label="Note (optional)" value={form.note} onChangeText={(t) => set({ note: t })} maxLength={500} />

      {!parsed.ok && parsed.problem ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {parsed.problem}
        </Text>
      ) : null}
      {offline ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          You’re offline. Connect to the internet to make a pass.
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
  head: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  qty: {
    width: 72,
    height: control.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    textAlign: 'center',
    fontFamily: font.semibold,
    fontSize: 16,
    color: colors.inkDeep,
    paddingVertical: 0,
  },
});
