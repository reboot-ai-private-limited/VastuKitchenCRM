import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNetInfo } from '@react-native-community/netinfo';
import {
  OPS_ITEM_LABEL,
  OPS_STAGE_LABEL,
  PAYMENT_MODES,
  type OpsHealth,
  type OpsItemDto,
  type OpsStageDto,
  type OpsStageKey,
  type PaymentMode,
  type ProjectDto,
} from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space, tone, type Tone } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { addDays, businessDate, formatDay, formatINR } from '@/lib/format';
import { softTick } from '@/lib/haptics';
import {
  useCompleteOpsStage,
  useOpsJob,
  useRaiseOpsRequirement,
  useRecordOpsPayment,
  useRemoveOpsPayment,
  useResolveOpsRequirement,
  useSetOpsForecast,
  useSetOpsItem,
  useSetOpsOrderValue,
  useStartOps,
} from './use-projects';

const HEALTH_META: Record<OpsHealth, { label: string; t: Tone }> = {
  ON_TRACK: { label: 'On track', t: 'success' },
  AT_RISK: { label: 'At risk', t: 'warning' },
  LATE: { label: 'Late', t: 'danger' },
  NONE: { label: 'No date', t: 'neutral' },
  DONE: { label: 'Done', t: 'info' },
};

const STAGE_STATUS_META: Record<OpsStageDto['status'], { label: string; t: Tone }> = {
  LOCKED: { label: 'Waiting', t: 'neutral' },
  ACTIVE: { label: 'Active', t: 'info' },
  DONE: { label: 'Done', t: 'success' },
};

const STAGE_ACTION: Record<OpsStageKey, string> = {
  FINAL_ESTIMATE: 'Mark estimate final',
  PRODUCTION_LISTS: 'Mark lists done',
  MATERIAL: 'Mark material ready',
  FACTORY: 'Mark factory work done',
  PAYMENT: 'Clear for dispatch',
  DISPATCH: 'Mark dispatched',
  INSTALLATION: 'Mark installed',
  HANDOVER: 'Hand over',
};

const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  CHEQUE: 'Cheque',
  CARD: 'Card',
  OTHER: 'Other',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRealCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

const errorText = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

type SheetState =
  | { kind: 'forecast'; stage: OpsStageDto }
  | { kind: 'complete'; stage: OpsStageDto }
  | { kind: 'raise-req' }
  | { kind: 'resolve-req'; requirementId: string; text: string }
  | { kind: 'order-value' }
  | { kind: 'record-payment' }
  | null;

