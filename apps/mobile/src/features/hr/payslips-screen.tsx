import { ScrollView, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PayslipDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, space, tone, type Tone } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { formatMonthLabel } from '@/lib/format';
import { formatDays, formatMinutes, formatPaise } from './hr-helpers';
import { useMyPayslips, usePayslip } from './use-hr';

const STATUS: Record<PayslipDto['status'], { label: string; t: Tone }> = {
  DRAFT: { label: 'Draft', t: 'neutral' },
  FINALIZED: { label: 'Final', t: 'info' },
  PAID: { label: 'Paid', t: 'success' },
};

const header = (title: string) => (
  <Stack.Screen
    options={{ headerShown: true, title, headerShadowVisible: false, headerTintColor: colors.primary }}
  />
);

function LoadError({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  return (
    <View style={{ alignItems: 'center', gap: space[3], paddingVertical: space[8] }}>
      <Text muted style={{ textAlign: 'center' }}>
        {error instanceof ApiError && (error.status === 403 || error.status === 404)
          ? 'This payslip is not available to you.'
          : (error?.message ?? 'Could not load payslips.')}
      </Text>
      <Button title="Retry" variant="outline" onPress={onRetry} />
    </View>
  );
}

/** My payslips, newest month first (web: HR → My payslips). Amounts arrive in paise. */
export function PayslipsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const q = useMyPayslips();
  const items = [...(q.data ?? [])].sort((a, b) => b.month.localeCompare(a.month));

  return (
    <>
      {header('Payslips')}
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space[4], gap: space[3], paddingBottom: insets.bottom + space[8] }}
        refreshControl={<PullRefresh onRefresh={() => q.refetch()} />}
      >
        {q.isPending ? (
          <>
            <Skeleton height={72} />
            <Skeleton height={72} />
          </>
        ) : q.isError ? (
          <LoadError error={q.error} onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState icon="credit-card" message="No payslips yet. They appear once HR runs payroll." />
        ) : (
          items.map((p) => (
            <PressableScale
              key={p.id}
              onPress={() => router.push(`/hr/payslips/${p.id}` as Href)}
              accessibilityRole="button"
              accessibilityLabel={`Payslip for ${formatMonthLabel(p.month)}`}
            >
              <Card style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="label">{formatMonthLabel(p.month)}</Text>
                  <Text variant="caption" muted>
                    Gross {formatPaise(p.gross)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text variant="section" style={styles.tabular}>
                    {formatPaise(p.net)}
                  </Text>
                  <Badge label={STATUS[p.status].label} t={STATUS[p.status].t} />
                </View>
                <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
              </Card>
            </PressableScale>
          ))
        )}
      </ScrollView>
    </>
  );
}

