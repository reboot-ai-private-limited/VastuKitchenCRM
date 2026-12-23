import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { CorrectionCard } from '@/features/attendance/corrections';
import { ApiError } from '@/lib/api/client';
import { formatDay, formatINR } from '@/lib/format';
import { formatDays } from './hr-helpers';
import { LeaveRequestCard } from './leave-screen';
import { ClaimCard } from './expenses-screen';
import { useDecideExpense, useExpenses } from './use-expenses';
import {
  useDecideLeave,
  useDecideRegularization,
  useLeaveRequests,
  useRegularizations,
} from './use-hr';

type Tab = 'leave' | 'corrections' | 'expenses';
type Decision = 'APPROVE' | 'REJECT';
type Pending = { kind: Tab; id: string; decision: Decision; title: string };

/** Requests waiting on me: leave, attendance corrections and expense claims. */
export function ApprovalsScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('leave');
  const leave = useLeaveRequests('inbox', 'PENDING');
  const regs = useRegularizations('inbox', 'PENDING');
  const claims = useExpenses('inbox');
  const [deciding, setDeciding] = useState<Pending | null>(null);

  const leaveItems = leave.data ?? [];
  const regItems = regs.data ?? [];
  const claimItems = claims.data ?? [];
  const active = tab === 'leave' ? leave : tab === 'corrections' ? regs : claims;

  const buttons = (kind: Tab, id: string, title: string, canDecide: boolean) =>
    canDecide ? (
      <View style={styles.actions}>
        <Button
          title="Reject"
          variant="outline"
          size="sm"
          onPress={() => setDeciding({ kind, id, decision: 'REJECT', title })}
        />
        <Button title="Approve" size="sm" onPress={() => setDeciding({ kind, id, decision: 'APPROVE', title })} />
      </View>
    ) : (
      <Text variant="caption" muted>
        Waiting on someone else to decide.
      </Text>
    );

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, title: 'Approvals', headerShadowVisible: false, headerTintColor: colors.primary }}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space[4], gap: space[3], paddingBottom: insets.bottom + space[8] }}
        refreshControl={<PullRefresh onRefresh={() => Promise.all([leave.refetch(), regs.refetch(), claims.refetch()])} />}
      >
        <View style={styles.segment}>
          {(
            [
              ['leave', `Leave${leaveItems.length ? ` (${leaveItems.length})` : ''}`],
              ['corrections', `Corrections${regItems.length ? ` (${regItems.length})` : ''}`],
              ['expenses', `Expenses${claimItems.length ? ` (${claimItems.length})` : ''}`],
            ] as const
          ).map(([key, label]) => (
            <PressableScale
              key={key}
              onPress={() => setTab(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === key }}
              style={[styles.segItem, tab === key && styles.segActive]}
            >
              <Text variant="label" color={tab === key ? colors.primaryForeground : colors.inkDeep}>
                {label}
              </Text>
            </PressableScale>
          ))}
        </View>

        {active.isPending ? (
          <>
            <Skeleton height={110} />
            <Skeleton height={110} />
          </>
        ) : active.isError ? (
          <View style={{ alignItems: 'center', gap: space[3], paddingVertical: space[8] }}>
            <Text muted style={{ textAlign: 'center' }}>
              {active.error instanceof ApiError && active.error.status === 403
                ? 'You do not approve these requests.'
                : (active.error?.message ?? 'Could not load requests.')}
            </Text>
            <Button title="Retry" variant="outline" onPress={() => void active.refetch()} />
          </View>
        ) : tab === 'leave' ? (
          leaveItems.length === 0 ? (
            <EmptyState icon="check-circle" message="No leave requests waiting on you." />
          ) : (
            leaveItems.map((r) => (
              <View key={r.id} style={{ gap: space[1] }}>
                <Text variant="label">{r.userName}</Text>
                <LeaveRequestCard
                  r={r}
                  actions={buttons(
                    'leave',
                    r.id,
                    `${r.userName} · ${r.typeName}, ${formatDays(r.days)}`,
                    r.canDecide,
                  )}
                />
              </View>
            ))
          )
        ) : tab === 'expenses' ? (
          claimItems.length === 0 ? (
            <EmptyState icon="check-circle" message="No expense claims waiting on you." />
          ) : (
            claimItems.map((c) => (
              <ClaimCard key={c.id} c={c} showName actions={buttons('expenses', c.id, `${c.name} · ${formatINR(c.amount / 100)}`, c.canDecide)} />
            ))
          )
        ) : regItems.length === 0 ? (
          <EmptyState icon="check-circle" message="No attendance corrections waiting on you." />
        ) : (
          regItems.map((r) => (
            <CorrectionCard
              key={r.id}
              r={r}
              showName
              actions={buttons('corrections', r.id, `${r.userName} · ${formatDay(r.date)}`, r.canDecide)}
            />
          ))
        )}
      </ScrollView>

      <DecideSheet pending={deciding} onClose={() => setDeciding(null)} />
    </>
  );
}

function DecideSheet({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const decideLeave = useDecideLeave();
  const decideReg = useDecideRegularization();
  const decideClaim = useDecideExpense();
  const [note, setNote] = useState('');
  const busy = decideLeave.isPending || decideReg.isPending || decideClaim.isPending;

  const close = () => {
    setNote('');
    onClose();
  };

  const submit = () => {
    if (!pending) return;
    const body = { id: pending.id, decision: pending.decision, note: note.trim() || null };
    const opts = {
      onSuccess: close,
      onError: (e: Error) =>
        Alert.alert('Could not save', e instanceof ApiError ? e.message : 'Try again.'),
    };
    if (pending.kind === 'leave') decideLeave.mutate(body, opts);
    else if (pending.kind === 'corrections') decideReg.mutate(body, opts);
    else decideClaim.mutate({ ...body, decision: pending.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED' }, opts);
  };

  const approve = pending?.decision === 'APPROVE';
  return (
    <BottomSheet
      visible={!!pending}
      onClose={close}
      title={approve ? 'Approve request' : 'Reject request'}
      subtitle={pending?.title}
      footer={
        <Button
          title={approve ? 'Approve' : 'Reject'}
          variant={approve ? 'default' : 'destructive'}
          onPress={submit}
          loading={busy}
          fullWidth
        />
      }
    >
      <Input
        label="Note (optional; they see it)"
        value={note}
        onChangeText={setNote}
        placeholder={approve ? 'e.g. Enjoy your time off' : 'e.g. Busy week, please pick other dates'}
        maxLength={300}
        multiline
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.pageSoft,
    borderRadius: radius.full,
    padding: 4,
    gap: 4,
  },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: space[2], borderRadius: radius.full },
  segActive: { backgroundColor: colors.tealStrong },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] },
});
