/** A project's To-dos tab: the locked production to-dos, ordinary ones and extra requirements. */
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import type { ProjectDto, TodoDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { BottomBar } from '@/features/projects/bottom-bar';
import { SlidingSwitch } from '@/features/projects/sliding-switch';
import {
  useCreateTodo,
  useCreateTodoList,
  useProjectTodoLists,
  useProjectTodos,
} from '@/features/projects/use-projects';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { addDays, businessDate } from '@/lib/format';
import { ExtraSheet } from './extra-sheet';
import { ProjectMoney } from './project-money';
import { groupTodos, productionCount, type TodoFilter } from './todo-helpers';
import { TodoRow } from './todo-row';

function Group({
  title,
  todos,
  closed,
  folded,
  onToggleFold,
}: {
  title: string;
  todos: TodoDto[];
  closed: boolean;
  folded?: boolean;
  onToggleFold?: () => void;
}) {
  if (todos.length === 0) return null;
  const heading = (
    <View style={styles.groupHeader}>
      <Text variant="label" color={colors.inkDeep} style={styles.groupTitle}>
        {title} ({todos.length})
      </Text>
      {onToggleFold ? (
        <Feather name={folded ? 'chevron-down' : 'chevron-up'} size={18} color={colors.inkMuted} />
      ) : null}
    </View>
  );
  return (
    <View style={{ gap: space[2] }}>
      {onToggleFold ? (
        <PressableScale onPress={onToggleFold} accessibilityState={{ expanded: !folded }}>
          {heading}
        </PressableScale>
      ) : (
        heading
      )}
      {folded
        ? null
        : todos.map((t) => (
            <View key={t.id} style={styles.card}>
              <TodoRow todo={t} closed={closed} />
            </View>
          ))}
    </View>
  );
}

export function TodosSegment({ project }: { project: ProjectDto }) {
  const router = useRouter();
  const closed = project.stage === 'CLOSED';
  const [filter, setFilter] = useState<TodoFilter>('all');
  const [mine, setMine] = useState(false);
  const [showDone, setShowDone] = useState(true);
  const [adding, setAdding] = useState<'todo' | 'extra' | null>(null);

  const q = useProjectTodos(project.id, 'all', mine);
  const todos = q.data ?? [];
  const groups = groupTodos(todos, filter);
  const count = productionCount(todos);
  const nothing =
    groups.ready.length + groups.waiting.length + groups.done.length + groups.extras.length === 0;
  const open = (id: string) => router.push({ pathname: '/todos/[id]', params: { id } } as Href);

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <SlidingSwitch
          options={[
            { value: 'all', label: 'All' },
            {
              value: 'production',
              label: count.total > 0 ? `Production ${count.done}/${count.total}` : 'Production',
            },
            { value: 'other', label: 'Other' },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <Chip label="Assigned to me" active={mine} onPress={() => setMine((v) => !v)} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<PullRefresh onRefresh={() => q.refetch()} />}
      >
        <QueryRefreshNotice query={q} />
        {q.isPending ? (
          <QueryLoading query={q}>
            <View style={{ gap: space[2] }}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={72} />
              ))}
            </View>
          </QueryLoading>
        ) : hasReadError(q) ? (
          <View style={styles.error}>
            <Text muted>Could not load this. Check your connection.</Text>
            <Button title="Try again" variant="outline" onPress={() => void q.refetch()} />
          </View>
        ) : (
          <>
            {nothing ? (
              <EmptyState
                icon="check-square"
                message={mine ? 'Nothing assigned to you' : 'No to-dos here yet'}
              />
            ) : null}
            <Group title="Ready" todos={groups.ready} closed={closed} />
            <Group title="Waiting" todos={groups.waiting} closed={closed} />
            <Group title="Extra requirements" todos={groups.extras} closed={closed} />
            <Group
              title="Done"
              todos={groups.done}
              closed={closed}
              folded={!showDone}
              onToggleFold={() => setShowDone((v) => !v)}
            />
            {filter === 'production' ? null : (
              <ProjectMoney projectId={project.id} closed={closed} />
            )}
          </>
        )}
      </ScrollView>

      <BottomBar>
        {closed ? (
          <Text variant="caption" muted style={{ textAlign: 'center', paddingVertical: space[1] }}>
            This project is closed.
          </Text>
        ) : (
          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              <Button title="Extra requirement" variant="outline" onPress={() => setAdding('extra')} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Add to-do" onPress={() => setAdding('todo')} />
            </View>
          </View>
        )}
      </BottomBar>

      {adding === 'extra' ? (
        <ExtraSheet project={project} onClose={() => setAdding(null)} onCreated={open} />
      ) : null}
      {adding === 'todo' ? (
        <NewTodoSheet project={project} onClose={() => setAdding(null)} />
      ) : null}
    </View>
  );
}

