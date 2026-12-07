import { useState, type ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { hasReadError, QueryLoading, QueryRefreshNotice } from '@/components/ui/query-feedback';
import { Feather } from '@expo/vector-icons';
import { Stack, useCanGoBack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttendanceDayDto, DayLedgerDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space, tone } from '@/constants/theme';
import { ApiError, NetworkError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { addMonths, businessDate, businessMonth, formatDay, formatMonthLabel, formatTime } from '@/lib/format';
import {
  DAY_STATUS_LABEL,
  DAY_STATUS_TONE,
  formatDays,
  ledgerNotes,
  mergeLedger,
  type MergedDay,
} from '@/features/hr/hr-helpers';
import { PersonLeaveCard } from '@/features/hr/person-leave-card';
import { useDayLedger } from '@/features/hr/use-hr';
import { CheckInCard } from './check-in-card';
import { CorrectDaySheet, type CorrectDayTarget } from './correct-day-sheet';
import { MyCorrections, OvertimeCard, RequestCorrectionSheet } from './corrections';
import { useMyAttendanceMonth, useUserAttendanceMonth } from './use-attendance';

/** Calendar cell colours per day status (the ledger's verdict, or the punches without one). */
const CELL: Record<MergedDay['dayStatus'], { bg: string; fg: string }> = {
  PRESENT: { bg: tone.success.bg, fg: tone.success.fg },
  HALF_DAY: { bg: tone.warning.bg, fg: tone.warning.fg },
  ABSENT: { bg: tone.danger.bg, fg: tone.danger.fg },
  WEEKLY_OFF: { bg: colors.muted, fg: colors.inkMuted },
  HOLIDAY: { bg: tone.info.bg, fg: tone.info.fg },
  LEAVE: { bg: tone.accent.bg, fg: tone.accent.fg },
  FUTURE: { bg: 'transparent', fg: colors.placeholder },
};

const METHOD_LABEL: Record<NonNullable<AttendanceDayDto['method']>, string> = {
  GPS: 'GPS check-in',
  BIOMETRIC_SIM: 'Biometric punch',
  BIOMETRIC: 'Biometric machine',
  MANUAL: 'Entered by HR',
};

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

function MonthCalendarGrid({
  month,
  days,
  selectedDate,
  onSelect,
}: {
  month: string;
  days: MergedDay[];
  selectedDate: string | null;
  onSelect: (date: string) => void;
}) {
  const [y, m] = month.split('-').map(Number);
  const firstDow = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, 1)).getUTCDay();
  const leadingBlanks = (firstDow + 6) % 7; // Mon = 0 .. Sun = 6

  const cells: (MergedDay | null)[] = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...days,
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <Card style={{ gap: space[2], padding: space[3] }}>
      <View style={styles.calRow}>
        {WEEKDAYS.map((w, i) => (
          <Text key={i} variant="caption" muted style={styles.calHead}>
            {w}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, rowIdx) => (
        <View key={rowIdx} style={styles.calRow}>
          {cells.slice(rowIdx * 7, rowIdx * 7 + 7).map((d, colIdx) => {
            if (!d) return <View key={colIdx} style={styles.calCell} />;
            const dayNum = Number(d.date.slice(8, 10));
            const selected = selectedDate === d.date;
            const { bg: cellBg, fg: cellFg } = CELL[d.dayStatus];

            return (
              <PressableScale
                key={d.date}
                onPress={() => onSelect(d.date)}
                accessibilityLabel={`${d.date}: ${DAY_STATUS_LABEL[d.dayStatus]}`}
                style={[
                  styles.calCell,
                  { backgroundColor: cellBg },
                  d.missingOut && styles.calMissingOut,
                  selected && styles.calSelected,
                ]}
              >
                <Text
                  variant="caption"
                  color={cellFg}
                  style={{ fontFamily: selected ? font.semibold : font.medium, fontVariant: ['tabular-nums'] }}
                >
                  {dayNum}
                </Text>
                {d.corrected ? <View style={styles.correctedDot} /> : null}
              </PressableScale>
            );
          })}
        </View>
      ))}
    </Card>
  );
}

