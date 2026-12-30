import { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { ProjectDto, RoleName, StaffRole } from '@vastu/contracts';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { ROLE_LABEL } from '@/constants/roles';
import { colors, font, hit, radius, space, tone } from '@/constants/theme';
import { softTick } from '@/lib/haptics';
import { useTeamCandidates } from './use-projects';

/** Departments in the order a kitchen job goes through them (same as the web's team dialog). */
export const TEAM_ORDER: readonly StaffRole[] = [
  'SALES',
  'MEASUREMENT',
  'DESIGNER',
  'TECHNICIAN',
  'ESTIMATION',
  'PRODUCTION',
  'OFFICE',
  'FACTORY',
  'ACCOUNTS',
  'DISPATCH',
  'INSTALLATION',
];

export type TeamViewer = { id: string; role: RoleName; isLead?: boolean } | null;

/** The Admin staffs any department; a team lead staffs their own. The server checks again. */
export const mayEditTeam = (user: TeamViewer, dept: StaffRole, assignedSales = false) =>
  user?.role === 'SALES' ? assignedSales && TEAM_ORDER.includes(dept) : user?.role === 'ADMIN' || (user?.isLead === true && user.role === dept);

/** The project's people, grouped by department, with ★ for each team's lead. */
export function TeamList({
  project,
  user,
  editable,
  onEdit,
}: {
  project: ProjectDto;
  user: TeamViewer;
  /** False on a closed project: nothing to staff. */
  editable: boolean;
  onEdit: (dept: StaffRole) => void;
}) {
  const known = new Set<string>(TEAM_ORDER);
  // Departments not in TEAM_ORDER (should not happen) still show, after the known ones.
  const extra = [...new Set(project.members.map((m) => m.role))].filter(
    (r): r is StaffRole => !known.has(r) && r !== 'CUSTOMER',
  );
  const depts = [...TEAM_ORDER, ...extra].filter(
    (d) => (editable && mayEditTeam(user, d, project.assignedSales)) || project.members.some((m) => m.role === d),
  );

  if (depts.length === 0) {
    return (
      <Text variant="caption" muted>
        No team members assigned
      </Text>
    );
  }

  return (
    <View style={{ gap: space[2] }}>
      {depts.map((dept) => {
        const people = project.members
          .filter((m) => m.role === dept)
          .sort((a, b) => Number(b.teamLead) - Number(a.teamLead));
        return (
          <View key={dept} style={styles.group}>
            <View style={styles.deptHeader}>
              <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.semibold }}>
                {ROLE_LABEL[dept]}
              </Text>
              {editable && mayEditTeam(user, dept, project.assignedSales) ? (
                <PressableScale
                  onPress={() => onEdit(dept)}
                  style={styles.editLink}
                  accessibilityRole="button"
                  accessibilityLabel={`Change ${ROLE_LABEL[dept]} team`}
                >
                  <Feather name="edit-2" size={13} color={colors.tealStrong} />
                  <Text variant="caption" color={colors.tealStrong} style={{ fontFamily: font.semibold }}>
                    {people.length > 0 ? 'Change' : 'Add'}
                  </Text>
                </PressableScale>
              ) : null}
            </View>
            {people.length === 0 ? (
              <Text variant="caption" muted style={{ paddingBottom: space[2] }}>
                Nobody yet
              </Text>
            ) : (
              people.map((m) => (
                <View key={m.id} style={[styles.member, styles.rowDivider]}>
                  <Avatar name={m.name} size={32} accent={m.id === user?.id} />
                  <View style={{ flex: 1 }}>
                    <Text variant="label" color={colors.inkDeep} numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text variant="caption" color={colors.inkMuted} numberOfLines={1}>
                      {ROLE_LABEL[m.role]}
                    </Text>
                  </View>
                  {m.waiting ? <Badge label="Joins after payment" t="warning" /> : null}
                  {m.teamLead ? <Badge label="★ Team lead" t="accent" /> : null}
                </View>
              ))
            )}
          </View>
        );
      })}
    </View>
  );
}

