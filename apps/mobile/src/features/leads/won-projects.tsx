import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  DEFAULT_PROJECT_TYPE_ID,
  suggestProjectTypes,
  wonProjectName,
  type LeadDto,
  type PaginatedDto,
  type ProjectDto,
  type ProjectTypeDto,
} from '@vastu/contracts';
import { bookingFields, type Booking } from './booking';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { request } from '@/lib/api/client';

/**
 * Which projects to open when a lead is won, and what to call them. Ticked from the lead's
 * interests; untick everything to add the customer only. When the list cannot be loaded (no
 * connection) nothing is sent, and the server opens one project as it always did.
 */
export function useWonProjects(lead: LeadDto | undefined, asking: boolean) {
  const types = useQuery({
    queryKey: ['project-types'],
    queryFn: ({ signal }) =>
      request<ProjectTypeDto[]>('GET', '/project-types', undefined, { signal }),
    enabled: asking,
  });
  // A returning customer already has projects: their new ones are numbered after them.
  const earlier = useQuery({
    queryKey: ['projects', 'lead', lead?.id],
    queryFn: ({ signal }) =>
      request<PaginatedDto<ProjectDto>>(
        'GET',
        `/projects?leadId=${lead!.id}&pageSize=20`,
        undefined,
        {
          signal,
        },
      ),
    enabled: asking && !!lead?.customerId,
  });
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [names, setNames] = useState<Record<string, string>>({});

  const [bookings, setBookings] = useState<Record<string, Booking>>({});
  const [active, setActive] = useState<string>();
  const current = asking ? lead?.id : undefined;
  if (active !== current) {
    setActive(current);
    setBookings({});
    setNames({});
    setTicked({});
  }
  const initial: Booking = {
    siteAddress: lead?.address ?? '',
    requirements: '',
    commitments: '',
    deliveryDate: '',
  };
  const live = (types.data ?? []).filter((t) => !t.archived);
  const suggested = lead
    ? suggestProjectTypes(lead.productsOfInterest, live).map((s) => s.projectTypeId)
    : [];
  const preset = suggested.length > 0 ? suggested : [DEFAULT_PROJECT_TYPE_ID];
  const before = lead?.customerId ? (earlier.data?.total ?? 0) : null;
  const rows = live.map((t) => ({
    id: t.id,
    label: t.name,
    booking: bookings[t.id] ?? initial,
    checked: ticked[t.id] ?? preset.includes(t.id),
    name:
      names[t.id] ??
      wonProjectName(lead?.name ?? '', t.id === DEFAULT_PROJECT_TYPE_ID ? null : t.name, before),
  }));
  const chosen = rows.filter((r) => r.checked);
  const loaded = types.isSuccess && !(!!lead?.customerId && earlier.isPending);
  const unavailable =
    types.isError ||
    (types.isPending && types.fetchStatus === 'paused') ||
    (earlier.isPending && earlier.fetchStatus === 'paused');

  return {
    asking,
    rows,
    unavailable,
    loading: asking && !loaded && !unavailable,
    none: asking && loaded && chosen.length === 0,
    unnamed: asking && loaded && chosen.some((r) => !r.name.trim()),
    change: (id: string, patch: Partial<Booking>) =>
      setBookings((old) => ({ ...old, [id]: { ...(old[id] ?? initial), ...patch } })),
    toggle: (id: string, checked: boolean) => setTicked((v) => ({ ...v, [id]: checked })),
    rename: (id: string, name: string) => setNames((v) => ({ ...v, [id]: name })),
    skip: () => setTicked(Object.fromEntries(live.map((t) => [t.id, false]))),
    body: () =>
      asking && loaded
        ? {
            projects: chosen.map((r) => ({
              projectTypeId: r.id,
              name: r.name.trim(),
              ...bookingFields(r.booking),
            })),
          }
        : {},
  };
}

export function WonProjects({ won }: { won: ReturnType<typeof useWonProjects> }) {
  if (!won.asking) return null;
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" color={colors.inkDeep}>
        Projects to open
      </Text>
      {won.loading ? (
        <Text variant="caption" muted>
          Loading project types…
        </Text>
      ) : null}
      {won.unavailable ? (
        <Text variant="caption" muted>
          Project types could not be loaded. One project will be opened; you can rename it later.
        </Text>
      ) : null}
      <View style={styles.chips}>
        {won.rows.map((r) => (
          <Chip
            key={r.id}
            label={r.label}
            active={r.checked}
            onPress={() => won.toggle(r.id, !r.checked)}
          />
        ))}
        {won.rows.length > 0 && !won.none ? (
          <Chip label="Skip, add customer only" active={false} onPress={won.skip} />
        ) : null}
      </View>
      {won.rows
        .filter((r) => r.checked)
        .map((r) => (
          <View key={r.id} style={{ gap: space[1] }}>
            <Text variant="caption" muted>
              {r.label} project name
            </Text>
            <TextInput
              value={r.name}
              onChangeText={(v) => won.rename(r.id, v)}
              maxLength={160}
              style={styles.input}
              accessibilityLabel={`${r.label} project name`}
            />
            <Input
              label="Site address"
              value={r.booking.siteAddress}
              maxLength={500}
              onChangeText={(siteAddress) => won.change(r.id, { siteAddress })}
            />
            <DateField
              label="Target delivery"
              value={r.booking.deliveryDate}
              onChange={(deliveryDate) => won.change(r.id, { deliveryDate })}
            />
            <Input
              label="Customer requirements"
              multiline
              maxLength={1500}
              value={r.booking.requirements}
              onChangeText={(requirements) => won.change(r.id, { requirements })}
            />
            <Input
              label="Sales commitments"
              multiline
              maxLength={1000}
              value={r.booking.commitments}
              onChangeText={(commitments) => won.change(r.id, { commitments })}
            />
            <Text variant="caption" muted>
              Optional. The project team can see these notes and the delivery target. Keep payment
              details and prices out of the notes.
            </Text>
          </View>
        ))}
      {won.none ? (
        <Text variant="caption" muted>
          No project now: only the customer is added. You can open one later from this lead.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
  input: {
    minHeight: hit,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
  },
});