function MonthBody({
  month,
  onPrev,
  onNext,
  canNext,
  isPending,
  fetchStatus,
  isError,
  error,
  onRetry,
  data,
  ledger,
  showCheckIn,
  canEdit,
  onEditDay,
  onRequestCorrection,
  footer,
}: {
  month: string;
  onPrev: () => void;
  onNext: () => void;
  canNext: boolean;
  isPending: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
  isError: boolean;
  error: Error | null;
  onRetry: () => void;
  data?: {
    name: string;
    workingDays: number;
    presentDays: number;
    missingOutDays: number;
    days: AttendanceDayDto[];
  };
  /** The same month from the day ledger (status, paid and unpaid days). Missing: the punches decide. */
  ledger?: DayLedgerDto;
  showCheckIn?: boolean;
  canEdit?: boolean;
  onEditDay?: (day: AttendanceDayDto) => void;
  /** Own attendance: ask HR or the lead to correct a day. */
  onRequestCorrection?: (day: AttendanceDayDto) => void;
  footer?: ReactNode;
}) {
  const today = businessDate();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const notTracked = isError && error instanceof ApiError && error.status === 404;
  const days = mergeLedger(data?.days ?? [], ledger?.days);
  const sum = ledger?.summary;

  const visibleDays = days
    .filter((d) => (selectedDate ? d.date === selectedDate : d.dayStatus !== 'FUTURE'))
    .slice()
    .reverse();

  return (
    <View style={{ gap: space[4] }}>
      {showCheckIn ? <CheckInCard showHistoryLink={false} /> : null}

      <Card style={styles.stepper}>
        <PressableScale
          onPress={() => {
            setSelectedDate(null);
            onPrev();
          }}
          accessibilityLabel="Previous month"
          style={styles.stepBtn}
        >
          <Feather name="chevron-left" size={20} color={colors.foreground} />
        </PressableScale>
        <Text variant="section" style={{ flex: 1, textAlign: 'center' }}>
          {formatMonthLabel(month)}
        </Text>
        <PressableScale
          onPress={() => {
            setSelectedDate(null);
            onNext();
          }}
          disabled={!canNext}
          accessibilityLabel="Next month"
          style={[styles.stepBtn, !canNext && { opacity: 0.35 }]}
        >
          <Feather name="chevron-right" size={20} color={colors.foreground} />
        </PressableScale>
      </Card>

      {isPending ? (
        <QueryLoading query={{ fetchStatus }}>
        <View style={{ gap: space[3] }}>
          <Skeleton height={80} />
          <Skeleton height={180} />
          <Skeleton height={64} />
        </View>
        </QueryLoading>
      ) : notTracked ? (
        <EmptyState icon="calendar" message="Attendance is not tracked for this account." />
      ) : isError || !data ? (
        <View style={{ alignItems: 'center', gap: space[3], paddingVertical: space[8] }}>
          <Text muted style={{ textAlign: 'center' }}>
            {error instanceof NetworkError
              ? 'Connection lost. Check your internet and try again.'
              : (error?.message ?? 'Could not load attendance.')}
          </Text>
          <Button title="Retry" variant="outline" onPress={onRetry} />
        </View>
      ) : (
        <>
          {sum ? (
            <>
              <View style={styles.summaryRow}>
                <Tile label="Present" value={sum.present + sum.halfDays / 2} strong />
                <Tile label="Paid days" value={sum.paidDays} />
                <Tile label="Unpaid" value={sum.lopDays} />
              </View>
              <View style={styles.summaryRow}>
                <Tile label="Leave" value={sum.leave} />
                <Tile label="Late" value={sum.late} />
                <Tile label="No out" value={data.missingOutDays} />
              </View>
            </>
          ) : (
            <View style={styles.summaryRow}>
              <Tile label="Present" value={data.presentDays} strong />
              <Tile label="Working" value={data.workingDays} />
              <Tile label="No out" value={data.missingOutDays} />
            </View>
          )}

          <MonthCalendarGrid
            month={month}
            days={days}
            selectedDate={selectedDate}
            onSelect={(d) => setSelectedDate((cur) => (cur === d ? null : d))}
          />

          {selectedDate ? (
            <PressableScale onPress={() => setSelectedDate(null)} style={{ alignSelf: 'flex-end' }}>
              <Text variant="caption" color={colors.primary} style={{ fontFamily: font.semibold }}>
                Show all days
              </Text>
            </PressableScale>
          ) : null}

          <View style={{ gap: space[2] }}>
            {visibleDays.map((d) => {
              const past = d.dayStatus !== 'FUTURE' && d.date <= today;
              const editable = !!canEdit && past;
              const askable = !!onRequestCorrection && past;
              const notes = ledgerNotes(d.ledger);
              return (
                <Card key={d.date} style={styles.dayCard}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                      {formatDay(d.date)}
                    </Text>
                    <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                      {d.inAt
                        ? `In ${formatTime(d.inAt)}${d.outAt ? `  ·  Out ${formatTime(d.outAt)}` : ''}`
                        : d.dayStatus === 'WEEKLY_OFF' || d.dayStatus === 'HOLIDAY' || d.dayStatus === 'LEAVE'
                          ? DAY_STATUS_LABEL[d.dayStatus]
                          : 'No check-in recorded'}
                    </Text>
                    {notes.length > 0 ? (
                      <Text variant="caption" muted>
                        {notes.join('  ·  ')}
                      </Text>
                    ) : null}
                    {d.method ? (
                      <Text variant="caption" muted>
                        {METHOD_LABEL[d.method]}
                      </Text>
                    ) : null}
                    {d.note ? (
                      <Text variant="caption" muted>
                        Note: {d.note}
                      </Text>
                    ) : null}
                    {d.inLocation ? (
                      <PressableScale
                        onPress={() =>
                          void Linking.openURL(
                            `https://www.google.com/maps/search/?api=1&query=${d.inLocation!.lat},${d.inLocation!.lng}`,
                          )
                        }
                        style={{ paddingVertical: 4, alignSelf: 'flex-start' }}
                      >
                        <Text variant="caption" color={colors.primary}>
                          Open check-in location in Maps
                        </Text>
                      </PressableScale>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Badge label={DAY_STATUS_LABEL[d.dayStatus]} t={DAY_STATUS_TONE[d.dayStatus]} />
                    {d.ledger && d.ledger.paid > 0 && d.ledger.paid < 1 ? (
                      <Badge label={`Paid ${formatDays(d.ledger.paid)}`} t="neutral" />
                    ) : null}
                    {d.missingOut ? <Badge label="Missing out" t="warning" /> : null}
                    {d.corrected ? <Badge label="Corrected" t="info" /> : null}
                    {askable ? (
                      <PressableScale onPress={() => onRequestCorrection!(d)} style={styles.editLink}>
                        <Feather name="edit-3" size={12} color={colors.primary} />
                        <Text variant="caption" color={colors.primary} style={{ fontFamily: font.semibold }}>
                          Request correction
                        </Text>
                      </PressableScale>
                    ) : null}
                    {editable && onEditDay ? (
                      <PressableScale
                        onPress={() => onEditDay(d)}
                        style={styles.editLink}
                      >
                        <Feather name="edit-2" size={12} color={colors.primary} />
                        <Text variant="caption" color={colors.primary} style={{ fontFamily: font.semibold }}>
                          {d.inAt ? 'Correct' : 'Enter'}
                        </Text>
                      </PressableScale>
                    ) : null}
                  </View>
                </Card>
              );
            })}
          </View>
        </>
      )}
      {footer}
    </View>
  );
}

function Tile({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <Card style={styles.summaryTile}>
      <Text variant="caption" muted>
        {label}
      </Text>
      <Text
        variant="counter"
        color={strong ? colors.primary : undefined}
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {Number.isInteger(value) ? value : value.toFixed(1)}
      </Text>
    </Card>
  );
}

export function MyAttendanceScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const { user } = useSession();
  const current = businessMonth();
  const [month, setMonth] = useState(current);
  const [asking, setAsking] = useState<AttendanceDayDto | null>(null);
  const q = useMyAttendanceMonth(month, true);
  const ledger = useDayLedger(user?.id, month);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{
          paddingTop: insets.top + space[4],
          paddingHorizontal: space[4],
          paddingBottom: insets.bottom + space[8],
          gap: space[4],
        }}
        refreshControl={
          <PullRefresh onRefresh={() => Promise.all([q.refetch(), ledger.refetch()])} />
        }
      >
        <PageHeader
          title="My attendance"
          subtitle="Your check-ins and monthly record"
          onBack={canGoBack ? () => router.back() : undefined}
        />
        <QueryRefreshNotice query={q} />
        <MonthBody
          month={month}
          onPrev={() => setMonth((m) => addMonths(m, -1))}
          onNext={() => month < current && setMonth((m) => addMonths(m, 1))}
          canNext={month < current}
          isPending={q.isPending}
          fetchStatus={q.fetchStatus}
          isError={hasReadError(q)}
          error={q.error}
          onRetry={() => void q.refetch()}
          data={q.data}
          ledger={ledger.data}
          showCheckIn
          onRequestCorrection={setAsking}
          footer={
            user ? (
              <View style={{ gap: space[4] }}>
                <OvertimeCard userId={user.id} month={month} />
                <MyCorrections />
              </View>
            ) : null
          }
        />
      </ScrollView>
      <RequestCorrectionSheet day={asking} onClose={() => setAsking(null)} />
    </>
  );
}