function Line({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={styles.line}>
        <Text variant={strong ? 'label' : 'body'} style={{ flex: 1 }}>
          {label}
        </Text>
        <Text variant={strong ? 'label' : 'body'} style={styles.tabular}>
          {value}
        </Text>
      </View>
      {note ? (
        <Text variant="caption" muted>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

/** One payslip: earnings, deductions, adjustments and the days it was paid for. */
export function PayslipDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const q = usePayslip(id ?? '');
  const p = q.data;

  const earnings = p?.lines.filter((l) => l.kind === 'EARNING' && l.amount !== 0) ?? [];
  const deductions = p?.lines.filter((l) => l.kind === 'DEDUCTION' && l.amount !== 0) ?? [];
  const employer = p?.lines.filter((l) => l.kind === 'EMPLOYER_CONTRIBUTION' && l.amount !== 0) ?? [];

  return (
    <>
      {header(p ? formatMonthLabel(p.month) : 'Payslip')}
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space[4], gap: space[4], paddingBottom: insets.bottom + space[8] }}
        refreshControl={<PullRefresh onRefresh={() => q.refetch()} />}
      >
        {q.isPending ? (
          <>
            <Skeleton height={120} />
            <Skeleton height={200} />
          </>
        ) : q.isError || !p ? (
          <LoadError error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <Card style={{ gap: space[2] }}>
              <View style={styles.line}>
                <View style={{ flex: 1 }}>
                  <Text variant="label">{p.name}</Text>
                  <Text variant="caption" muted>
                    {[p.designation, p.employeeCode].filter(Boolean).join(' · ') || p.employmentType}
                  </Text>
                </View>
                <Badge label={STATUS[p.status].label} t={STATUS[p.status].t} />
              </View>
              <Text variant="caption" muted>
                Take-home pay
              </Text>
              <Text variant="counter" color={colors.primary} style={styles.tabular}>
                {formatPaise(p.totals.net)}
              </Text>
              {p.status === 'DRAFT' ? (
                <Text variant="caption" color={tone.warning.fg}>
                  Draft: HR may still change this payslip.
                </Text>
              ) : null}
            </Card>

            <Card style={{ gap: space[2] }}>
              <Text variant="section">Days</Text>
              <Line label="Paid days" value={`${p.days.paidDays} of ${p.days.days}`} strong />
              <Line label="Present" value={String(p.days.present + p.days.halfDays / 2)} />
              {p.days.leave > 0 ? <Line label="Leave" value={formatDays(p.days.leave)} /> : null}
              {p.days.lopDays > 0 ? <Line label="Unpaid (LOP)" value={formatDays(p.days.lopDays)} /> : null}
              <Text variant="caption" muted>
                {p.factorExplain}
              </Text>
            </Card>

            <Card style={{ gap: space[2] }}>
              <Text variant="section">Earnings</Text>
              {earnings.map((l) => (
                <Line key={l.code} label={l.name} value={formatPaise(l.amount)} note={l.explain || undefined} />
              ))}
              {p.adjustments
                .filter((a) => a.kind === 'EARNING')
                .map((a) => (
                  <Line key={a.id} label={a.label} value={formatPaise(a.amount)} note={a.note ?? undefined} />
                ))}
              <Line label="Gross" value={formatPaise(p.totals.gross)} strong />
            </Card>

            <Card style={{ gap: space[2] }}>
              <Text variant="section">Deductions</Text>
              {deductions.length === 0 && !p.adjustments.some((a) => a.kind === 'DEDUCTION') ? (
                <Text variant="caption" muted>
                  None this month.
                </Text>
              ) : null}
              {deductions.map((l) => (
                <Line key={l.code} label={l.name} value={formatPaise(l.amount)} note={l.explain || undefined} />
              ))}
              {p.adjustments
                .filter((a) => a.kind === 'DEDUCTION')
                .map((a) => (
                  <Line key={a.id} label={a.label} value={formatPaise(a.amount)} note={a.note ?? undefined} />
                ))}
              <Line label="Total deductions" value={formatPaise(p.totals.deductions)} strong />
            </Card>

            {p.overtime && (p.overtime.amount > 0 || p.overtime.allowed) ? (
              <Card style={{ gap: space[2] }}>
                <Text variant="section">Overtime</Text>
                {(
                  [
                    ['WORKING_DAY', 'Working days'],
                    ['WEEKLY_OFF', 'Weekly offs'],
                    ['HOLIDAY', 'Holidays'],
                  ] as const
                ).map(([k, label]) =>
                  p.overtime!.effective[k] > 0 ? (
                    <Line
                      key={k}
                      label={p.overtime!.multipliers ? `${label} (×${p.overtime!.multipliers[k]})` : label}
                      value={formatMinutes(p.overtime!.effective[k])}
                    />
                  ) : null,
                )}
                <Line label="Overtime pay" value={formatPaise(p.overtime.amount)} strong />
                <Text variant="caption" muted>
                  {p.overtime.ruleSummary}
                </Text>
                {p.overtime.hr?.note ? (
                  <Text variant="caption" muted>
                    HR note{p.overtime.hr.byName ? ` (${p.overtime.hr.byName})` : ''}: {p.overtime.hr.note}
                  </Text>
                ) : null}
              </Card>
            ) : null}

            {employer.length > 0 ? (
              <Card style={{ gap: space[2] }}>
                <Text variant="section">Paid by the company for you</Text>
                {employer.map((l) => (
                  <Line key={l.code} label={l.name} value={formatPaise(l.amount)} />
                ))}
              </Card>
            ) : null}

            {p.bank.accountLast4 ? (
              <Text variant="caption" muted>
                Paid to account ending {p.bank.accountLast4}
                {p.bank.ifsc ? ` (${p.bank.ifsc})` : ''}
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  tabular: { fontFamily: font.medium, fontVariant: ['tabular-nums'] },
});
