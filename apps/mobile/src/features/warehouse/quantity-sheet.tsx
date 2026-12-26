import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors, control, font, radius, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { softTick } from '@/lib/haptics';
import { newRequestId } from '@/lib/request-id';
import { formatQty } from '@/features/stock/stock-helpers';
import { fullQuantities, parseQuantities, type Parsed } from './warehouse-helpers';

export interface SheetLine {
  id: string;
  label: string;
  unit: string | null;
  /** The most that can be confirmed. */
  max: number;
  /** Small print under the name: the order so far, where it sits. */
  note: string | null;
  /** Only whole numbers. */
  whole?: boolean;
}

/**
 * One line per product with a quantity box, filled in with everything. Used to receive goods and
 * to send them out; `extra` holds what only one of them needs (where to put the goods away).
 */
export function QuantitySheet({
  title,
  subtitle,
  confirm,
  lines,
  extra,
  blocked,
  entry,
  submit,
  onClose,
}: {
  title: string;
  subtitle: string;
  confirm: string;
  lines: SheetLine[];
  /** May depend on what was typed. */
  extra?: ReactNode | ((parsed: Parsed) => ReactNode);
  /** Something else the person must still choose, or null. */
  blocked?: string | null | ((parsed: Parsed) => string | null);
  /** Changes with anything typed in `extra`, so a changed entry is sent as a new one. */
  entry?: string;
  submit: (parsed: Extract<Parsed, { ok: true }>, requestId: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState(() => fullQuantities(lines.map((l) => ({ id: l.id, max: l.max }))));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const offline = useNetInfo().isConnected === false;
  // Same entry, same id: pressing again after a dropped connection counts once.
  const requestId = useRef<string | null>(null);

  const parsed = parseQuantities(
    lines.map((l) => ({ id: l.id, max: l.max, ...(l.whole ? { whole: true } : {}) })),
    typed,
  );
  const stopped = typeof blocked === 'function' ? blocked(parsed) : blocked;
  const ready = parsed.ok && !stopped && !offline;
  const sent = useRef(entry);

  const send = async () => {
    if (!parsed.ok || pending) return;
    if (sent.current !== entry) requestId.current = null;
    sent.current = entry;
    requestId.current ??= newRequestId();
    setPending(true);
    setError(null);
    try {
      await submit(parsed, requestId.current);
      softTick();
      onClose();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : 'Could not reach the server. Press again: it will not be counted twice.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <BottomSheet
      visible
      onClose={() => !pending && onClose()}
      title={title}
      subtitle={subtitle}
      footer={
        <Button
          title={parsed.ok && parsed.short ? `${confirm} (less than expected)` : confirm}
          onPress={() => void send()}
          disabled={!ready}
          loading={pending}
          fullWidth
        />
      }
    >
      {lines.map((l, i) => (
        <View key={l.id} style={[styles.row, i > 0 && styles.divider]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text color={colors.inkDeep} numberOfLines={2} style={styles.name}>
              {l.label}
            </Text>
            {l.note ? (
              <Text variant="caption" color={colors.inkMuted}>
                {l.note}
              </Text>
            ) : null}
          </View>
          <TextInput
            value={typed[l.id] ?? ''}
            onChangeText={(t) => {
              requestId.current = null;
              setError(null);
              setTyped((s) => ({ ...s, [l.id]: t }));
            }}
            editable={!pending}
            keyboardType="decimal-pad"
            maxLength={10}
            selectTextOnFocus
            accessibilityLabel={`${l.label}, up to ${formatQty(l.max)}${l.unit ? ` ${l.unit}` : ''}`}
            style={styles.input}
          />
          <Text variant="caption" color={colors.inkMuted} style={styles.of}>
            / {formatQty(l.max)} {l.unit ?? ''}
          </Text>
        </View>
      ))}

      {typeof extra === 'function' ? extra(parsed) : extra}

      {!parsed.ok && !/^Nothing/.test(parsed.problem) ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {parsed.problem}
        </Text>
      ) : stopped ? (
        <Text variant="caption" color={colors.inkMuted}>
          {stopped}
        </Text>
      ) : null}
      {offline ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          You’re offline. Connect to the internet to confirm.
        </Text>
      ) : error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2] },
  divider: { borderTopWidth: 1, borderTopColor: colors.cardBorder },
  name: { fontFamily: font.semibold, fontSize: 15, lineHeight: 20 },
  input: {
    width: 76,
    height: control.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    textAlign: 'center',
    fontFamily: font.semibold,
    fontSize: 18,
    color: colors.inkDeep,
    paddingVertical: 0,
  },
  of: { width: 64 },
});
