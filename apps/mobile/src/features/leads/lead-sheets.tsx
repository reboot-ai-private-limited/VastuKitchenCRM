import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import {
  LEAD_PRODUCTS_OF_INTEREST,
  updateLeadBodySchema,
  type LeadDto,
  type LeadProductOfInterest,
  type UpdateLeadBodyDto,
} from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { PhoneField } from '@/components/ui/phone-field';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { addDays, businessDate, formatDay } from '@/lib/format';
import { LeadExtraFields, type LeadExtra } from './lead-fields';
import { productLabel } from './lead-meta';
import { useAssignLead, useAssignOptions, useUpdateLead } from './use-leads';

const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Admin and Sales leader: pick who owns the lead (or unassign). Online only: the server decides who is eligible. */
export function AssignSheet({ lead, visible, onClose }: { lead: LeadDto; visible: boolean; onClose: () => void }) {
  const users = useAssignOptions(visible);
  const assign = useAssignLead(lead.id);
  const [error, setError] = useState<string | null>(null);
  const [prevVisible, setPrevVisible] = useState(visible);
  if (prevVisible !== visible) {
    setPrevVisible(visible);
    setError(null);
  }
  const pick = (userId: string | null) =>
    assign.mutate(userId, { onSuccess: onClose, onError: (e) => setError(errMsg(e, 'Could not assign')) });

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Assign lead" subtitle="Choose who owns it">
      <View style={{ gap: space[2] }}>
        {<><QueryRefreshNotice query={users} />{users.isPending ? <QueryLoading query={users}>{<Text muted>Loading...</Text>}</QueryLoading> : null}</>}
        {hasReadError(users) ? (
          <Button title="Could not load staff. Retry" variant="outline" onPress={() => void users.refetch()} />
        ) : null}
        {users.data?.salespeople.map((u) => {
          const active = lead.assignedTo?.id === u.id;
          return (
            <PressableScale
              key={u.id}
              disabled={assign.isPending}
              onPress={() => pick(u.id)}
              style={[styles.opt, active && { backgroundColor: colors.primary }]}
            >
              <Text color={active ? colors.primaryForeground : colors.foreground}>{u.name}</Text>
            </PressableScale>
          );
        })}
        {lead.assignedTo ? (
          <Button title="Unassign" variant="outline" loading={assign.isPending} onPress={() => pick(null)} />
        ) : null}
        {error ? (
          <Text variant="caption" color={colors.destructive}>
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const FOLLOW_UP_CHOICES = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In a week', days: 7 },
] as const;

/** 10 am India time on the day `days` from today. */
const followUpAt = (days: number) => new Date(`${addDays(businessDate(), days)}T10:00:00+05:30`).toISOString();

const extraOf = (lead: LeadDto): LeadExtra => ({
  priority: lead.priority,
  country: lead.country,
  address: lead.address ?? '',
  contactName: lead.contactName ?? '',
});

/** Edit contact details. Only changed fields are sent; an emptied optional field is cleared. Online only. */
export function EditLeadSheet({ lead, visible, onClose }: { lead: LeadDto; visible: boolean; onClose: () => void }) {
  const update = useUpdateLead(lead.id);
  const [f, setF] = useState({ name: '', phone: '', altPhone: '', email: '', city: '', notes: '', nextAction: '' });
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [products, setProducts] = useState<LeadProductOfInterest[]>([]);
  const [extra, setExtra] = useState<LeadExtra>(() => extraOf(lead));
  const [error, setError] = useState<string | null>(null);
  const [prevVisible, setPrevVisible] = useState(false);
  if (prevVisible !== visible) {
    setPrevVisible(visible);
    if (visible) {
      setError(null);
      setF({
        name: lead.name,
        phone: lead.phone,
        altPhone: lead.altPhone ?? '',
        email: lead.email ?? '',
        city: lead.city ?? '',
        notes: lead.notes ?? '',
        nextAction: lead.nextAction ?? '',
      });
      setFollowUp(lead.nextFollowUpAt ?? null);
      setProducts(lead.productsOfInterest);
      setExtra(extraOf(lead));
    }
  }

  const submit = () => {
    const body: Record<string, unknown> = {};
    const name = f.name.trim();
    const phone = f.phone.trim();
    if (name !== lead.name) body.name = name;
    if (phone !== lead.phone) body.phone = phone;
    (['altPhone', 'email', 'city', 'notes', 'nextAction'] as const).forEach((k) => {
      const v = f[k].trim() || null;
      if (v !== (lead[k] ?? null)) body[k] = v;
    });
    if (followUp !== (lead.nextFollowUpAt ?? null)) body.nextFollowUpAt = followUp;
    const prevKey = [...lead.productsOfInterest].sort().join(',');
    const nextKey = [...products].sort().join(',');
    if (prevKey !== nextKey) body.productsOfInterest = products;
    if (extra.priority !== lead.priority) body.priority = extra.priority;
    if (extra.country !== lead.country) body.country = extra.country;
    (['address', 'contactName'] as const).forEach((k) => {
      const v = extra[k].trim() || null;
      if (v !== lead[k]) body[k] = v;
    });
    const parsed = updateLeadBodySchema.safeParse(body);
    if (!parsed.success) {
      return setError(parsed.error.issues[0]?.message ?? 'Nothing to update');
    }
    setError(null);
    update.mutate(parsed.data as UpdateLeadBodyDto, {
      onSuccess: onClose,
      onError: (e) => setError(errMsg(e, 'Could not save')),
    });
  };

  const field = (k: keyof typeof f, label: string, multiline = false, extra: object = {}) => (
    <View style={{ gap: 4 }}>
      <Text variant="caption" muted>
        {label}
      </Text>
      <TextInput
        value={f[k]}
        onChangeText={(v) => setF((p) => ({ ...p, [k]: v }))}
        placeholderTextColor={colors.placeholder}
        multiline={multiline}
        style={[styles.input, multiline && { minHeight: 80, textAlignVertical: 'top' }]}
        {...extra}
      />
    </View>
  );

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Edit lead"
      footer={<Button title="Save changes" size="lg" loading={update.isPending} onPress={submit} fullWidth />}
    >
      <View style={{ gap: space[3] }}>
        {field('name', 'Name')}
        <View style={{ gap: 4 }}>
          <Text variant="caption" muted>
            Mobile number
          </Text>
          <PhoneField
            value={f.phone}
            onChangeText={(v) => setF((p) => ({ ...p, phone: v }))}
            accessibilityLabel="Mobile number"
          />
        </View>
        <View style={{ gap: 4 }}>
          <Text variant="caption" muted>
            Alternate number
          </Text>
          <PhoneField
            value={f.altPhone}
            onChangeText={(v) => setF((p) => ({ ...p, altPhone: v }))}
            accessibilityLabel="Alternate number"
          />
        </View>
        {field('email', 'Email', false, { keyboardType: 'email-address', autoCapitalize: 'none' })}
        {field('city', 'City / locality')}
        <LeadExtraFields value={extra} onChange={(patch) => setExtra((x) => ({ ...x, ...patch }))} />
        <View style={{ gap: 6 }}>
          <Text variant="caption" muted>
            Product of interest
          </Text>
          <View style={styles.productWrap}>
            {LEAD_PRODUCTS_OF_INTEREST.map((p) => {
              const active = products.includes(p);
              return (
                <PressableScale
                  key={p}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: active }}
                  onPress={() =>
                    setProducts((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))
                  }
                  style={[styles.productPill, active && styles.productPillActive]}
                >
                  <Text
                    variant="caption"
                    color={active ? colors.primaryPressed : colors.inkMuted}
                    style={active ? { fontFamily: font.semibold } : undefined}
                  >
                    {productLabel(p)}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
        {field('nextAction', 'Next action', false, { placeholder: 'e.g. Call about the quote', maxLength: 200 })}
        <View style={{ gap: 6 }}>
          <Text variant="caption" muted>
            Follow-up date{followUp ? `: ${formatDay(businessDate(followUp))}` : ''}
          </Text>
          <View style={styles.productWrap}>
            {FOLLOW_UP_CHOICES.map((c) => {
              const active = followUp !== null && businessDate(followUp) === addDays(businessDate(), c.days);
              return (
                <PressableScale
                  key={c.days}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => setFollowUp(followUpAt(c.days))}
                  style={[styles.productPill, active && styles.productPillActive]}
                >
                  <Text
                    variant="caption"
                    color={active ? colors.primaryPressed : colors.inkMuted}
                    style={active ? { fontFamily: font.semibold } : undefined}
                  >
                    {c.label}
                  </Text>
                </PressableScale>
              );
            })}
            {followUp ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Remove follow-up date"
                onPress={() => setFollowUp(null)}
                style={styles.productPill}
              >
                <Text variant="caption" color={colors.destructive}>
                  Remove
                </Text>
              </PressableScale>
            ) : null}
          </View>
        </View>
        {field('notes', 'Notes', true)}
        {error ? (
          <Text variant="caption" color={colors.destructive}>
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 44,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.background,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
  },
  opt: {
    minHeight: 44,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    backgroundColor: colors.muted,
    justifyContent: 'center',
  },
  productWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[2],
  },
  productPill: {
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  productPillActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
});
