import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LeaveBalanceDto, LeaveRequestBodyDto, LeaveRequestDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { REQUEST_STATUS } from '@/features/attendance/corrections';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { addDays, businessDate, formatDay, formatWeekdayDate, timeAgo } from '@/lib/format';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatDays } from './hr-helpers';
import {
  useCancelLeave,
  useHolidays,
  useLeaveQuote,
  useLeaveRequests,
  usePersonLeave,
  useRequestLeave,
} from './use-hr';

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** My leave: balances, asking for leave, my requests, and the year's holidays (web: HR → Leave). */
export function LeaveScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const leave = usePersonLeave(user?.id);
  const requests = useLeaveRequests('mine');
  const [applyMode, setApplyMode] = useState<'today' | 'regular' | null>(null);
  const data = leave.data;

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, title: 'Leave', headerShadowVisible: false, headerTintColor: colors.primary }}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space[4], gap: space[4], paddingBottom: insets.bottom + space[8] }}
        refreshControl={<PullRefresh onRefresh={() => Promise.all([leave.refetch(), requests.refetch()])} />}
      >
        {leave.isPending ? (
          <View style={{ gap: space[3] }}>
            <Skeleton height={96} />
            <Skeleton height={96} />
          </View>
        ) : leave.isError || !data ? (
          <View style={{ alignItems: 'center', gap: space[3], paddingVertical: space[8] }}>
            <Text muted style={{ textAlign: 'center' }}>
              {leave.error instanceof ApiError && leave.error.status === 403
                ? 'Leave is not open for your account. Ask HR.'
                : (leave.error?.message ?? 'Could not load your leave.')}
            </Text>
            <Button title="Retry" variant="outline" onPress={() => void leave.refetch()} />
          </View>
        ) : (
          <>
            <Text variant="caption" muted>
              Leave year {data.leaveYear.label}
              {data.onProbationUntil ? ` · On probation until ${formatDay(data.onProbationUntil)}` : ''}
            </Text>
            {!data.joiningDate ? (
              <Card>
                <Text variant="caption">
                  HR has not set your joining date yet, so no leave has been earned. Ask HR to add it.
                </Text>
              </Card>
            ) : null}
            {data.balances.length === 0 ? (
              <EmptyState icon="sun" message="No leave types are set up yet." />
            ) : (
              <View style={styles.grid}>
                {data.balances.map((b) => (
                  <BalanceCard key={b.typeCode} b={b} />
                ))}
              </View>
            )}
            <Button
              title="Apply for leave"
              size="lg"
              disabled={data.balances.length === 0}
              onPress={() => setApplyMode('regular')}
              fullWidth
            />
            <Button
              title="Immediate leave"
              variant="outline"
              disabled={data.balances.length === 0}
              onPress={() => setApplyMode('today')}
              fullWidth
            />
          </>
        )}

        <MyRequests requests={requests.data ?? []} loading={requests.isPending} />
        <UpcomingHolidays />
      </ScrollView>

      {data && applyMode ? (
        <ApplyLeaveSheet immediate={applyMode === 'today'} balances={data.balances} onClose={() => setApplyMode(null)} />
      ) : null}
    </>
  );
}

function BalanceCard({ b }: { b: LeaveBalanceDto }) {
  return (
    <Card style={styles.balance}>
      <Text variant="caption" muted numberOfLines={1}>
        {b.name}
      </Text>
      <Text variant="counter" color={colors.primary} style={styles.tabular}>
        {b.tracked ? (b.available ?? b.balance) : '—'}
      </Text>
      <Text variant="caption" muted>
        {b.tracked
          ? `available${b.pending > 0 ? ` · ${formatDays(b.pending)} waiting` : ''}`
          : b.paid
            ? 'no balance kept'
            : 'unpaid'}
      </Text>
      {b.usedThisYear > 0 ? (
        <Text variant="caption" muted>
          Used {formatDays(b.usedThisYear)} this year
        </Text>
      ) : null}
    </Card>
  );
}

