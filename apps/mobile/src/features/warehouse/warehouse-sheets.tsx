import { useState } from 'react';
import { View } from 'react-native';
import type { DeliveryDto, ReceiptDto } from '@vastu/contracts';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { pickNote } from './cut-helpers';
import { EarlyWarning, earlyOk } from './early-delivery';
import { QuantitySheet } from './quantity-sheet';
import { useLocations, useValidateDelivery, useValidateReceipt } from './use-warehouse';

/** Goods arrived: say how much, and where they are put away (or that they go straight to the customer). */
export function ReceiveSheet({ receipt, onClose }: { receipt: ReceiptDto; onClose: () => void }) {
  const locations = useLocations(true);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [direct, setDirect] = useState(false);
  const validate = useValidateReceipt(receipt.id);
  const [reason, setReason] = useState('');
  const early = direct && !!receipt.directTo?.beforeDispatch;

  return (
    <QuantitySheet
      title={receipt.vendorName ?? receipt.purchaseOrderNumber}
      subtitle={`${receipt.number} · ${receipt.purchaseOrderNumber}`}
      confirm="Confirm received"
      lines={receipt.lines.map((l) => ({
        id: l.id,
        label: l.label,
        unit: l.unit,
        max: l.expected,
        note: `Ordered ${formatQty(l.orderedTotal)}${l.receivedSoFar > 0 ? ` · already received ${formatQty(l.receivedSoFar)}` : ''}`,
      }))}
      blocked={early && !earlyOk(reason) ? 'Say why it is going early.' : direct || locationId ? null : 'Pick where it is put away.'}
      extra={
        <View style={{ gap: space[2], marginTop: space[2] }}>
          {receipt.directTo ? (
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Chip label="Put away" active={!direct} onPress={() => setDirect(false)} />
              <Chip label={`Straight to ${receipt.directTo.customerName}`} active={direct} onPress={() => setDirect(true)} />
            </View>
          ) : null}
          {early ? <EarlyWarning reason={reason} onChange={setReason} /> : null}
          {direct ? (
            <Text variant="caption" color={colors.inkMuted}>
              Counted in and straight out for {receipt.directTo?.customerName} ({receipt.directTo?.salesOrderNumber}); nothing stays on the shelf.
            </Text>
          ) : (
            <>
              <Text variant="label" color={colors.inkDeep}>
                Put away in
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {(locations.data ?? []).map((l) => (
                  <Chip
                    key={l.id}
                    label={l.fullName ?? l.name}
                    active={locationId === l.id}
                    onPress={() => setLocationId(l.id)}
                  />
                ))}
              </View>
              {locations.isPending ? (
                <Text variant="caption" color={colors.inkMuted}>
                  Loading locations…
                </Text>
              ) : locations.data?.length === 0 ? (
                <Text variant="caption" color={colors.inkMuted}>
                  No locations yet. Ask your Admin to add them in Masters.
                </Text>
              ) : null}
            </>
          )}
        </View>
      }
      submit={(parsed, requestId) =>
        validate.mutateAsync({
          lines: parsed.lines,
          requestId,
          ...(direct ? { direct: true } : { locationId: locationId! }),
          ...(early ? { earlyReason: reason.trim() } : {}),
        })
      }
      onClose={onClose}
    />
  );
}

/** Goods leave: how much goes out now (never more than is set aside). */
export function DeliverSheet({ delivery, onClose }: { delivery: DeliveryDto; onClose: () => void }) {
  const validate = useValidateDelivery(delivery.id);
  const [reason, setReason] = useState('');
  const early = !!delivery.beforeDispatch;
  return (
    <QuantitySheet
      title={delivery.customerName ?? delivery.salesOrderNumber}
      subtitle={`${delivery.number} · ${delivery.salesOrderNumber}`}
      confirm="Confirm sent"
      lines={delivery.lines
        .filter((l) => l.reserved > 0)
        .map((l) => ({
          id: l.id,
          label: l.label,
          unit: l.unit,
          max: l.reserved,
          whole: !!l.cutLength,
          note:
            (pickNote(l) ? `${pickNote(l)} · ` : '') +
            `Ordered ${formatQty(l.orderedTotal)}${l.deliveredSoFar > 0 ? ` · already sent ${formatQty(l.deliveredSoFar)}` : ''}` +
            (l.from.length ? ` · from ${l.from.map((f) => f.location).join(', ')}` : ''),
        }))}
      extra={early ? <EarlyWarning reason={reason} onChange={setReason} /> : undefined}
      blocked={early && !earlyOk(reason) ? 'Say why it is going early.' : null}
      submit={(parsed, requestId) =>
        validate.mutateAsync({ lines: parsed.lines, requestId, ...(early ? { earlyReason: reason.trim() } : {}) })
      }
      onClose={onClose}
    />
  );
}
