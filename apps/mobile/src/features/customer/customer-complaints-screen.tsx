import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import type React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { ComplaintRow } from '@/features/complaints/complaints-screen';
import { useComplaintsList } from '@/features/complaints/use-complaints';
import { CustomerHeader, useActiveCustomerProject } from './customer-shell-shared';

export function CustomerComplaintsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { query: projectsQuery, projects, project, setProjectId, isPending: projectsPending } = useActiveCustomerProject();

  // Wait for the projects so the list is fetched once, for the chosen project, not first for all.
  const q = useComplaintsList(undefined, project?.id, undefined, !projectsPending);

  let empty: React.ReactElement | undefined;
  if (hasReadError(projectsQuery)) {
    empty = <Button title="Retry loading projects" variant="outline" onPress={() => void projectsQuery.refetch()} />;
  } else if (projectsPending || (project && q.isPending)) {
    empty = (
      <QueryLoading query={projectsPending ? projectsQuery : q}>
      <View style={{ gap: space[3] }}>
        {[0, 1].map((i) => (
          <Card key={i} style={{ gap: space[2] }}>
            <Skeleton height={18} width="55%" />
            <Skeleton width="80%" />
          </Card>
        ))}
      </View>
      </QueryLoading>
    );
  } else if (hasReadError(q)) {
    empty = (
      <View style={{ alignItems: 'center', gap: space[3], paddingVertical: space[8] }}>
        <Text muted style={{ textAlign: 'center' }}>
          {q.error?.message}
        </Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  } else {
    empty = (
      <EmptyState
        icon="shield"
        message="No service complaints raised on this project."
      />
    );
  }

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={{
        paddingTop: insets.top + space[4],
        paddingHorizontal: space[4],
        paddingBottom: space[8],
        gap: space[3],
      }}
      data={project ? (q.data ?? []) : []}
      keyExtractor={(c) => c.id}
      renderItem={({ item }) => <ComplaintRow c={item} />}
      ListHeaderComponent={
        <View style={{ gap: space[4], paddingBottom: space[1] }}>
          <QueryRefreshNotice query={projectsQuery} />
          <CustomerHeader
            project={project}
            projects={projects}
            onSelectProject={setProjectId}
          />
          {project && project.stage !== 'CLOSED' ? (
            <Button
              title="Raise a complaint"
              size="lg"
              onPress={() =>
                router.push({
                  pathname: '/complaints/new',
                  params: { projectId: project.id },
                } as Href)
              }
              fullWidth
            />
          ) : null}
          <Text variant="caption" muted style={{ letterSpacing: 0.6 }}>
            SERVICE TICKETS
          </Text>
        </View>
      }
      ListEmptyComponent={empty}
      ListFooterComponent={<><QueryRefreshNotice query={q} />{q.isFetchingNextPage ? <Skeleton height={80} /> : q.isFetchNextPageError ? <Button title="Retry loading more" variant="outline" onPress={() => void q.fetchNextPage()} /> : null}</>}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && !q.isFetchNextPageError && void q.fetchNextPage()}
      onEndReachedThreshold={0.5}
      refreshControl={
        <PullRefresh onRefresh={() => q.refetch()} />
      }
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
});