/** One department's picker: active staff of that role, a search box, and who leads them. */
export function TeamEditor({
  project,
  dept,
  user,
  ids,
  lead,
  onChange,
}: {
  project: ProjectDto;
  dept: StaffRole;
  user: TeamViewer;
  ids: string[];
  lead: string | null;
  onChange: (next: { ids: string[]; lead: string | null }) => void;
}) {
  const q = useTeamCandidates(project.id, dept);
  const [search, setSearch] = useState('');
  const effectiveLead = lead && ids.includes(lead) ? lead : (ids[0] ?? null);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = q.data ?? [];
    if (!term) return list;
    return list.filter(
      (u) =>
        u.name.toLowerCase().includes(term),
    );
  }, [q.data, search]);

  const toggle = (id: string) => {
    softTick();
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    onChange({ ids: next, lead });
  };

  return (
    <View style={{ gap: space[3] }}>
      <Text variant="caption" muted>
        Everyone here can open the project, chat and work their team’s to-dos. The team lead gets
        the alerts.
        {dept === 'DISPATCH' || dept === 'INSTALLATION'
          ? ' They join the project once payment is cleared.'
          : ''}
      </Text>

      <View style={styles.search}>
        <Feather name="search" size={17} color={colors.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={`Search ${ROLE_LABEL[dept]} staff`}
          placeholderTextColor={colors.placeholder}
          returnKeyType="search"
          accessibilityLabel="Search people"
          style={styles.searchInput}
        />
        {search ? (
          <PressableScale onPress={() => setSearch('')} accessibilityLabel="Clear search" hitSlop={8}>
            <Feather name="x" size={16} color={colors.mutedForeground} />
          </PressableScale>
        ) : null}
      </View>

      {q.isPending ? (
        <View style={{ gap: space[2] }}>
          <Skeleton height={48} />
          <Skeleton height={48} />
          <Skeleton height={48} />
        </View>
      ) : q.isError ? (
        <Text variant="caption" color={tone.danger.fg}>
          Couldn’t load the people of this team.
        </Text>
      ) : (q.data ?? []).length === 0 ? (
        <Text variant="caption" muted>
          No active {ROLE_LABEL[dept]} staff yet. Add them under Team.
        </Text>
      ) : shown.length === 0 ? (
        <Text variant="caption" muted>
          Nobody matches “{search.trim()}”.
        </Text>
      ) : (
        <View style={styles.group}>
          {shown.map((u, i) => {
            const on = ids.includes(u.id);
            const isLead = effectiveLead === u.id;
            return (
              <View key={u.id} style={[styles.pickRow, i > 0 && styles.rowDivider]}>
                <PressableScale
                  onPress={() => toggle(u.id)}
                  style={styles.pickMain}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={u.name}
                >
                  <View style={[styles.checkbox, on && styles.checkboxChecked]}>
                    {on ? <Feather name="check" size={13} color={colors.primaryForeground} /> : null}
                  </View>
                  <Avatar name={u.name} size={32} accent={u.id === user?.id} />
                  <View style={{ flex: 1 }}>
                    <Text variant="label" color={colors.inkDeep} numberOfLines={1}>
                      {u.name}
                    </Text>
                    <Text variant="caption" color={colors.inkMuted} numberOfLines={1}>
                      {ROLE_LABEL[dept]}
                    </Text>
                  </View>
                </PressableScale>
                {on ? (
                  <PressableScale
                    onPress={() => {
                      softTick();
                      onChange({ ids, lead: u.id });
                    }}
                    style={[styles.leadPill, isLead && styles.leadPillActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isLead }}
                    accessibilityLabel={isLead ? `${u.name} is team lead` : `Make ${u.name} team lead`}
                  >
                    <Text
                      variant="caption"
                      color={isLead ? colors.primaryForeground : colors.inkMuted}
                      style={{ fontFamily: isLead ? font.semibold : font.medium }}
                    >
                      {isLead ? '★ Team lead' : 'Make lead'}
                    </Text>
                  </PressableScale>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingHorizontal: space[3],
  },
  deptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  editLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    paddingHorizontal: space[2],
  },
  member: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[2],
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 44,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.card,
  },
  searchInput: { flex: 1, fontFamily: font.regular, fontSize: 15, color: colors.foreground },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[2],
  },
  pickMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: hit,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.tealStrong,
    borderColor: colors.tealStrong,
  },
  leadPill: {
    paddingHorizontal: space[2],
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  leadPillActive: {
    backgroundColor: colors.tealStrong,
    borderColor: colors.tealStrong,
  },
});
