/** Project value as a history of amounts, with total, received and due. Hidden without access. */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AddValueEntryBodyDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { addProjectValue, getProjectValue } from '@/lib/api/endpoints/operations';
import { businessDate, formatDay, formatINR } from '@/lib/format';

/** Answers only for people who may see the money. */
export const useProjectValue = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: ['projects', 'value', projectId],
    queryFn: ({ signal }) => getProjectValue(projectId, signal),
    enabled,
    retry: false,
  });

export function ValueHistory({
  projectId,
  onOpenTodo,
}: {
  projectId: string;
  onOpenTodo?: (todoId: string) => void;
}) {
  const q = useProjectValue(projectId);
  const [adding, setAdding] = useState(false);
  const v = q.data;
  if (!v) return null;
  const rows = [
    ...(v.startingValue ? [{ id: 'start', label: 'Starting value', amount: v.startingValue }] : []),
    ...v.entries.map((e) => ({
      id: e.id,
      label: [formatDay(e.on), e.note, e.byName].filter(Boolean).join(' · '),
      amount: e.amount,
    })),
  ];
  const charges = v.charges ?? [];
  const totals: [string, string][] = [
    ['Total', v.total === null ? 'Not set' : formatINR(v.total)],
    ['Received', formatINR(v.received)],
    ['Due', v.due === null ? '–' : formatINR(v.due)],
  ];

  return (
    <View style={styles.card}>
      <Text variant="section" color={colors.inkDeep}>
        Project value
      </Text>
      <View style={styles.totals}>
        {totals.map(([label, value]) => (
          <View key={label} style={styles.total}>
            <Text variant="caption" color={colors.inkMuted}>
              {label}
            </Text>
            <Text variant="label" color={colors.inkDeep} style={styles.figure}>
              {value}
            </Text>
          </View>
        ))}
      </View>
      {rows.map((r) => (
        <View key={r.id} style={styles.row}>
          <Text variant="caption" color={colors.inkMuted} style={{ flex: 1 }}>
            {r.label}
          </Text>
          <Text variant="label" color={colors.inkDeep} style={styles.figure}>
            {formatINR(r.amount)}
          </Text>
        </View>
      ))}
      {charges.length > 0 ? (
        <Text variant="label" color={colors.inkDeep}>
          Extra requirements · {formatINR(v.extras)}
        </Text>
      ) : null}
      {charges.map((c, i) => (
        <PressableScale
          key={`${c.todoId}-${i}`}
          disabled={!!c.removed || !onOpenTodo}
          onPress={() => onOpenTodo?.(c.todoId)}
          style={styles.row}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label" color={colors.inkDeep}>
              {c.title}
            </Text>
            {c.description ? <Text variant="caption">{c.description}</Text> : null}
            <Text variant="caption" color={colors.inkMuted}>
              {[
                c.on ? formatDay(c.on) : null,
                c.byName,
                c.removed
                  ? `Removed ${formatDay(c.removed.on)}${c.removed.byName ? ` by ${c.removed.byName}` : ''}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          <Text
            variant="label"
            color={c.removed ? colors.inkMuted : colors.inkDeep}
            style={[styles.figure, c.removed ? { textDecorationLine: 'line-through' } : null]}
          >
            {formatINR(c.amount)}
          </Text>
        </PressableScale>
      ))}
      {v.canEdit ? <Button title="Add amount" variant="outline" onPress={() => setAdding(true)} /> : null}
      {adding ? <AddSheet projectId={projectId} onClose={() => setAdding(false)} /> : null}
    </View>
  );
}

function AddSheet({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const client = useQueryClient();
  const add = useMutation({
    mutationFn: (body: AddValueEntryBodyDto) => addProjectValue(projectId, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    },
  });
  const [amount, setAmount] = useState('');
  const [on, setOn] = useState(businessDate());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (add.isPending) return;
    const n = Number(amount.replace(/[,\s₹]/g, ''));
    if (!Number.isInteger(n) || n === 0) return setError('Enter the amount in whole rupees.');
    if (n < 0 && !note.trim()) return setError('Say why the value is going down.');
    setError(null);
    add.mutate(
      { amount: n, ...(on ? { on } : {}), ...(note.trim() ? { note: note.trim() } : {}) },
      { onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not reach the server.') },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={() => !add.isPending && onClose()}
      title="Add to the project value"
      footer={<Button title="Add" onPress={submit} loading={add.isPending} fullWidth />}
    >
      <Input
        label="Amount (₹), minus for a reduction"
        value={amount}
        onChangeText={setAmount}
        keyboardType="numbers-and-punctuation"
      />
      <DateField label="Date" value={on} onChange={setOn} />
      <Input label="Note" value={note} onChangeText={setNote} maxLength={500} />
      {error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: space[3],
    gap: space[2],
  },
  totals: { flexDirection: 'row', gap: space[2] },
  total: { flex: 1, gap: 2, padding: space[2], borderRadius: radius.md, backgroundColor: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  figure: { fontFamily: font.semibold, fontVariant: ['tabular-nums'] },
});
