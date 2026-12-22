import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { GATE_PASS_STATUS_LABEL, type GatePassDto, type GatePassStatus } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors, radius, space, type Tone } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { ApiError } from '@/lib/api/client';
import { formatDate } from '@/lib/format';
import { shareApiPdf } from '@/lib/share-pdf';
import { useCancelGatePass, useGoneOut } from './use-gatepass';

const TONE: Record<GatePassStatus, Tone> = { ISSUED: 'warning', GONE_OUT: 'success', CANCELLED: 'neutral' };

const fail = (title: string, e: unknown) =>
  Alert.alert(title, e instanceof ApiError ? e.message : 'Check your connection and try again.');

/** One pass: what is on it, who takes it, and (for those who may) "Gone out" and "Cancel". */
export function GatePassCard({ pass, canEdit }: { pass: GatePassDto; canEdit: boolean }) {
  const goneOut = useGoneOut();
  const cancel = useCancelGatePass();
  const [sharing, setSharing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  const confirmGone = () =>
    Alert.alert(`${pass.number} gone out?`, 'Checked and counted at the gate?', [
      { text: 'Back', style: 'cancel' },
      {
        text: 'Yes, gone out',
        onPress: () => goneOut.mutate(pass.id, { onError: (e) => fail('Could not mark it', e) }),
      },
    ]);

  const shareSlip = async () => {
    setSharing(true);
    try {
      await shareApiPdf(`/gate-passes/${pass.id}/pdf`, `${pass.number}.pdf`);
    } catch (e) {
      fail('Could not share the slip', e);
    } finally {
      setSharing(false);
    }
  };

  const doCancel = () =>
    cancel.mutate(
      { id: pass.id, body: { reason: reason.trim() } },
      {
        onSuccess: () => {
          setCancelling(false);
          setReason('');
        },
        onError: (e) => fail('Could not cancel it', e),
      },
    );

  return (
    <View style={styles.card} accessibilityLabel={pass.number}>
      <View style={styles.top}>
        <Text color={colors.inkDeep} style={{ flex: 1 }}>
          {pass.number}
        </Text>
        <Badge label={GATE_PASS_STATUS_LABEL[pass.status]} t={TONE[pass.status]} />
      </View>
      <Text variant="caption" color={colors.inkMuted}>
        {pass.projectName}
        {pass.siteAddress ? ` · ${pass.siteAddress}` : ''} · {formatDate(pass.issuedAt)}
      </Text>
      <View style={styles.items}>
        {pass.items.map((i, n) => (
          <View key={n} style={styles.item}>
            <Text numberOfLines={1} style={{ flex: 1 }} color={colors.inkDeep}>
              {i.label}
            </Text>
            <Text color={colors.inkDeep}>
              {formatQty(i.quantity)} {i.unit ?? ''}
            </Text>
          </View>
        ))}
      </View>
      <Text variant="caption" color={colors.inkMuted}>
        Taken by {pass.carrierName}
        {pass.carrierPhone ? `, ${pass.carrierPhone}` : ''}
        {pass.vehicleNo ? ` · ${pass.vehicleNo}` : ''} · made by {pass.issuedBy.name}
        {pass.goneOut ? ` · gone out ${formatDate(pass.goneOut.at)} (${pass.goneOut.by.name})` : ''}
      </Text>
      {pass.note ? <Text variant="caption">{pass.note}</Text> : null}
      {pass.cancelled ? (
        <Text variant="caption" color={colors.inkMuted}>
          Cancelled: {pass.cancelled.reason}
        </Text>
      ) : null}

      {pass.status !== 'CANCELLED' ? (
        <Button title="Share slip (PDF)" variant="outline" loading={sharing} onPress={() => void shareSlip()} fullWidth />
      ) : null}

      {canEdit && pass.status === 'ISSUED' ? (
        <View style={styles.actions}>
          <View style={{ flex: 1 }}>
            <Button title="Cancel pass" variant="outline" onPress={() => setCancelling(true)} fullWidth />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Gone out" loading={goneOut.isPending} onPress={confirmGone} fullWidth />
          </View>
        </View>
      ) : null}

      {cancelling ? (
        <BottomSheet
          visible
          onClose={() => !cancel.isPending && setCancelling(false)}
          title={`Cancel ${pass.number}?`}
          subtitle="Say why. It goes in the project chat."
          footer={
            <Button
              title="Cancel the pass"
              variant="destructive"
              disabled={reason.trim().length < 3}
              loading={cancel.isPending}
              onPress={doCancel}
              fullWidth
            />
          }
        >
          <Input label="Reason" value={reason} onChangeText={setReason} maxLength={300} />
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  items: { gap: 2, backgroundColor: colors.pageSoft, borderRadius: radius.md, padding: space[2] },
  item: { flexDirection: 'row', gap: space[2] },
  actions: { flexDirection: 'row', gap: space[2], marginTop: space[1] },
});