function LeaveRequestCard({ r, actions }: { r: LeaveRequestDto; actions?: React.ReactNode }) {
  const s = REQUEST_STATUS[r.status];
  return (
    <Card style={{ gap: space[2] }}>
      <View style={styles.rowTop}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label">
            {r.typeName} · {formatDays(r.days)}
          </Text>
          <Text variant="caption" muted style={styles.tabular}>
            {r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} – ${formatDay(r.to)}`}
            {r.halfDay ? ' (half day)' : ''}
          </Text>
        </View>
        <Badge label={s.label} t={s.t} />
      </View>
      <Text variant="caption">“{r.reason}”</Text>
      <Text variant="caption" muted>
        Asked {timeAgo(r.createdAt)}
        {r.decidedByName ? ` · ${s.label.toLowerCase()} by ${r.decidedByName}` : ''}
        {r.decisionNote ? ` · “${r.decisionNote}”` : ''}
      </Text>
      {actions}
    </Card>
  );
}

export { LeaveRequestCard };

function MyRequests({ requests, loading }: { requests: LeaveRequestDto[]; loading: boolean }) {
  const cancel = useCancelLeave();
  if (loading) return <Skeleton height={80} />;
  if (requests.length === 0) return null;
  const confirm = (r: LeaveRequestDto) =>
    Alert.alert('Cancel this leave?', `${r.typeName}, ${formatDays(r.days)}. The days go back to your balance.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel leave',
        style: 'destructive',
        onPress: () =>
          cancel.mutate(r.id, {
            onError: (e) => Alert.alert('Could not cancel', e instanceof ApiError ? e.message : 'Try again.'),
          }),
      },
    ]);
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="section">My requests</Text>
      {requests.slice(0, 20).map((r) => (
        <LeaveRequestCard
          key={r.id}
          r={r}
          actions={
            r.canCancel ? (
              <Button
                title="Cancel leave"
                variant="ghost"
                size="sm"
                loading={cancel.isPending && cancel.variables === r.id}
                onPress={() => confirm(r)}
              />
            ) : null
          }
        />
      ))}
    </View>
  );
}

