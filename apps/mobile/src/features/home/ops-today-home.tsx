import { ScrollView, StyleSheet, View } from 'react-native';
import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { Feather } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { BlockError } from './block-error';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Reveal } from '@/components/ui/reveal';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { CheckInCard } from '@/features/attendance/check-in-card';
import { STAGE_LABEL, STAGE_TONE } from '@/features/projects/project-meta';
import { CompactTodoRow } from '@/features/todos/todos-screen';
import { useMyTodos } from '@/features/todos/use-todos';
import { listProjects } from '@/lib/api/endpoints/projects';
import { useSession } from '@/lib/auth/session';
import { formatWeekdayDate } from '@/lib/format';

/**
 * Today view for Operations & Estimation roles (`ESTIMATION`, `PRODUCTION`, `FACTORY`, `DISPATCH`,
 * `ACCOUNTS`, `INSTALLATION`): attendance check-in, their active projects, and open to-dos.
 */
export function OpsTodayHome() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useSession();

  const projectsQ = useQuery({
    queryKey: ['projects', 'ops-home', user?.id],
    queryFn: ({ signal }) => listProjects({ page: 1, pageSize: 12 }, signal),
    enabled: !!user?.id,
  });

  const todosQ = useMyTodos('open');

  const todos = todosQ.data ?? [];
  const refreshAll = () => Promise.all([projectsQ.refetch(), todosQ.refetch()]);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{
        paddingTop: insets.top + space[4],
        paddingHorizontal: space[4],
        paddingBottom: insets.bottom + space[8],
        gap: space[5],
      }}
      refreshControl={
        <PullRefresh onRefresh={refreshAll} />
      }
    >
      <View style={styles.header}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title">Today</Text>
          <Text variant="caption" muted>
            {formatWeekdayDate()}
          </Text>
        </View>
        {user ? (
          <Avatar name={user.name} size={36} accent icon onPress={() => router.push('/profile' as Href)} />
        ) : null}
      </View>

      <CheckInCard />

      <Reveal>
        <View style={{ gap: space[2] }}>
          <View style={styles.sectionHeader}>
            <Text variant="caption" muted style={styles.eyebrow}>
              MY PROJECTS ({projectsQ.data?.total ?? 0})
            </Text>
            <PressableScale onPress={() => router.push('/projects' as Href)}>
              <Text variant="caption" color={colors.primary}>
                All projects
              </Text>
            </PressableScale>
          </View>
          {<><QueryRefreshNotice query={projectsQ} />{projectsQ.isPending ? <QueryLoading query={projectsQ}>{(
            <Skeleton height={84} />
          )}</QueryLoading> : hasReadError(projectsQ) && projectsQ.data === undefined ? (
            <BlockError error={projectsQ.error} onRetry={() => void projectsQ.refetch()} />
          ) : (projectsQ.data?.items ?? []).length === 0 ? (
            <Card>
              <Text muted>No projects assigned to you right now.</Text>
            </Card>
          ) : (
            <View style={{ gap: space[2] }}>
              {(projectsQ.data?.items ?? []).slice(0, 6).map((p) => (
                <PressableScale
                  key={p.id}
                  onPress={() =>
                    router.push({ pathname: '/projects/[id]', params: { id: p.id } } as Href)
                  }
                >
                  <Card style={styles.projectRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="label" numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text variant="caption" muted numberOfLines={1}>
                        {p.customer.name}
                      </Text>
                    </View>
                    <Badge label={STAGE_LABEL[p.stage]} t={STAGE_TONE[p.stage]} />
                    <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
                  </Card>
                </PressableScale>
              ))}
            </View>
          )}</>}
        </View>
      </Reveal>

      <Reveal index={1}>
        <View style={{ gap: space[2] }}>
          <View style={styles.sectionHeader}>
            <Text variant="caption" muted style={styles.eyebrow}>
              MY TO-DOS ({todos.length})
            </Text>
            <PressableScale onPress={() => router.push('/todos' as Href)}>
              <Text variant="caption" color={colors.primary}>
                Open all
              </Text>
            </PressableScale>
          </View>
          {<><QueryRefreshNotice query={todosQ} />{todosQ.isPending ? <QueryLoading query={todosQ}>{(
            <Skeleton height={90} />
          )}</QueryLoading> : hasReadError(todosQ) && todosQ.data === undefined ? (
            <BlockError error={todosQ.error} onRetry={() => void todosQ.refetch()} />
          ) : todos.length === 0 ? (
            <Card>
              <Text muted>No open to-dos assigned to you.</Text>
            </Card>
          ) : (
            <View style={{ gap: space[2] }}>
              {todos.slice(0, 6).map((t) => (
                <CompactTodoRow key={t.id} todo={t} />
              ))}
            </View>
          )}</>}
        </View>
      </Reveal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: { letterSpacing: 0.6 },
  projectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
});
