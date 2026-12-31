import { useOpenChat } from '@/features/whatsapp/use-open-chat';
import { QueryRefreshNotice, QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { useState } from 'react';
import * as Location from 'expo-location';
import { request } from '@/lib/api/client';
import { Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { measurementProgress, type LeadDto, DEFAULT_COUNTRY, CLOSED_LEAD_STATUSES, type LeadStatus } from '@vastu/contracts';
import { countryName } from '@/components/ui/country-field';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space, tone } from '@/constants/theme';
import { useMyPermissions } from '@/features/hr/use-hr';
import { SheetRow } from '@/features/projects/sheet-row';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { formatDate, formatPhone, formatTime } from '@/lib/format';
import { softTick } from '@/lib/haptics';
import { PendingSyncBadge } from '@/offline';
import { useCallLogger } from './call-logger';
import {
  daysInStage,
  followUpDue,
  PRIORITY_LABEL,
  PRIORITY_TONE,
  productLabel,
  SOURCE_LABEL,
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_TONE,
} from './lead-meta';
import { dateKind, mayChangeStatus, mayLogVisit, statusesFor } from './lead-helpers';
import { PrioritySheet } from './priority-sheet';
import { CallsSection, ProposalsSection, TimelineSection, WorkSection } from './lead-sections';
import { TeamSection } from './team-section';
import { AssignSheet, EditLeadSheet } from './lead-sheets';
import { StatusSheet } from './status-sheet';
import { useLeadTimeline, leadKey, useChangeLeadStatus, useLeadDetail } from './use-leads';
import { VisitLog } from './visit-log';

function stuckLabel(statusChangedAt: string): string {
  const days = daysInStage(statusChangedAt);
  if (days == null || days < 1) return 'Stuck';
  return `Stuck · ${days} ${days === 1 ? 'day' : 'days'} in stage`;
}

export function LeadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { user } = useSession();
  const q = useLeadDetail(id);
  const changeStatus = useChangeLeadStatus(id);
  const callLogger = useCallLogger(id, q.data?.phone ?? '');
  const lead = q.data;
  const perms = useMyPermissions();
  const openChat = useOpenChat();

  const [stagePickerOpen, setStagePickerOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<LeadStatus | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [priorityOpen, setPriorityOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const role = user?.role;
  const limited = role === 'MEASUREMENT' || role === 'DESIGNER';
  const fullLead = lead && 'productsOfInterest' in lead ? lead : undefined;
  const isAdmin = role === 'ADMIN';
  const canWork = isAdmin || role === 'SALES'; // Others have no call/edit/assign actions
  const canAssign = isAdmin || (role === 'SALES' && !!user?.isLead);
  // A won lead is locked; only an Admin may still change its status.
  const locked = lead?.status === 'WON';
  const canChangeStatus = mayChangeStatus(role) && (!locked || isAdmin);
  const allowedStatuses = statusesFor(role);
  const canLogVisit = mayLogVisit(role, perms.data) && !locked;
  const canMarkEstimateDone =
    isAdmin || role === 'SALES' || role === 'DESIGNER' || role === 'ESTIMATION';

  // The current status can be picked again to move its date or log a note. Never Won.
  const repeatable = (s: LeadStatus) =>
    s !== 'WON' && (!allowedStatuses || allowedStatuses.includes(s));


  const refresh = async () => {
    setRefreshing(true);
    try {
      await qc.invalidateQueries({ queryKey: ['leads'] });
      await qc.invalidateQueries({ queryKey: ['proposals', 'by-lead', id] });
    } finally {
      setRefreshing(false);
    }
  };

  let content;
  if (q.isPending) {
    content = (
      <QueryLoading query={q}><View style={{ gap: space[3] }}>
        <Skeleton height={28} width="60%" />
        <Skeleton height={44} />
        <Skeleton height={120} />
      </View></QueryLoading>
    );
  } else if (hasReadError(q) || !lead) {
    const apiError = q.error instanceof ApiError ? q.error : null;
    const notFound = apiError?.status === 404 || apiError?.status === 403;
    content = (
      <View style={{ gap: space[3], alignItems: 'center', paddingVertical: space[8] }}>
        <Text muted accessibilityRole="alert">
          {notFound ? 'This lead could not be found.' : q.error?.message ?? 'Could not load this lead.'}
        </Text>
        {apiError?.requestId ? (
          <Text muted selectable>HTTP {apiError.status} · Request {apiError.requestId}</Text>
        ) : null}
        {!notFound ? <Button title="Retry" variant="outline" onPress={() => void q.refetch()} /> : null}
      </View>
    );
  } else if (!limited && !('productsOfInterest' in lead)) {
    content = <Button title="Reload lead details" onPress={() => void q.refetch()} />;
  } else if (limited || !('productsOfInterest' in lead)) {
    content = (
      <>
        <Text color={colors.inkDeep}>{lead.name}</Text>
        {lead.contactName ? <Text>{lead.contactName}</Text> : null}
        {[lead.phone, lead.altPhone, ...lead.otherPhones.map((item) => item.phone)].map((phone, index) =>
          phone ? <Text key={index} selectable>{formatPhone(phone)}</Text> : null)}
        <Text selectable>{[lead.address, lead.city].filter(Boolean).join(', ')}</Text>
        <LeadLocation lead={lead} editable={!locked && perms.data?.leads.level === 'EDIT'} />
        {lead.measurementAt ? <Text>Measurement · {formatDate(lead.measurementAt)}, {formatTime(lead.measurementAt)}</Text> : null}
        <WorkSection leadId={id} locked={locked} ownerId={undefined} />
      </>
    );
  } else {
    const metaRows: { label: string; value: string; numeric?: boolean }[] = [
      { label: 'Phone', value: formatPhone(lead.phone), numeric: true },
      ...(lead.altPhone ? [{ label: 'Alt phone', value: formatPhone(lead.altPhone), numeric: true }] : []),
      ...(lead.email ? [{ label: 'Email', value: lead.email }] : []),
      ...(lead.contactName ? [{ label: 'Point of contact', value: lead.contactName }] : []),
      ...(lead.city ? [{ label: 'City', value: lead.city }] : []),
      ...(lead.address ? [{ label: 'Address', value: lead.address }] : []),
      ...(lead.country !== DEFAULT_COUNTRY
        ? [{ label: 'Country', value: countryName(lead.country) }]
        : []),
      ...(lead.productsOfInterest.length > 0
        ? [{ label: 'Interest', value: lead.productsOfInterest.map((p) => productLabel(p)).join(', ') }]
        : []),
      { label: 'Source', value: SOURCE_LABEL[lead.source] },
      ...(lead.nextFollowUpAt && !CLOSED_LEAD_STATUSES.includes(lead.status)
        ? [
            {
              label: 'Follow-up',
              value:
                followUpDue(lead.nextFollowUpAt).state === 'later'
                  ? formatDate(lead.nextFollowUpAt)
                  : `${formatDate(lead.nextFollowUpAt)} · ${followUpDue(lead.nextFollowUpAt).label}`,
            },
          ]
        : []),
      ...(lead.nextAction ? [{ label: 'Next action', value: lead.nextAction }] : []),
      ...(lead.status === 'MEASUREMENT_SCHEDULED' && lead.measurementAt
        ? [{ label: 'Measurement', value: `${formatDate(lead.measurementAt)}, ${formatTime(lead.measurementAt)}` }]
        : []),
      ...(lead.status === 'DESIGN_ESTIMATE_SCHEDULED' && lead.estimateAt
        ? [{ label: 'Estimate on', value: formatDate(lead.estimateAt) }]
        : []),
      ...(lead.lostReason ? [{ label: 'Lost reason', value: lead.lostReason }] : []),
    ];

    content = (
      <>
        <View style={{ gap: space[2] }}>
          <Text variant="title" color={colors.inkDeep}>
            {lead.name}
          </Text>
          <View style={styles.badgeRow}>
            <Badge label={STATUS_LABEL[lead.status]} t={STATUS_TONE[lead.status]} />
            <PendingSyncBadge filter={(i) => i.entityKey === leadKey(id)} />
          </View>
        </View>

        {role === 'SALES' && <SalesMeasurement lead={lead} />}

        {/* OFFICE leads are view/add only: no call or visit actions (01-personas-and-navigation.md section 2.6). */}
        {canWork ? (
          <View style={styles.quickRow}>
            <PressableScale
              onPress={() => {
                softTick();
                callLogger.startCall();
              }}
              accessibilityRole="button"
              accessibilityLabel={`Call ${lead.name}`}
              style={styles.quickPrimary}
            >
              <Feather name="phone" size={16} color={colors.primaryForeground} />
              <Text variant="label" color={colors.primaryForeground} style={{ fontFamily: font.semibold }}>
                Call
              </Text>
            </PressableScale>
            <PressableScale
              onPress={() => {
                softTick();
                void openChat(lead.phone, lead.name);
              }}
              accessibilityRole="button"
              accessibilityLabel={`WhatsApp ${lead.name}`}
              style={styles.quickSecondary}
            >
              <Feather name="message-circle" size={16} color={tone.success.fg} />
              <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
                WhatsApp
              </Text>
            </PressableScale>
          </View>
        ) : null}

        {lead.status === 'DESIGN_ESTIMATE_SCHEDULED' && canMarkEstimateDone ? (
          <View style={styles.estimateBar}>
            <Text variant="label" color={tone.violet.fg} style={{ flex: 1, fontFamily: font.semibold }}>
              Estimate pending
            </Text>
            <Button
              title={changeStatus.isPending ? 'Updating...' : 'Mark estimate done'}
              size="sm"
              loading={changeStatus.isPending}
              onPress={() => {
                softTick();
                changeStatus.mutate('DESIGN_ESTIMATE_DONE');
              }}
            />
          </View>
        ) : null}

        {lead.status === 'DESIGN_ESTIMATE_DONE' && canWork ? (
          <View style={styles.proposalReadyBar}>
            <Text variant="label" color={tone.success.fg} style={{ flex: 1, fontFamily: font.semibold }}>
              Ready for proposal
            </Text>
            <Button
              title="Send WhatsApp proposal"
              size="sm"
              onPress={() => {
                softTick();
                router.push(`/proposals/new?leadId=${encodeURIComponent(id)}` as Href);
              }}
            />
          </View>
        ) : null}

        {canChangeStatus ? (
          <PressableScale
            onPress={() => {
              softTick();
              setStagePickerOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Status: ${STATUS_LABEL[lead.status]}. Tap to change`}
            style={styles.stageControl}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="caption" color={colors.inkMuted}>
                Status
              </Text>
              <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
                {STATUS_LABEL[lead.status]}
              </Text>
            </View>
            <View style={styles.stageAction}>
              <Text variant="caption" color={colors.primaryPressed} style={{ fontFamily: font.semibold }}>
                Change
              </Text>
              <Feather name="chevron-down" size={16} color={colors.primaryPressed} />
            </View>
          </PressableScale>
        ) : null}

        {lead.status === 'FOLLOW_UP' &&
        canChangeStatus &&
        (!allowedStatuses || allowedStatuses.includes('FOLLOW_UP')) ? (
          <Button
            title="Reschedule follow-up"
            variant="outline"
            onPress={() => setStatusTarget('FOLLOW_UP')}
          />
        ) : null}

        <View style={styles.group}>
          {canWork ? (
            <PressableScale
              onPress={() => setPriorityOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Change priority"
              style={[styles.metaRow, styles.priorityRow]}
            >
              <Text variant="caption" color={colors.inkMuted}>
                Priority
              </Text>
              {lead.priority ? (
                <Badge label={PRIORITY_LABEL[lead.priority]} t={PRIORITY_TONE[lead.priority]} />
              ) : (
                <Text variant="label" color={colors.primaryPressed}>
                  Set
                </Text>
              )}
            </PressableScale>
          ) : null}
          {metaRows.map((row, i) => (
            <View key={row.label} style={[styles.metaRow, i > 0 && styles.rowDivider]}>
              <Text variant="caption" color={colors.inkMuted}>
                {row.label}
              </Text>
              <Text
                variant="label"
                color={colors.inkDeep}
                numberOfLines={2}
                style={[styles.metaValue, row.numeric && styles.tabular]}
              >
                {row.value}
              </Text>
            </View>
          ))}
          <View style={[styles.metaRow, styles.rowDivider]}>
            <Text variant="caption" color={colors.inkMuted}>
              Assigned
            </Text>
            <View style={styles.assignedWrap}>
              <Text
                variant="label"
                color={lead.assignedTo ? colors.inkDeep : tone.warning.fg}
                style={lead.assignedTo ? undefined : { fontFamily: font.semibold }}
              >
                {lead.assignedTo?.name ?? 'Unassigned'}
              </Text>
              {canAssign ? (
                <PressableScale
                  onPress={() => {
                    softTick();
                    setAssignOpen(true);
                  }}
                  accessibilityRole="button"
                  hitSlop={6}
                  style={[styles.assignBtn, !lead.assignedTo && styles.assignBtnPrimary]}
                >
                  <Feather
                    name="user-plus"
                    size={13}
                    color={lead.assignedTo ? colors.primaryPressed : colors.primaryForeground}
                  />
                  <Text
                    variant="caption"
                    color={lead.assignedTo ? colors.primaryPressed : colors.primaryForeground}
                    style={{ fontFamily: font.semibold }}
                  >
                    {lead.assignedTo ? 'Reassign' : 'Assign'}
                  </Text>
                </PressableScale>
              ) : null}
            </View>
          </View>
          {lead.notes ? (
            <View style={[styles.notesRow, styles.rowDivider]}>
              <Text variant="caption" color={colors.inkMuted}>
                Notes
              </Text>
              <Text color={colors.inkDeep}>{lead.notes}</Text>
            </View>
          ) : null}
          {canWork ? (
            <View style={[styles.inlineActions, styles.rowDivider]}>
              <PressableScale
                onPress={() => setEditOpen(true)}
                accessibilityRole="button"
                style={styles.inlineActionBtn}
              >
                <Feather name="edit-2" size={14} color={colors.inkMuted} />
                <Text variant="caption" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
                  Edit details
                </Text>
              </PressableScale>
            </View>
          ) : null}
        </View>

        {canWork ? (
          <>
            <ProposalsSection leadId={id} canCreate />
            <CallsSection
              leadId={id}
              onLog={callLogger.logging === 'off' ? undefined : callLogger.logManually}
              comingSoon={callLogger.logging === 'coming_soon'}
            />
          </>
        ) : null}

        <Button
          title="Documents"
          variant="outline"
          onPress={() => router.push({ pathname: '/leads/documents/[id]', params: { id } })}
          fullWidth
        />

        {lead.coordinates && <LeadLocation lead={lead} editable={false} />}
        <TeamSection lead={lead} />

        <VisitLog leadId={id} canAdd={canLogVisit} />

        <WorkSection leadId={id} locked={locked} ownerId={lead.assignedTo?.id} />

        <TimelineSection leadId={id} showBrochures={canWork} />

        <BottomSheet
          visible={stagePickerOpen}
          onClose={() => setStagePickerOpen(false)}
          title="Change status"
        >
          <View style={{ gap: 2 }}>
            {STATUS_ORDER.filter(
              (s) => !allowedStatuses || s === lead.status || allowedStatuses.includes(s),
            ).map((s) => (
              <SheetRow
                key={s}
                icon={s === 'WON' ? 'check-circle' : s === 'LOST' ? 'x-circle' : 'circle'}
                label={STATUS_LABEL[s]}
                caption={
                  s !== lead.status
                    ? undefined
                    : repeatable(s)
                      ? dateKind(s)
                        ? 'Current · pick to reschedule'
                        : 'Current · pick to add an update'
                      : 'Current status'
                }
                selected={s === lead.status}
                onPress={() => {
                  setStagePickerOpen(false);
                  if (s !== lead.status || repeatable(s)) {
                    softTick();
                    setStatusTarget(s);
                  }
                }}
              />
            ))}
          </View>
        </BottomSheet>

        <EditLeadSheet lead={lead} visible={editOpen} onClose={() => setEditOpen(false)} />
        {canAssign ? <AssignSheet lead={lead} visible={assignOpen} onClose={() => setAssignOpen(false)} /> : null}
        <PrioritySheet
          lead={priorityOpen ? lead : null}
          onClose={() => setPriorityOpen(false)}
        />
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, title: '', headerShadowVisible: false, headerTintColor: colors.primary }}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.card }}
        contentContainerStyle={{
          padding: space[4],
          paddingTop: space[1],
          paddingBottom: insets.bottom + space[8],
          gap: space[4],
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
      >
        <QueryRefreshNotice query={q} />

        {content}
      </ScrollView>

      {canWork ? callLogger.sheet : null}
      {!limited && fullLead && <StatusSheet leadId={id} lead={fullLead} target={statusTarget} onClose={() => setStatusTarget(null)} />}
    </>
  );
}

function LeadLocation({ lead, editable }: { lead: Pick<LeadDto, 'id' | 'coordinates'>; editable: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const point = lead.coordinates;
  async function capture() {
    setBusy(true);
    setNotice('');
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) {
        setNotice('Allow location access to update the site coordinates.');
        return;
      }
      const { coords: { latitude, longitude } } = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      await request('PATCH', `/leads/${encodeURIComponent(lead.id)}/coordinates`, { latitude, longitude });
      await qc.invalidateQueries({ queryKey: ['leads', 'detail', lead.id] });
      setNotice('Lead location updated.');
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : 'Check GPS and your connection, then try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: space[1] }}>
      {point && (
        <Text color={colors.primary} accessibilityRole="link" onPress={() =>
          void Linking.openURL(`https://www.google.com/maps?q=${point.latitude},${point.longitude}`)
            .catch(() => setNotice('Could not open Maps.'))}>
          {point.latitude.toFixed(6)}, {point.longitude.toFixed(6)}
        </Text>
      )}
      {editable && <Button title={busy ? 'Updating location…' : 'Use current location'}
        variant="outline" disabled={busy} onPress={() => void capture()} />}
      {!!notice && <Text variant="caption" accessibilityLiveRegion="polite">{notice}</Text>}
    </View>
  );
}

function SalesMeasurement({ lead }: { lead: LeadDto }) {
  const timeline = useLeadTimeline(lead.id);
  const progress = timeline.data && measurementProgress(lead, timeline.data);
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="label">Measurement · {progress?.label ?? (timeline.isError ? 'Unavailable' : 'Loading…')}</Text>
      {progress?.at ? <Text>{formatDate(progress.at)}, {formatTime(progress.at)}</Text> : null}
      {progress?.by ? <Text muted>Recorded by {progress.by}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  priorityRow: {
    minHeight: hit,
    alignItems: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space[2],
  },
  stuckPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: tone.danger.bg,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  stuckDot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
    backgroundColor: tone.danger.fg,
  },
  quickRow: {
    flexDirection: 'row',
    gap: space[2],
  },
  quickPrimary: {
    flex: 1,
    minHeight: hit,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
  },
  quickSecondary: {
    flex: 1,
    minHeight: hit,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
  },
  stageControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: hit,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
  },
  stageAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  estimateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    backgroundColor: tone.violet.bg,
    borderRadius: radius.lg,
  },
  proposalReadyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    backgroundColor: tone.success.bg,
    borderRadius: radius.lg,
  },
  group: {
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingHorizontal: space[3],
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    minHeight: 42,
    paddingVertical: space[2],
  },
  metaValue: {
    flex: 1,
    textAlign: 'right',
  },
  assignedWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space[2],
    flexWrap: 'wrap',
  },
  assignBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.card,
  },
  assignBtnPrimary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  notesRow: {
    gap: 4,
    paddingVertical: space[2],
  },
  inlineActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    paddingVertical: space[2],
  },
  inlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
  },
});
