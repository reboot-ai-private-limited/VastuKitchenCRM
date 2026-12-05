import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import type { AttendanceDayDto, RegularizationDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space, type Tone } from '@/constants/theme';
import {
  clockToInstant,
  correctionProblem,
  formatMinutes,
  instantToClock,
} from '@/features/hr/hr-helpers';
import {
  useCancelRegularization,
  useOvertime,
  useRegularizations,
  useRequestRegularization,
} from '@/features/hr/use-hr';
import { ApiError } from '@/lib/api/client';
import { businessDate, formatDay, formatTime, timeAgo } from '@/lib/format';

export const REQUEST_STATUS: Record<RegularizationDto['status'], { label: string; t: Tone }> = {
  PENDING: { label: 'Waiting', t: 'warning' },
  APPROVED: { label: 'Approved', t: 'success' },
  REJECTED: { label: 'Rejected', t: 'danger' },
  CANCELLED: { label: 'Cancelled', t: 'neutral' },
};

const times = (inAt: string | null, outAt: string | null) =>
  inAt ? `${formatTime(inAt)}${outAt ? ` – ${formatTime(outAt)}` : ' – no out'}` : 'nothing';

/** A person asks their lead (or HR) to correct one of their own days. */
export function RequestCorrectionSheet({
  day,
  onClose,
}: {
  day: AttendanceDayDto | null;
  onClose: () => void;
}) {
  if (!day) {
    return (
      <BottomSheet visible={false} onClose={onClose} title="Request a correction">
        {null}
      </BottomSheet>
    );
  }
  return <RequestForm key={day.date} day={day} onClose={onClose} />;
}

function RequestForm({ day, onClose }: { day: AttendanceDayDto; onClose: () => void }) {
  const ask = useRequestRegularization();
  const [inAt, setInAt] = useState(instantToClock(day.inAt) || '09:30');
  const [outAt, setOutAt] = useState(instantToClock(day.outAt));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const send = () => {
    const problem = correctionProblem({ date: day.date, today: businessDate(), inAt, outAt, reason });
    if (problem) return setError(problem);
    setError(null);
    ask.mutate(
      {
        date: day.date,
        inAt: clockToInstant(day.date, inAt.trim()),
        outAt: outAt.trim() ? clockToInstant(day.date, outAt.trim()) : null,
        reason: reason.trim(),
      },
      {
        onSuccess: () => {
          onClose();
          Alert.alert('Sent for approval', 'Your lead or HR will approve or reject it.');
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not send. Try again.'),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title="Request a correction"
      subtitle={`${formatDay(day.date)} · now ${times(day.inAt, day.outAt)}`}
      footer={<Button title="Send for approval" onPress={send} loading={ask.isPending} fullWidth />}
    >
      <View style={{ gap: space[3] }}>
        <Input label="In-time (IST, 24h HH:mm)" value={inAt} onChangeText={setInAt} placeholder="09:30" />
        <Chips values={['09:00', '09:30', '10:00', '10:30']} onPick={setInAt} />
        <Input
          label="Out-time (optional, 24h HH:mm)"
          value={outAt}
          onChangeText={setOutAt}
          placeholder="18:30"
        />
        <Chips values={['18:00', '18:30', '19:00', '19:30']} onPick={setOutAt} />
        <Input
          label="Why (your lead sees this)"
          value={reason}
          onChangeText={setReason}
          placeholder="e.g. Forgot to punch out, phone had no network"
          maxLength={300}
          multiline
        />
        {error ? (
          <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

function Chips({ values, onPick }: { values: string[]; onPick: (v: string) => void }) {
  return (
    <View style={styles.chipRow}>
      {values.map((t) => (
        <PressableScale key={t} onPress={() => onPick(t)} style={styles.chip}>
          <Text variant="caption" color={colors.inkDeep} style={styles.tabular}>
            {t}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** One correction request, for the person who asked or the one deciding it. */
export function CorrectionCard({
  r,
  showName,
  actions,
}: {
  r: RegularizationDto;
  showName?: boolean;
  actions?: React.ReactNode;
}) {
  const s = REQUEST_STATUS[r.status];
  return (
    <Card style={{ gap: space[2] }}>
      <View style={styles.rowTop}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label">
            {showName ? `${r.userName} · ` : ''}
            {formatDay(r.date)}
          </Text>
          <Text variant="caption" muted style={styles.tabular}>
            {times(r.before.inAt, r.before.outAt)} → {times(r.inAt, r.outAt)}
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

/** My own correction requests, newest first, with cancel while still waiting. */
export function MyCorrections() {
  const q = useRegularizations('mine');
  const cancel = useCancelRegularization();
  const items = q.data ?? [];
  if (q.isPending || q.isError || items.length === 0) return null;
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="section">My correction requests</Text>
      {items.slice(0, 10).map((r) => (
        <CorrectionCard
          key={r.id}
          r={r}
          actions={
            r.status === 'PENDING' ? (
              <Button
                title="Cancel request"
                variant="ghost"
                size="sm"
                loading={cancel.isPending && cancel.variables === r.id}
                onPress={() =>
                  cancel.mutate(r.id, {
                    onError: (e) =>
                      Alert.alert('Could not cancel', e instanceof ApiError ? e.message : 'Try again.'),
                  })
                }
              />
            ) : null
          }
        />
      ))}
    </View>
  );
}

/** The month's overtime from the punches and the person's overtime rule. Hidden when there is none. */
export function OvertimeCard({ userId, month }: { userId: string; month: string }) {
  const q = useOvertime(userId, month);
  const o = q.data;
  if (!o || (o.totalMinutes === 0 && !o.allowed)) return null;
  return (
    <Card style={{ gap: space[2] }}>
      <View style={styles.rowTop}>
        <Text variant="section" style={{ flex: 1 }}>
          Overtime
        </Text>
        <Text variant="section" style={styles.tabular}>
          {formatMinutes(o.totalMinutes)}
        </Text>
      </View>
      <Text variant="caption" muted>
        Working days {formatMinutes(o.byKind.WORKING_DAY)} · Weekly offs {formatMinutes(o.byKind.WEEKLY_OFF)} ·
        Holidays {formatMinutes(o.byKind.HOLIDAY)}
      </Text>
      <Text variant="caption" muted>
        {o.ruleSummary}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
  },
  tabular: { fontFamily: font.medium, fontVariant: ['tabular-nums'] },
});