function UpcomingHolidays() {
  const today = businessDate();
  const year = Number(today.slice(0, 4));
  const q = useHolidays(year);
  const next = useHolidays(year + 1);
  const upcoming = [...(q.data ?? []), ...(next.data ?? [])]
    .filter((h) => h.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);
  if (upcoming.length === 0) return null;
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="section">Upcoming holidays</Text>
      <Card style={{ gap: space[2] }}>
        {upcoming.map((h) => (
          <View key={h.id} style={styles.holiday}>
            <Text variant="label" style={{ flex: 1 }}>
              {h.name}
            </Text>
            <Text variant="caption" muted style={styles.tabular}>
              {formatWeekdayDate(h.date)}
            </Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

/** Ask for leave: type, dates, half day, reason. The days it uses are worked out by the server as you type. */
function ApplyLeaveSheet({
  immediate,
  balances,
  onClose,
}: {
  immediate: boolean;
  balances: LeaveBalanceDto[];
  onClose: () => void;
}) {
  const today = businessDate();
  const ask = useRequestLeave();
  const [typeCode, setTypeCode] = useState(balances[0]?.typeCode ?? '');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const oneDay = from === to;
  const datesOk = YMD.test(from) && YMD.test(to) && to >= from;
  const body: LeaveRequestBodyDto | null =
    typeCode && datesOk ? { typeCode, from, to, halfDay: oneDay && halfDay, reason: reason.trim() || 'Leave' } : null;
  // The reason does not change the days: quote without it, so typing does not re-ask the server.
  // Debounce a string (a new object every render would never settle).
  const quoteKey = useDebouncedValue(body ? JSON.stringify({ ...body, reason: 'Leave' }) : '', 300);
  const quote = useLeaveQuote(quoteKey ? (JSON.parse(quoteKey) as LeaveRequestBodyDto) : null);

  const reset = () => {
    setFrom(today);
    setTo(today);
    setHalfDay(false);
    setReason('');
    setError(null);
  };

  const send = () => {
    if (!datesOk) return setError('Enter the dates as YYYY-MM-DD; the last day cannot be before the first.');
    if (reason.trim().length < 3) return setError('Write a short reason (at least 3 letters).');
    if (quote.data?.problem) return setError(quote.data.problem);
    setError(null);
    ask.mutate(
      { typeCode, from, to, halfDay: oneDay && halfDay, reason: reason.trim() },
      {
        onSuccess: () => {
          reset();
          onClose();
          Alert.alert('Sent for approval', 'You will see here when it is approved.');
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not send. Try again.'),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={immediate ? 'Immediate leave' : 'Apply for leave'}
      footer={
        <Button
          title="Send for approval"
          onPress={send}
          loading={ask.isPending}
          disabled={!body || !!quote.data?.problem}
          fullWidth
        />
      }
    >
      <View style={{ gap: space[3] }}>
        <View style={{ gap: space[1] }}>
          <Text variant="label" color={colors.inkDeep}>
            Type
          </Text>
          <View style={styles.chipRow}>
            {balances.map((b) => {
              const active = b.typeCode === typeCode;
              return (
                <PressableScale
                  key={b.typeCode}
                  onPress={() => setTypeCode(b.typeCode)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text variant="caption" color={active ? colors.primaryForeground : colors.inkDeep}>
                    {b.name}
                    {b.tracked && b.available !== null ? ` (${b.available})` : ''}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>

        {immediate ? (
          <Text variant="label">Today only · {formatDay(from)}</Text>
        ) : (
          <>
            <Input label="From (YYYY-MM-DD)" value={from} onChangeText={(v) => {
              setFrom(v);
              if (YMD.test(v) && (!YMD.test(to) || to < v)) setTo(v);
            }} />
            <View style={styles.chipRow}>
              {[
                ['Today', today],
                ['Tomorrow', addDays(today, 1)],
                ['In 2 days', addDays(today, 2)],
              ].map(([label, d]) => (
                <PressableScale
                  key={label}
                  onPress={() => {
                    setFrom(d!);
                    if (to < d!) setTo(d!);
                  }}
                  style={styles.chip}
                >
                  <Text variant="caption" color={colors.inkDeep}>
                    {label}
                  </Text>
                </PressableScale>
              ))}
            </View>
            <Input label="To (YYYY-MM-DD)" value={to} onChangeText={setTo} />
            <View style={styles.chipRow}>
              {[1, 2, 3, 5].map((n) => (
                <PressableScale key={n} onPress={() => YMD.test(from) && setTo(addDays(from, n - 1))} style={styles.chip}>
                  <Text variant="caption" color={colors.inkDeep}>
                    {n} {n === 1 ? 'day' : 'days'}
                  </Text>
                </PressableScale>
              ))}
            </View>
          </>
        )}
        {oneDay ? (
          <View style={styles.switchRow}>
            <Text style={{ flex: 1 }}>Half day</Text>
            <Switch value={halfDay} onValueChange={setHalfDay} />
          </View>
        ) : null}
        <Input
          label="Reason"
          value={reason}
          onChangeText={setReason}
          placeholder="e.g. Family function"
          maxLength={300}
          multiline
        />

        {quote.data ? (
          <Card style={{ gap: 2 }}>
            <Text variant="label">Uses {formatDays(quote.data.days)}</Text>
            {quote.data.availableAfter !== null ? (
              <Text variant="caption" muted>
                Left after this: {formatDays(quote.data.availableAfter)}
              </Text>
            ) : null}
            {quote.data.problem ? (
              <Text variant="caption" color={colors.destructive}>
                {quote.data.problem}
              </Text>
            ) : null}
          </Card>
        ) : quote.isError ? (
          <Text variant="caption" color={colors.destructive}>
            {quote.error instanceof ApiError ? quote.error.message : 'Could not check these dates.'}
          </Text>
        ) : null}

        {error ? (
          <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  balance: { flexBasis: '47%', flexGrow: 1, gap: 2, padding: space[3] },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  holiday: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
  },
  chipActive: { backgroundColor: colors.tealStrong, borderColor: colors.tealStrong },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  tabular: { fontFamily: font.medium, fontVariant: ['tabular-nums'] },
});