function NewTodoSheet({ project, onClose }: { project: ProjectDto; onClose: () => void }) {
  const { user } = useSession();
  const lists = useProjectTodoLists(project.id);
  const createList = useCreateTodoList(project.id);
  const create = useCreateTodo(project.id);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [due, setDue] = useState('');
  const [assignees, setAssignees] = useState<string[]>([]);
  const [notify, setNotify] = useState<string[]>([]);

  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const fail = (e: unknown) =>
    Alert.alert('Could not add to-do', e instanceof ApiError ? e.message : 'Check your connection.');

  const submit = async () => {
    const value = due.trim();
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      Alert.alert('Invalid due date', 'Use YYYY-MM-DD (e.g. 2026-12-05).');
      return;
    }
    try {
      // Ordinary to-dos stay off the master "Project plan" list.
      const listId =
        lists.data?.find((l) => !l.archived && l.name !== 'Project plan')?.id ??
        (await createList.mutateAsync('To-dos')).id;
      await create.mutateAsync({
        listId,
        title: title.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(value ? { dueOn: value } : {}),
        images: [],
        assigneeIds: assignees,
        notifyOnDoneIds: notify,
      });
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  const people = (selected: string[], set: (next: string[]) => void) => (
    <View style={styles.chips}>
      {project.members.map((m) => (
        <Chip
          key={m.id}
          label={m.id === user?.id ? `${m.name} (You)` : m.name}
          active={selected.includes(m.id)}
          onPress={() => set(toggle(selected, m.id))}
        />
      ))}
    </View>
  );

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title="New to-do"
      footer={
        <Button
          title="Add to-do"
          onPress={() => void submit()}
          loading={create.isPending || createList.isPending}
          disabled={!title.trim() || lists.isPending}
          fullWidth
        />
      }
    >
      <Input label="Title" value={title} onChangeText={setTitle} placeholder="What needs to be done?" />
      <Input label="Notes (optional)" value={notes} onChangeText={setNotes} multiline />
      <Input label="Due date (optional)" value={due} onChangeText={setDue} placeholder="YYYY-MM-DD" />
      <View style={styles.chips}>
        {[
          { label: 'Today', days: 0 },
          { label: 'Tomorrow', days: 1 },
          { label: 'In 1 week', days: 7 },
        ].map((d) => {
          const day = addDays(businessDate(), d.days);
          return (
            <Chip key={d.label} label={d.label} active={due === day} onPress={() => setDue(due === day ? '' : day)} />
          );
        })}
      </View>
      {project.members.length > 0 ? (
        <>
          <Text variant="label" color={colors.inkDeep}>
            Assign to
          </Text>
          {people(assignees, setAssignees)}
          <Text variant="label" color={colors.inkDeep}>
            Notify when done
          </Text>
          {people(notify, setNotify)}
        </>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageSoft },
  top: {
    paddingHorizontal: space[4],
    paddingTop: space[3],
    gap: space[1],
    alignItems: 'stretch',
  },
  content: { padding: space[4], gap: space[4], flexGrow: 1 },
  groupHeader: { minHeight: hit / 2, flexDirection: 'row', alignItems: 'center', gap: space[2] },
  groupTitle: { flex: 1, fontFamily: font.semibold },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
  },
  actions: { flexDirection: 'row', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2] },
  error: { alignItems: 'center', gap: space[3], paddingVertical: space[8] },
});