export function OperationsSegment({
  project,
  startable = false,
  startBlocked,
}: {
  project: ProjectDto;
  startable?: boolean;
  startBlocked?: string | undefined;
}) {
  const net = useNetInfo();
  const isOffline = net.isConnected === false || net.isInternetReachable === false;

  const q = useOpsJob(project.id);
  const startMut = useStartOps(project.id);
  const forecastMut = useSetOpsForecast(project.id);
  const itemMut = useSetOpsItem(project.id);
  const completeMut = useCompleteOpsStage(project.id);
  const raiseReqMut = useRaiseOpsRequirement(project.id);
  const resolveReqMut = useResolveOpsRequirement(project.id);
  const orderValueMut = useSetOpsOrderValue(project.id);
  const recordPayMut = useRecordOpsPayment(project.id);
  const removePayMut = useRemoveOpsPayment(project.id);

  const [sheet, setSheet] = useState<SheetState>(null);
  const [forecastOn, setForecastOn] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [reqText, setReqText] = useState('');
  const [orderValueText, setOrderValueText] = useState('');
  const [payAmountText, setPayAmountText] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('UPI');
  const [payDate, setPayDate] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [sheetError, setSheetError] = useState<string | null>(null);

  const requireOnline = () => {
    if (!isOffline) return true;
    Alert.alert('Connection required', 'Production updates require an internet connection.');
    return false;
  };

  const openForecast = (stage: OpsStageDto) => {
    if (!requireOnline()) return;
    setForecastOn(stage.forecastOn ?? businessDate());
    setReason('');
    setSheetError(null);
    setSheet({ kind: 'forecast', stage });
  };

  const openComplete = (stage: OpsStageDto) => {
    if (!requireOnline()) return;
    setNote('');
    setSheetError(null);
    setSheet({ kind: 'complete', stage });
  };

  const submitForecast = () => {
    if (sheet?.kind !== 'forecast' || !requireOnline()) return;
    const nextDate = forecastOn.trim();
    if (!isRealCalendarDate(nextDate)) {
      setSheetError('Use a real calendar date (YYYY-MM-DD).');
      return;
    }
    const movingExisting = sheet.stage.forecastOn !== null && sheet.stage.forecastOn !== nextDate;
    const trimmedReason = reason.trim();
    if (movingExisting && trimmedReason.length < 3) {
      setSheetError('Give a reason (at least 3 characters) when moving a forecast date.');
      return;
    }
    setSheetError(null);
    forecastMut.mutate(
      {
        stage: sheet.stage.key,
        body: {
          forecastOn: nextDate,
          ...(movingExisting ? { reason: trimmedReason } : {}),
        },
      },
      {
        onSuccess: () => setSheet(null),
        onError: (e) => setSheetError(errorText(e, 'Could not save forecast date.')),
      },
    );
  };

  const toggleItem = (stage: OpsStageDto, item: OpsItemDto) => {
    if (!requireOnline()) return;
    softTick();
    itemMut.mutate(
      {
        stage: stage.key,
        item: item.key,
        body: { done: !item.done },
      },
      {
        onError: (e) =>
          Alert.alert('Could not update step', errorText(e, 'Something went wrong. Try again.')),
      },
    );
  };

  const submitComplete = () => {
    if (sheet?.kind !== 'complete' || !requireOnline()) return;
    const trimmed = note.trim();
    setSheetError(null);
    completeMut.mutate(
      {
        stage: sheet.stage.key,
        body: trimmed ? { note: trimmed } : {},
      },
      {
        onSuccess: () => setSheet(null),
        onError: (e) => setSheetError(errorText(e, 'Could not complete stage.')),
      },
    );
  };

  const submitRaiseReq = () => {
    if (sheet?.kind !== 'raise-req' || !requireOnline()) return;
    const text = reqText.trim();
    if (!text) {
      setSheetError('Describe what is needed.');
      return;
    }
    setSheetError(null);
    raiseReqMut.mutate(
      { text, media: [] },
      {
        onSuccess: () => setSheet(null),
        onError: (e) => setSheetError(errorText(e, 'Could not raise requirement.')),
      },
    );
  };

  const submitResolveReq = () => {
    if (sheet?.kind !== 'resolve-req' || !requireOnline()) return;
    const resText = note.trim();
    setSheetError(null);
    resolveReqMut.mutate(
      { id: sheet.requirementId, ...(resText ? { resolution: resText } : {}) },
      {
        onSuccess: () => setSheet(null),
        onError: (e) => setSheetError(errorText(e, 'Could not resolve requirement.')),
      },
    );
  };

  const submitOrderValue = () => {
    if (sheet?.kind !== 'order-value' || !requireOnline()) return;
    const cleaned = orderValueText.trim().replace(/[,\s]/g, '');
    const n = /^\d+$/.test(cleaned) ? Number.parseInt(cleaned, 10) : Number.NaN;
    if (!Number.isFinite(n) || n < 0) {
      setSheetError('Enter a valid non-negative whole rupee amount.');
      return;
    }
    setSheetError(null);
    orderValueMut.mutate(n, {
      onSuccess: () => setSheet(null),
      onError: (e) => setSheetError(errorText(e, 'Could not update order value.')),
    });
  };

  const submitRecordPayment = () => {
    if (sheet?.kind !== 'record-payment' || !requireOnline()) return;
    const cleaned = payAmountText.trim().replace(/[,\s]/g, '');
    const amount = /^\d+$/.test(cleaned) ? Number.parseInt(cleaned, 10) : Number.NaN;
    if (!Number.isFinite(amount) || amount <= 0) {
      setSheetError('Enter a valid positive rupee amount.');
      return;
    }
    const dateVal = payDate.trim();
    if (dateVal && !isRealCalendarDate(dateVal)) {
      setSheetError('Use YYYY-MM-DD for payment date.');
      return;
    }
    setSheetError(null);
    recordPayMut.mutate(
      {
        amount,
        mode: payMode,
        ...(dateVal ? { paidOn: dateVal } : {}),
        ...(payRef.trim() ? { reference: payRef.trim() } : {}),
        ...(payNote.trim() ? { note: payNote.trim() } : {}),
      },
      {
        onSuccess: () => setSheet(null),
        onError: (e) => setSheetError(errorText(e, 'Could not record payment.')),
      },
    );
  };

  if (q.isPending) {
    return (
      <QueryLoading query={q}><View style={[styles.root, { padding: space[4], gap: space[3] }]}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} height={96} />
        ))}
      </View></QueryLoading>
    );
  }

  if (hasReadError(q) && q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403)) {
    const forbidden = q.error.status === 403;
    return (
      <View style={styles.centerState}>
        <EmptyState
          icon="layers"
          message={
            forbidden
              ? "You don't have permission to view production for this project."
              : startable
                ? (startBlocked ?? 'Send this project to production once design is approved.')
                : 'Not in production yet.'
          }
        />
        {!forbidden && startable && !startBlocked ? (
          <Button
            title={startMut.isPending ? 'Sending...' : 'Send to production'}
            loading={startMut.isPending}
            disabled={isOffline}
            onPress={() => {
              if (!requireOnline()) return;
              startMut.mutate(undefined, {
                onError: (e) => Alert.alert('Could not start production', errorText(e, 'Try again.')),
              });
            }}
          />
        ) : null}
      </View>
    );
  }

  if (hasReadError(q) || !q.data) {
    return (
      <View style={styles.centerState}>
        <Text muted style={{ textAlign: 'center' }}>
          Could not load production job. Check your connection.
        </Text>
        <Button title="Try again" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  }

  const job = q.data;
  const openReqs = job.requirements.filter((r) => r.status === 'OPEN').length;
  const movingForecast =
    sheet?.kind === 'forecast' &&
    sheet.stage.forecastOn !== null &&
    sheet.stage.forecastOn !== forecastOn.trim();

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <PullRefresh onRefresh={() => q.refetch()} />
        }
      >
        <QueryRefreshNotice query={q} />
        <View style={[styles.banner, isOffline ? styles.offlineBanner : undefined]}>
          <Feather
            name={isOffline ? 'wifi-off' : 'cloud'}
            size={15}
            color={isOffline ? colors.destructive : colors.inkMuted}
          />
          <Text
            variant="caption"
            color={isOffline ? colors.destructive : colors.inkMuted}
            style={{ flex: 1 }}
          >
            {isOffline
              ? 'You are offline. Production updates require an internet connection.'
              : 'Updates save online immediately.'}
          </Text>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="caption" muted>
                Current stage
              </Text>
              <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
                {job.currentStage ? OPS_STAGE_LABEL[job.currentStage] : 'Handed over'}
              </Text>
            </View>
            <Badge label={HEALTH_META[job.health].label} t={HEALTH_META[job.health].t} />
          </View>
          {openReqs > 0 ? (
            <Text variant="caption" color={tone.warning.fg}>
              {openReqs} open additional requirement{openReqs === 1 ? '' : 's'}
            </Text>
          ) : null}
        </View>

        {job.stages.map((stage) => {
          const statusMeta = STAGE_STATUS_META[stage.status];
          const healthMeta = HEALTH_META[stage.health];
          const canTick = stage.canAct && stage.status === 'ACTIVE' && !isOffline;
          const teamText =
            stage.team.length > 0
              ? stage.team.map((m) => (m.lead ? `${m.name} (Lead)` : m.name)).join(', ')
              : 'Unassigned';

          return (
            <View key={stage.key} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.rowWrap}>
                    <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
                      {OPS_STAGE_LABEL[stage.key]}
                    </Text>
                    <Badge label={statusMeta.label} t={statusMeta.t} />
                    {stage.status !== 'LOCKED' ? (
                      <Badge label={healthMeta.label} t={healthMeta.t} />
                    ) : null}
                  </View>
                  <Text variant="caption" muted>
                    Team: {teamText}
                  </Text>
                  <View style={styles.rowWrap}>
                    <Text variant="caption" muted>
                      Forecast: {stage.forecastOn ? formatDay(stage.forecastOn) : 'Not set'}
                    </Text>
                    {stage.slips > 0 ? (
                      <Text variant="caption" color={tone.warning.fg}>
                        Moved {stage.slips}x
                      </Text>
                    ) : null}
                    {stage.doneAt ? (
                      <Text variant="caption" color={tone.success.fg}>
                        Done {formatDay(stage.doneAt.slice(0, 10))}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>

              {stage.items.length > 0 ? (
                <View style={styles.itemsWrap}>
                  {stage.items.map((item) => (
                    <PressableScale
                      key={item.key}
                      disabled={!canTick || itemMut.isPending}
                      onPress={() => toggleItem(stage, item)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: item.done, disabled: !canTick }}
                      style={styles.itemRow}
                    >
                      <View style={[styles.checkCircle, item.done && styles.checkCircleDone]}>
                        {item.done ? (
                          <Feather name="check" size={12} color={colors.primaryForeground} />
                        ) : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          color={item.done ? colors.inkMuted : colors.inkDeep}
                          style={item.done ? styles.doneText : undefined}
                        >
                          {OPS_ITEM_LABEL[item.key]}
                        </Text>
                        {item.files.length > 0 ? (
                          <Text variant="caption" muted>
                            {item.files.length} file{item.files.length === 1 ? '' : 's'} attached
                          </Text>
                        ) : null}
                      </View>
                    </PressableScale>
                  ))}
                </View>
              ) : null}

              {stage.note ? (
                <Text variant="caption" muted style={styles.stageNote}>
                  Note: {stage.note}
                </Text>
              ) : null}

              {stage.canAct && stage.status !== 'DONE' ? (
                <View style={styles.actionRow}>
                  <Button
                    title={stage.forecastOn ? 'Move date' : 'Set forecast'}
                    variant="outline"
                    size="sm"
                    disabled={isOffline}
                    onPress={() => openForecast(stage)}
                  />
                  {stage.status === 'ACTIVE' ? (
                    <Button
                      title={STAGE_ACTION[stage.key]}
                      size="sm"
                      disabled={isOffline}
                      onPress={() => openComplete(stage)}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}

        {job.money !== null ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
                  Payments
                </Text>
                <View style={styles.rowWrap}>
                  <Text variant="caption" muted>
                    Order: {job.money.orderValue !== null ? formatINR(job.money.orderValue) : 'Not set'}
                  </Text>
                  <Text variant="caption" muted>
                    Paid: {formatINR(job.money.paid)}
                  </Text>
                  {job.money.balance !== null ? (
                    <Text variant="caption" color={colors.inkDeep}>
                      Balance: {formatINR(job.money.balance)}
                    </Text>
                  ) : null}
                </View>
                {job.money.clearedForDispatch ? (
                  <Text variant="caption" color={tone.success.fg}>
                    Cleared for dispatch
                    {job.money.clearedForDispatch.note
                      ? ` (${job.money.clearedForDispatch.note})`
                      : ''}
                  </Text>
                ) : null}
              </View>
            </View>

            {job.money.payments.map((p) => (
              <View key={p.id} style={styles.paymentRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="label" color={colors.inkDeep}>
                    {formatINR(p.amount)} · {PAYMENT_MODE_LABEL[p.mode]}
                  </Text>
                  <Text variant="caption" muted>
                    {formatDay(p.paidOn)}
                    {p.reference ? ` · ${p.reference}` : ''}
                    {p.note ? ` · ${p.note}` : ''}
                  </Text>
                </View>
                {job.money?.canEdit ? (
                  <PressableScale
                    disabled={isOffline || removePayMut.isPending}
                    onPress={() => {
                      if (!requireOnline()) return;
                      Alert.alert('Remove payment?', `Remove ${formatINR(p.amount)} receipt?`, [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Remove',
                          style: 'destructive',
                          onPress: () =>
                            removePayMut.mutate(p.id, {
                              onError: (e) =>
                                Alert.alert('Could not remove payment', errorText(e, 'Try again.')),
                            }),
                        },
                      ]);
                    }}
                    accessibilityLabel="Remove payment"
                    style={{ padding: space[2] }}
                  >
                    <Feather name="trash-2" size={16} color={colors.destructive} />
                  </PressableScale>
                ) : null}
              </View>
            ))}

            {job.money.canEdit ? (
              <View style={styles.actionRow}>
                <Button
                  title="Order value"
                  variant="outline"
                  size="sm"
                  disabled={isOffline}
                  onPress={() => {
                    if (!requireOnline()) return;
                    setOrderValueText(
                      job.money?.orderValue !== null && job.money?.orderValue !== undefined
                        ? String(job.money.orderValue)
                        : '',
                    );
                    setSheetError(null);
                    setSheet({ kind: 'order-value' });
                  }}
                />
                <Button
                  title="Record payment"
                  size="sm"
                  disabled={isOffline}
                  onPress={() => {
                    if (!requireOnline()) return;
                    setPayAmountText('');
                    setPayMode('UPI');
                    setPayDate(businessDate());
                    setPayRef('');
                    setPayNote('');
                    setSheetError(null);
                    setSheet({ kind: 'record-payment' });
                  }}
                />
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={[styles.cardHeader, styles.rowBetween]}>
            <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
              Additional requirements ({job.requirements.length})
            </Text>
            <Button
              title="Raise"
              variant="outline"
              size="sm"
              disabled={isOffline}
              onPress={() => {
                if (!requireOnline()) return;
                setReqText('');
                setSheetError(null);
                setSheet({ kind: 'raise-req' });
              }}
            />
          </View>

          {job.requirements.length === 0 ? (
            <Text variant="caption" muted style={styles.stageNote}>
              No additional requirements raised.
            </Text>
          ) : (
            job.requirements.map((req) => (
              <View key={req.id} style={styles.reqRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.rowWrap}>
                    <Badge
                      label={req.status === 'OPEN' ? 'Open' : 'Resolved'}
                      t={req.status === 'OPEN' ? 'warning' : 'success'}
                    />
                    {req.raisedBy ? (
                      <Text variant="caption" muted>
                        by {req.raisedBy.name}
                      </Text>
                    ) : null}
                  </View>
                  <Text color={colors.inkDeep}>{req.text || 'Media attachment'}</Text>
                  {req.resolution ? (
                    <Text variant="caption" muted>
                      Resolution: {req.resolution}
                    </Text>
                  ) : null}
                </View>
                {req.status === 'OPEN' ? (
                  <Button
                    title="Resolve"
                    variant="outline"
                    size="sm"
                    disabled={isOffline}
                    onPress={() => {
                      if (!requireOnline()) return;
                      setNote('');
                      setSheetError(null);
                      setSheet({ kind: 'resolve-req', requirementId: req.id, text: req.text });
                    }}
                  />
                ) : null}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <BottomSheet
        visible={sheet !== null}
        onClose={() => setSheet(null)}
        title={
          sheet?.kind === 'forecast'
            ? `${OPS_STAGE_LABEL[sheet.stage.key]} forecast`
            : sheet?.kind === 'complete'
              ? STAGE_ACTION[sheet.stage.key]
              : sheet?.kind === 'raise-req'
                ? 'Raise requirement'
                : sheet?.kind === 'resolve-req'
                  ? 'Resolve requirement'
                  : sheet?.kind === 'order-value'
                    ? 'Set order value'
                    : sheet?.kind === 'record-payment'
                      ? 'Record payment'
                      : ''
        }
        footer={
          sheet ? (
            <Button
              title="Save"
              fullWidth
              disabled={isOffline}
              loading={
                forecastMut.isPending ||
                completeMut.isPending ||
                raiseReqMut.isPending ||
                resolveReqMut.isPending ||
                orderValueMut.isPending ||
                recordPayMut.isPending
              }
              onPress={() => {
                if (sheet.kind === 'forecast') submitForecast();
                else if (sheet.kind === 'complete') submitComplete();
                else if (sheet.kind === 'raise-req') submitRaiseReq();
                else if (sheet.kind === 'resolve-req') submitResolveReq();
                else if (sheet.kind === 'order-value') submitOrderValue();
                else if (sheet.kind === 'record-payment') submitRecordPayment();
              }}
            />
          ) : undefined
        }
      >
        {sheet?.kind === 'forecast' ? (
          <View style={{ gap: space[3] }}>
            <Input
              label="Forecast date (YYYY-MM-DD)"
              value={forecastOn}
              onChangeText={setForecastOn}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
            />
            <View style={styles.chipWrap}>
              {[0, 3, 7].map((d) => {
                const label = d === 0 ? 'Today' : d === 3 ? '+3 days' : '+1 week';
                return (
                  <PressableScale
                    key={d}
                    onPress={() => setForecastOn(addDays(businessDate(), d))}
                    style={styles.chip}
                  >
                    <Text variant="caption" color={colors.inkDeep}>
                      {label}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
            {movingForecast ? (
              <Input
                label="Reason for moving date (notifies Admins)"
                value={reason}
                onChangeText={setReason}
                placeholder="Why is this date moving?"
                multiline
              />
            ) : null}
            {sheetError ? (
              <Text variant="caption" color={colors.destructive}>
                {sheetError}
              </Text>
            ) : null}
          </View>
        ) : sheet?.kind === 'complete' ? (
          <View style={{ gap: space[3] }}>
            <Input
              label={
                sheet.stage.key === 'PAYMENT'
                  ? 'Clearance note (required if no payment recorded)'
                  : 'Note (optional)'
              }
              value={note}
              onChangeText={setNote}
              placeholder="Add any handover or completion note..."
              multiline
            />
            {sheetError ? (
              <Text variant="caption" color={colors.destructive}>
                {sheetError}
              </Text>
            ) : null}
          </View>
        ) : sheet?.kind === 'raise-req' ? (
          <View style={{ gap: space[3] }}>
            <Input
              label="Requirement details"
              value={reqText}
              onChangeText={setReqText}
              placeholder="What extra work or material is needed?"
              multiline
            />
            {sheetError ? (
              <Text variant="caption" color={colors.destructive}>
                {sheetError}
              </Text>
            ) : null}
          </View>
        ) : sheet?.kind === 'resolve-req' ? (
          <View style={{ gap: space[3] }}>
            {sheet.text ? <Text muted>{sheet.text}</Text> : null}
            <Input
              label="Resolution note (optional)"
              value={note}
              onChangeText={setNote}
              placeholder="How was it resolved?"
              multiline
            />
            {sheetError ? (
              <Text variant="caption" color={colors.destructive}>
                {sheetError}
              </Text>
            ) : null}
          </View>
        ) : sheet?.kind === 'order-value' ? (
          <View style={{ gap: space[3] }}>
            <Input
              label="Total order value (INR)"
              value={orderValueText}
              onChangeText={setOrderValueText}
              keyboardType="number-pad"
              placeholder="e.g. 850000"
            />
            {sheetError ? (
              <Text variant="caption" color={colors.destructive}>
                {sheetError}
              </Text>
            ) : null}
          </View>
        ) : sheet?.kind === 'record-payment' ? (
          <View style={{ gap: space[3] }}>
            <Input
              label="Amount (INR)"
              value={payAmountText}
              onChangeText={setPayAmountText}
              keyboardType="number-pad"
              placeholder="e.g. 250000"
            />
            <View style={{ gap: space[2] }}>
              <Text variant="label" color={colors.inkDeep}>
                Payment mode
              </Text>
              <View style={styles.chipWrap}>
                {PAYMENT_MODES.map((m) => {
                  const active = payMode === m;
                  return (
                    <PressableScale
                      key={m}
                      onPress={() => setPayMode(m)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text
                        variant="caption"
                        color={active ? colors.primaryForeground : colors.inkDeep}
                        style={{ fontFamily: active ? font.semibold : font.medium }}
                      >
                        {PAYMENT_MODE_LABEL[m]}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
            </View>
            <Input
              label="Paid on (YYYY-MM-DD)"
              value={payDate}
              onChangeText={setPayDate}
              placeholder="YYYY-MM-DD"
            />
            <Input
              label="Reference (optional)"
              value={payRef}
              onChangeText={setPayRef}
              placeholder="UTR, cheque no., etc."
            />
            <Input
              label="Note (optional)"
              value={payNote}
              onChangeText={setPayNote}
              placeholder="Any payment note"
            />
            {sheetError ? (
              <Text variant="caption" color={colors.destructive}>
                {sheetError}
              </Text>
            ) : null}
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[3],
    padding: space[6],
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.md,
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  offlineBanner: { borderColor: colors.destructive, backgroundColor: colors.card },
  summaryCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: space[3],
    gap: space[2],
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
  },
  cardHeader: {
    padding: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
  },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space[2],
  },
  itemsWrap: {
    paddingVertical: space[1],
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: hit,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
  },
  checkCircle: {
    width: 20,
    height: 20,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleDone: {
    backgroundColor: tone.success.fg,
    borderColor: tone.success.fg,
  },
  doneText: { textDecorationLine: 'line-through' },
  stageNote: { paddingHorizontal: space[3], paddingVertical: space[2] },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[2],
    padding: space[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  reqRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    padding: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: 34,
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.tealStrong,
    borderColor: colors.tealStrong,
  },
});
