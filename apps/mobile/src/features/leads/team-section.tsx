/** Everyone working on the lead besides its owner, and what each of them does. */
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { LeadDto, LeadTeamPart } from '@vastu/contracts';
import { Avatar } from '@/components/ui/avatar';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { ROLE_LABEL } from '@/constants/roles';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { useSession } from '@/lib/auth/session';
import { manageableParts, mayRemoveMember, searchPeople } from './lead-helpers';
import { useTeamCandidates, useTeamChange } from './use-leads';

const PART_LABEL: Record<LeadTeamPart, string> = {
  MEASUREMENT: 'Measurement',
  DESIGN: 'Design',
  ESTIMATE: 'Estimate',
  OTHER: 'Other',
};

const roleLabel = (role: string) => (ROLE_LABEL as Record<string, string>)[role] ?? role;
const message = (e: unknown) => (e instanceof Error ? e.message : 'Check your connection.');

export function TeamSection({ lead }: { lead: LeadDto }) {
  const { user } = useSession();
  const change = useTeamChange(lead.id);
  const [adding, setAdding] = useState(false);
  const locked = lead.status === 'WON';
  const isOwner = !!user && lead.assignedTo?.id === user.id;
  // A Measurement or Estimation team lead the Admin switched off adds nobody.
  const isLead = !!user?.isLead && !lead.teamLeadsCannotAssign?.includes(user.role);
  const parts = locked ? [] : manageableParts(user?.role, isLead, isOwner);

  // Estimators are kept in their own list on the server.
  const people = [
    ...lead.team.map((m) => ({ id: m.id, name: m.name, role: m.role, part: m.part, star: false })),
    ...lead.estimators.map((e) => ({
      id: e.id,
      name: e.name,
      role: 'ESTIMATION',
      part: 'ESTIMATE' as const,
      star: e.lead,
    })),
  ];

  const confirmRemove = (id: string, name: string) =>
    Alert.alert('Remove from the team?', `${name} will no longer be on this lead.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          change.mutate(
            { remove: id },
            { onError: (e) => Alert.alert('Could not remove', message(e)) },
          ),
      },
    ]);

  return (
    <View style={{ gap: space[2] }}>
      <View style={styles.head}>
        <Text variant="section" color={colors.inkDeep} style={{ flex: 1 }}>
          Team
        </Text>
        {parts.length > 0 ? (
          <Button title="Add person" size="sm" variant="outline" onPress={() => setAdding(true)} />
        ) : null}
      </View>

      {people.length === 0 ? (
        <Text variant="caption" muted>
          Nobody added yet.
        </Text>
      ) : (
        <View style={styles.group}>
          {people.map((p, i) => (
            <View key={`${p.id}-${p.part}`} style={[styles.row, i > 0 && styles.divider]}>
              <Avatar name={p.name} size={32} />
              <View style={{ flex: 1 }}>
                <Text variant="label" color={colors.inkDeep} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text variant="caption" color={colors.inkMuted}>
                  {PART_LABEL[p.part]}
                  {p.star ? ' · Team lead' : ''}
                </Text>
              </View>
              {!locked && mayRemoveMember(user?.role, isLead, isOwner, p.role) ? (
                <PressableScale
                  disabled={change.isPending}
                  onPress={() => confirmRemove(p.id, p.name)}
                  accessibilityLabel={`Remove ${p.name}`}
                  style={styles.remove}
                >
                  <Feather name="x" size={18} color={colors.inkMuted} />
                </PressableScale>
              ) : null}
            </View>
          ))}
        </View>
      )}

      {adding && parts[0] ? (
        <AddSheet
          lead={lead}
          parts={parts}
          onTeam={people}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </View>
  );
}

function AddSheet({
  lead,
  parts,
  onTeam,
  onClose,
}: {
  lead: LeadDto;
  parts: LeadTeamPart[];
  onTeam: { id: string; part: LeadTeamPart }[];
  onClose: () => void;
}) {
  const [part, setPart] = useState<LeadTeamPart>(parts[0] ?? 'OTHER');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useTeamCandidates(lead.id, part);
  const change = useTeamChange(lead.id);

  const onPart = new Set(onTeam.filter((p) => p.part === part).map((p) => p.id));
  const people = (q.data ?? []).map((p) => ({ ...p, role: roleLabel(p.role) }));
  const shown = searchPeople(people, search, null);

  const add = async () => {
    setError(null);
    setBusy(true);
    try {
      // One at a time: each call rewrites the lead's team.
      for (const userId of selected) await change.mutateAsync({ add: { userId, part } });
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible
      onClose={() => !busy && onClose()}
      title="Add to the team"
      subtitle={`They see ${lead.name} and get its alerts`}
      footer={
        <Button
          title="Add"
          size="lg"
          loading={busy}
          disabled={selected.length === 0}
          onPress={() => void add()}
          fullWidth
        />
      }
    >
      <View style={{ gap: space[3] }}>
        <View style={styles.chips}>
          {parts.map((p) => (
            <Chip
              key={p}
              label={PART_LABEL[p]}
              active={part === p}
              onPress={() => {
                setPart(p);
                setSelected([]);
                setError(null);
              }}
            />
          ))}
        </View>
        <Input
          value={search}
          onChangeText={setSearch}
          placeholder="Search by name or role"
          accessibilityLabel="Search people"
          autoCorrect={false}
        />
        {q.data ? (
          <View style={styles.chips}>
            {shown.map((p) => {
              const added = onPart.has(p.id);
              const label = part === 'OTHER' ? `${p.name} · ${p.role}` : p.name;
              return (
                <Chip
                  key={p.id}
                  label={added ? `✓ ${label} (added)` : label}
                  active={selected.includes(p.id)}
                  onPress={() => {
                    if (added) return;
                    setSelected((cur) =>
                      cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id],
                    );
                  }}
                />
              );
            })}
          </View>
        ) : (
          <Text variant="caption" muted>
            {q.isError ? message(q.error) : 'Loading people...'}
          </Text>
        )}
        {q.data && shown.length === 0 ? (
          <Text variant="caption" muted>
            {search.trim() ? 'No one matches that search.' : 'Nobody active in that department.'}
          </Text>
        ) : null}
        {error ? (
          <Text
            variant="caption"
            color={colors.destructive}
            accessibilityRole="alert"
            style={{ fontFamily: font.medium }}
          >
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  group: {
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingHorizontal: space[3],
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[2] },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  remove: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
});
