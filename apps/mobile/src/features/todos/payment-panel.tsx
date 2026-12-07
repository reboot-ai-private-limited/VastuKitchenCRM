/** The project's money: order value, received, due and the receipts. */
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { PAYMENT_MODES, type OpsProjectDto, type PaymentMode } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space, tone } from '@/constants/theme';
import {
  useRecordOpsPayment,
  useRemoveOpsPayment,
  useSetOpsOrderValue,
} from '@/features/projects/use-projects';
import { ApiError } from '@/lib/api/client';
import { businessDate, formatDay, formatINR } from '@/lib/format';
import { parseRupees } from './todo-helpers';

type Money = NonNullable<OpsProjectDto['money']>;

const MODE_LABEL: Record<PaymentMode, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  CHEQUE: 'Cheque',
  CARD: 'Card',
  OTHER: 'Other',
};

const messageOf = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection.';

const isDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
};

function Amount({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.amount}>
      <Text variant="caption" color={colors.inkMuted}>
        {label}
      </Text>
      <Text variant="label" color={color ?? colors.inkDeep} style={styles.figure}>
        {value}
      </Text>
    </View>
  );
}

export function PaymentPanel({ projectId, money }: { projectId: string; money: Money }) {
  const [sheet, setSheet] = useState<'value' | 'payment' | null>(null);
  const remove = useRemoveOpsPayment(projectId);

  const confirmRemove = (id: string, amount: number) =>
    Alert.alert('Remove payment?', `Remove the ${formatINR(amount)} receipt?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          remove.mutate(id, {
            onError: (e) => Alert.alert('Could not remove payment', messageOf(e)),
          }),
      },
    ]);

  return (
    <View style={{ gap: space[3] }}>
      <View style={styles.amounts}>
        <Amount
          label="Order value"
          value={money.orderValue === null ? 'Not set' : formatINR(money.orderValue)}
        />
        {money.extras > 0 ? <Amount label="Extras" value={formatINR(money.extras)} /> : null}
        <Amount label="Received" value={formatINR(money.paid)} color={tone.success.fg} />
        <Amount
          label="Due"
          value={money.balance === null ? '–' : formatINR(money.balance)}
          color={money.balance && money.balance > 0 ? tone.danger.fg : colors.inkDeep}
        />
      </View>

      {money.payments.map((p) => (
        <View key={p.id} style={styles.receipt}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label" color={colors.inkDeep}>
              {formatINR(p.amount)} · {MODE_LABEL[p.mode]}
            </Text>
            <Text variant="caption" muted>
              {[formatDay(p.paidOn), p.reference, p.note].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {money.canEdit ? (
            <PressableScale
              disabled={remove.isPending}
              onPress={() => confirmRemove(p.id, p.amount)}
              accessibilityLabel={`Remove the ${formatINR(p.amount)} receipt`}
              style={styles.iconBtn}
            >
              <Feather name="trash-2" size={16} color={colors.destructive} />
            </PressableScale>
          ) : null}
        </View>
      ))}

      {money.canEdit ? (
        <View style={styles.actions}>
          <View style={{ flex: 1 }}>
            <Button title="Order value" variant="outline" onPress={() => setSheet('value')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Record payment" onPress={() => setSheet('payment')} />
          </View>
        </View>
      ) : null}

      {sheet === 'value' ? (
        <OrderValueSheet
          projectId={projectId}
          current={money.orderValue}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'payment' ? (
        <PaymentSheet projectId={projectId} onClose={() => setSheet(null)} />
      ) : null}
    </View>
  );
}

function OrderValueSheet({
  projectId,
  current,
  onClose,
}: {
  projectId: string;
  current: number | null;
  onClose: () => void;
}) {
  const [text, setText] = useState(current === null ? '' : String(current));
  const [error, setError] = useState<string | null>(null);
  const save = useSetOpsOrderValue(projectId);

  const submit = () => {
    const value = parseRupees(text);
    if (value === null) return setError('Enter the amount in whole rupees.');
    setError(null);
    save.mutate(value, { onSuccess: onClose, onError: (e) => setError(messageOf(e)) });
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title="Order value"
      footer={<Button title="Save" onPress={submit} loading={save.isPending} fullWidth />}
    >
      <Input
        label="Order value (₹)"
        value={text}
        onChangeText={setText}
        keyboardType="number-pad"
        placeholder="e.g. 250000"
      />
      {error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

function PaymentSheet({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [date, setDate] = useState(businessDate());
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useRecordOpsPayment(projectId);

  const submit = () => {
    if (save.isPending) return;
    const value = parseRupees(amount);
    if (value === null) return setError('Enter the amount in whole rupees.');
    const paidOn = date.trim();
    if (paidOn && !isDay(paidOn)) return setError('Use YYYY-MM-DD for the date.');
    setError(null);
    save.mutate(
      {
        amount: value,
        mode,
        ...(paidOn ? { paidOn } : {}),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: onClose,
        onError: (e) =>
          setError(
            e instanceof ApiError
              ? e.message
              : 'Could not reach the server. Check the receipts before saving again.',
          ),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={() => !save.isPending && onClose()}
      title="Record payment"
      footer={<Button title="Save payment" onPress={submit} loading={save.isPending} fullWidth />}
    >
      <Input
        label="Amount received (₹)"
        value={amount}
        onChangeText={setAmount}
        keyboardType="number-pad"
      />
      <View style={styles.chips}>
        {PAYMENT_MODES.map((m) => (
          <Chip key={m} label={MODE_LABEL[m]} active={mode === m} onPress={() => setMode(m)} />
        ))}
      </View>
      <Input label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Input label="Reference (optional)" value={reference} onChangeText={setReference} />
      <Input label="Note (optional)" value={note} onChangeText={setNote} />
      {error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  amounts: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  amount: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: 2,
    padding: space[3],
    borderRadius: radius.lg,
    backgroundColor: colors.muted,
  },
  figure: { fontFamily: font.semibold, fontVariant: ['tabular-nums'] },
  receipt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: space[2],
  },
  iconBtn: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
});