export function PersonAttendanceScreen({ userId }: { userId: string }) {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const { month: monthParam } = useLocalSearchParams<{ month?: string }>();
  const current = businessMonth();
  const initialMonth =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam) && monthParam <= current ? monthParam : current;
  const [month, setMonth] = useState(initialMonth);
  const [correctTarget, setCorrectTarget] = useState<CorrectDayTarget | null>(null);
  const q = useUserAttendanceMonth(userId, month);
  const ledger = useDayLedger(userId, month);
  const canEdit = user?.role === 'ADMIN' || user?.role === 'HR';

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: q.data?.name ?? 'Attendance',
          headerShadowVisible: false,
          headerTintColor: colors.primary,
        }}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space[4], paddingBottom: insets.bottom + space[8] }}
        refreshControl={
          <PullRefresh onRefresh={() => Promise.all([q.refetch(), ledger.refetch()])} />
        }
      >
        <QueryRefreshNotice query={q} />
        <MonthBody
          month={month}
          onPrev={() => setMonth((m) => addMonths(m, -1))}
          onNext={() => month < current && setMonth((m) => addMonths(m, 1))}
          canNext={month < current}
          isPending={q.isPending}
          fetchStatus={q.fetchStatus}
          isError={hasReadError(q)}
          error={q.error}
          onRetry={() => void q.refetch()}
          data={q.data}
          ledger={ledger.data}
          canEdit={canEdit}
          footer={
            <View style={{ gap: space[4] }}>
              <OvertimeCard userId={userId} month={month} />
              <PersonLeaveCard userId={userId} />
            </View>
          }
          onEditDay={(day) =>
            setCorrectTarget({
              userId,
              name: q.data?.name ?? 'Employee',
              date: day.date,
              day,
            })
          }
        />
      </ScrollView>

      <CorrectDaySheet target={correctTarget} onClose={() => setCorrectTarget(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space[1],
    paddingHorizontal: space[2],
  },
  stepBtn: {
    width: hit,
    height: hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: space[2],
  },
  summaryTile: {
    flex: 1,
    padding: space[3],
    gap: 2,
  },
  calRow: {
    flexDirection: 'row',
    gap: 4,
  },
  calHead: {
    flex: 1,
    textAlign: 'center',
    fontFamily: font.semibold,
  },
  calCell: {
    flex: 1,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  calMissingOut: {
    borderWidth: 1.5,
    borderColor: tone.warning.fg,
  },
  calSelected: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  correctedDot: {
    position: 'absolute',
    bottom: 3,
    width: 4,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: tone.info.fg,
  },
  dayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  editLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
});
