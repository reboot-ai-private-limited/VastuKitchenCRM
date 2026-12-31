import { DateField } from '@/components/ui/date-field';
import { PeoplePicker } from './people-picker';
import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { PullRefresh } from '@/components/ui/pull-refresh';
import {
  MAX_IMAGES_PER_COMMENT,
  MAX_TODO_IMAGES,
  type ImageDto,
  type ProjectActivityDto,
} from '@vastu/contracts';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PhotoAttachBar } from '@/components/ui/photo-attach-bar';
import { PhotoGrid } from '@/components/ui/photo-grid';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Reveal } from '@/components/ui/reveal';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space, tone } from '@/constants/theme';
import { BottomBar } from '@/features/projects/bottom-bar';
import { ActivityFiles } from '@/features/projects/activity-files';
import { CommentCard } from '@/features/projects/comment-card';
import { DetailHeader, headerMutedText } from '@/features/projects/detail-header';
import { MessageBar } from '@/features/projects/message-bar';
import { SheetRow } from '@/features/projects/sheet-row';
import {
  DaySeparator,
  TimelineEntryHeader,
  TimelineEntryRow,
  TimelineEventRow,
} from '@/features/projects/timeline-item';
import { usePhotoAttachments } from '@/features/projects/use-photo-attachments';
import { SalesBrief, EarlierWork } from '@/features/projects/sales-brief';
import { useProjectDetail } from '@/features/projects/use-projects';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { businessDate, formatDay, formatTime } from '@/lib/format';
import { ReviewPanel } from './review-panel';
import { BoqPanel } from './boq-panel';
import { MeasurementPanel } from './measurement-panel';
import { OrderStatus } from '@/features/warehouse/order-status';
import { ProjectGatePassCard } from '@/features/gatepass/project-gate-pass-card';
import { describeTodoLine, historyDayLabel, mergeTodoStream } from './todo-history';
import { PendingSyncBadge } from '@/offline';
import { cardAction, needsDueReason, } from './todo-helpers';
import { FileActionBar, TodoSystemSection, waitsOnFile } from './todo-system';
import { useTickTodo } from './use-todo-actions';
import {
  useAddTodoComment,
  useDeleteTodoComment,
  useDeleteTodoDetail,
  usePendingTodoDone,
  useTodoComments,
  useTodoDetail,
  useTodoHistory,
  useUpdateTodoDetail,
} from './use-todos';

/** One grey history line: "Asha changed the due date: 14 Dec → 18 Dec (material late) · 3:40 PM". */
function HistoryLine({ line }: { line: ProjectActivityDto }) {
  const d = describeTodoLine(line);
  const done = line.type === 'TODO_COMPLETED';
  return (
    <View style={styles.historyRow}>
      <View style={[styles.historyDot, done && { backgroundColor: tone.success.fg }]} />
      <View style={{ flex: 1 }}>
        <Text variant="caption" color={colors.inkMuted}>
          <Text variant="caption" color={colors.inkDeep} style={{ fontFamily: font.medium }}>
            {d.who}
          </Text>{' '}
          {d.what} · {formatTime(line.at)}
        </Text>
        {line.files && line.files.length > 0 ? <ActivityFiles files={line.files} /> : null}
      </View>
    </View>
  );
}

/** A titled line of people in the details card. */
function People({ label, people }: { label: string; people: { id: string; name: string }[] }) {
  return (
    <View style={{ gap: space[2], paddingVertical: space[2] }}>
      <Text variant="caption" color={colors.inkMuted} style={{ fontFamily: font.semibold }}>
        {label}
      </Text>
      {people.length === 0 ? (
        <Text muted>Unassigned</Text>
      ) : (
        people.map((p) => (
          <View key={p.id} style={styles.person}>
            <Avatar name={p.name} size={32} />
            <Text variant="label" color={colors.inkDeep} style={{ flex: 1 }}>
              {p.name}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}

export function TodoDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useSession();
  const q = useTodoDetail(id);
  const todo = q.data;
  const projectQ = useProjectDetail(todo?.projectId ?? '');
  const comments = useTodoComments(id);
  const history = useTodoHistory(id);
  const qc = useQueryClient();
  // Also the order box: a delivery may have been made on another device.
  const refreshAll = () =>
    Promise.all([
      q.refetch(),
      comments.refetch(),
      history.refetch(),
      qc.refetchQueries({ queryKey: ['warehouse', 'order-status'], type: 'active' }),
    ]);
  const toggle = useTickTodo();
  const addComment = useAddTodoComment(id);
  const delComment = useDeleteTodoComment(id);
  const updateMut = useUpdateTodoDetail(id, todo?.projectId);
  const deleteMut = useDeleteTodoDetail(todo?.projectId);

  const [draft, setDraft] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDue, setEditDue] = useState('');
  const [dueReason, setDueReason] = useState('');
  const [editAssignees, setEditAssignees] = useState<string[]>([]);
  const [editNotify, setEditNotify] = useState<string[]>([]);
  const [keptImages, setKeptImages] = useState<ImageDto[]>([]);

  const scrollRef = useRef<ScrollViewInstance>(null);

  const commentPhotos = usePhotoAttachments(todo?.projectId ?? '', MAX_IMAGES_PER_COMMENT);
  const editPhotos = usePhotoAttachments(
    todo?.projectId ?? '',
    Math.max(0, MAX_TODO_IMAGES - keptImages.length),
  );

  const pendingDone = usePendingTodoDone(id);
  const isDone = pendingDone ?? !!todo?.completed;
  const members = projectQ.data?.members ?? [];
  const action = todo ? cardAction(todo, isDone) : null;
  const closed = projectQ.data?.stage === 'CLOSED';
  const askDueReason = !!todo && needsDueReason(todo, editDue.trim());

  const canSendComment =
    !commentPhotos.busy &&
    commentPhotos.uploadsDone &&
    (draft.trim().length > 0 || commentPhotos.images.length > 0);

  const submitComment = () => {
    if (!canSendComment || addComment.isPending) return;
    const trimmed = draft.trim();
    addComment.mutate(
      {
        ...(trimmed ? { text: trimmed } : {}),
        ...(commentPhotos.images.length > 0 ? { images: commentPhotos.images } : {}),
      },
      {
        onSuccess: () => {
          setDraft('');
          commentPhotos.clear();
          setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250);
        },
      },
    );
  };

  const openEdit = () => {
    if (!todo) return;
    setEditTitle(todo.title);
    setEditNotes(todo.notes ?? '');
    setEditDue(todo.dueOn ?? '');
    setDueReason('');
    setEditAssignees(todo.assignees.map((a) => a.id));
    setEditNotify(todo.notifyOnDone.map((a) => a.id));
    setKeptImages(todo.images);
    editPhotos.clear();
    setEditOpen(true);
  };

  const saveEdit = () => {
    if (!todo) return;
    const title = editTitle.trim();
    if (!title) {
      Alert.alert('Title required', 'Enter a title for this to-do.');
      return;
    }
    const due = editDue.trim();
    if (editPhotos.busy || !editPhotos.uploadsDone) {
      Alert.alert('Photos still uploading', 'Wait for uploads to finish before saving.');
      return;
    }
    const images = [
      ...keptImages.map((img) => ({ publicId: img.publicId })),
      ...editPhotos.images,
    ];
    if (askDueReason && dueReason.trim().length < 3) {
      Alert.alert('Reason needed', 'Say why the due date is changing.');
      return;
    }
    updateMut.mutate(
      {
        // A to-do from the master list cannot be renamed.
        ...(todo.system ? {} : { title }),
        notes: editNotes.trim() || null,
        dueOn: due || null,
        ...(askDueReason ? { dueReason: dueReason.trim() } : {}),
        assigneeIds: editAssignees,
        notifyOnDoneIds: editNotify,
        images,
      },
      {
        onSuccess: () => {
          editPhotos.clear();
          setEditOpen(false);
        },
        onError: (err) =>
          Alert.alert('Could not update to-do', err instanceof ApiError ? err.message : 'Try again.'),
      },
    );
  };

  const confirmDelete = () => {
    if (!todo) return;
    Alert.alert('Delete to-do?', `"${todo.title}" will be permanently removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deleteMut.mutate(todo.id, {
            onSuccess: () => (router.canGoBack() ? router.back() : router.replace('/')),
            onError: (err) =>
              Alert.alert('Could not delete to-do', err instanceof ApiError ? err.message : 'Try again.'),
          }),
      },
    ]);
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  let body;
  if (q.isPending) {
    body = (
      <QueryLoading query={q}><View style={{ gap: space[3] }}>
        <Skeleton height={70} width="85%" />
        <Skeleton height={140} />
      </View></QueryLoading>
    );
  } else if (hasReadError(q) || !todo) {
    const notFound = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403);
    body = (
      <View style={{ gap: space[3], alignItems: 'center', paddingVertical: space[8] }}>
        <Text muted>{notFound ? 'This to-do could not be found.' : 'Could not load this to-do.'}</Text>
        {!notFound ? <Button title="Try again" variant="outline" onPress={() => void q.refetch()} /> : null}
      </View>
    );
  } else {
    const author = todo.createdBy?.name ?? 'Someone';
    // "Added this to-do" is the card at the top; the stream holds what happened after.
    const lines = (history.data ?? []).filter((l) => l.type !== 'TODO_CREATED');
    const items = mergeTodoStream(comments.data ?? [], lines);
    // A tick still waiting to sync has no history line yet.
    const unsyncedTick = pendingDone !== null;

    body = (
      <>
        <Reveal>
          <View style={styles.details}>
            <People label="ASSIGNED TO" people={todo.assignees} />
            {todo.notifyOnDone.length > 0 ? (
              <People label="NOTIFY WHEN DONE" people={todo.notifyOnDone} />
            ) : null}
          </View>
        </Reveal>

        {todo.system && projectQ.data ? <SalesBrief project={projectQ.data} task /> : null}
        {todo.system?.prerequisiteIds?.length ? (
          <EarlierWork projectId={todo.projectId} ids={todo.system.prerequisiteIds} />
        ) : null}
        <TodoSystemSection todo={todo} closed={closed} />
        {todo.system?.measurement ? <MeasurementPanel todo={todo} /> : null}
        {todo.system?.boq ? <BoqPanel projectId={todo.projectId} projectName={projectQ.data?.name ?? 'Project'} /> : null}
        {todo.system?.orderStatus ? <OrderStatus projectId={todo.projectId} /> : null}
        {todo.system?.gatePass ? <ProjectGatePassCard projectId={todo.projectId} /> : null}
        {todo.system?.handover ? <ReviewPanel projectId={todo.projectId} /> : null}

        <SheetRow
          icon="layers"
          label="Open project"
          surface
          showChevron
          onPress={() =>
            router.push({ pathname: '/projects/[id]', params: { id: todo.projectId } } as Href)
          }
        />

        <Reveal index={1}>
          <DaySeparator label={historyDayLabel(todo.createdAt)} />
          <View style={styles.item}>
            <TimelineEntryRow authorName={author} accentAvatar={todo.createdBy?.id === user?.id}>
              <TimelineEntryHeader text={`${author} added a to-do`} meta={formatTime(todo.createdAt)} />
              <View style={styles.todoCard}>
                <Text variant="caption" color={tone.violet.fg} style={{ fontFamily: font.semibold }}>
                  TO-DO
                </Text>
                <Text variant="section" color={colors.inkDeep}>
                  {todo.title}
                </Text>
                {todo.notes ? <Text color={colors.inkDeep}>{todo.notes}</Text> : null}
                <PhotoGrid images={todo.images} label="To-do photo" />
              </View>
            </TimelineEntryRow>
          </View>

          {items.map((item, i) => {
            if (item.kind === 'day') {
              // The creation card already opened this day.
              const sameAsCreated = i === 0 && businessDate(item.at) === businessDate(todo.createdAt);
              return sameAsCreated ? null : <DaySeparator key={item.key} label={item.label} />;
            }
            if (item.kind === 'line') {
              return (
                <View key={item.key} style={styles.item}>
                  <HistoryLine line={item.line} />
                </View>
              );
            }
            const c = item.comment;
            return (
              <View key={item.key} style={styles.item}>
                <TimelineEntryRow authorName={c.author.name} accentAvatar={c.author.id === user?.id}>
                  <CommentCard
                    author={c.author.name}
                    at={c.createdAt}
                    text={c.text}
                    {...(c.canDelete && !closed ? { onDelete: () => delComment.mutate(c.id) } : {})}
                    deleting={delComment.isPending}
                  >
                    <PhotoGrid images={c.images} label={`Photo from ${c.author.name}`} />
                  </CommentCard>
                </TimelineEntryRow>
              </View>
            );
          })}

          {unsyncedTick ? (
            <View style={styles.item}>
              <TimelineEventRow
                text={isDone ? 'You marked it done · waiting to sync' : 'You reopened it · waiting to sync'}
                highlighted
                highlightTone={isDone ? 'success' : 'accent'}
              />
            </View>
          ) : null}

          {hasReadError(history) ? (
            <Button title="Retry history" variant="outline" size="sm" onPress={() => void history.refetch()} />
          ) : null}

          {<><QueryRefreshNotice query={comments} />{comments.isPending ? <QueryLoading query={comments}>{(
            <Skeleton height={70} width="85%" />
          )}</QueryLoading> : hasReadError(comments) ? (
            <Button title="Retry comments" variant="outline" size="sm" onPress={() => void comments.refetch()} />
          ) : (comments.data ?? []).length === 0 ? (
            <Text variant="caption" muted style={{ textAlign: 'center', paddingVertical: space[3] }}>
              No comments yet.
            </Text>
          ) : null}</>}
        </Reveal>
      </>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <Stack.Screen options={{ headerShown: false }} />
      <DetailHeader
        title="To-do"
        onBack={goBack}
        right={
          todo && !closed ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <PressableScale
                onPress={openEdit}
                accessibilityRole="button"
                accessibilityLabel="Edit to-do"
                style={styles.headerIconBtn}
              >
                <Feather name="edit-2" size={16} color={colors.primaryForeground} />
              </PressableScale>
              {todo.canDelete ? (
                <PressableScale
                  onPress={confirmDelete}
                  accessibilityRole="button"
                  accessibilityLabel="Delete to-do"
                  style={styles.headerIconBtn}
                >
                  <Feather name="trash-2" size={16} color={colors.primaryForeground} />
                </PressableScale>
              ) : null}
            </View>
          ) : undefined
        }
      >
        {todo ? (
          <>
            {isDone ? (
              <Badge label="Done" t="success" />
            ) : action === 'waiting' ? (
              <Badge label="Waiting" t="neutral" />
            ) : todo.isOverdue ? (
              <Badge label="Overdue" t="danger" />
            ) : (
              <Badge label="Open" t="violet" />
            )}
            {todo.dueOn ? (
              <Text variant="caption" color={headerMutedText}>
                Due {formatDay(todo.dueOn)}
              </Text>
            ) : null}
            {pendingDone !== null ? (
              <PendingSyncBadge filter={(i) => i.entityKey === `todo:${id}`} />
            ) : null}
          </>
        ) : null}
      </DetailHeader>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: space[4], paddingBottom: space[6], gap: space[3] }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<PullRefresh onRefresh={refreshAll} />}
      >
        <QueryRefreshNotice query={q} />

        {body}
      </ScrollView>

      {todo && closed ? (
        <BottomBar>
          <Text variant="caption" muted style={{ textAlign: 'center', paddingVertical: space[1] }}>
            This project is closed.
          </Text>
        </BottomBar>
      ) : todo ? (
        <BottomBar>
          {/* Waiting and payment to-dos have no button: the section above says why. */}
          {waitsOnFile(todo) && !isDone ? (
            <FileActionBar todo={todo} marking={toggle.isPending} onMarkDone={() => toggle.tick(todo, false)} />
          ) : action === 'done' || action === 'reopen' ? (
            <Button
              title={isDone ? 'Reopen to-do' : todo.system?.approvesDesign ? 'Approve design' : 'Mark done'}
              variant={isDone ? 'outline' : 'success'}
              loading={toggle.isPending}
              onPress={() => toggle.tick(todo, isDone)}
              fullWidth
            />
          ) : null}
          <PhotoAttachBar
            items={commentPhotos.items}
            problem={commentPhotos.problem}
            onCamera={() => void commentPhotos.takePhoto()}
            onGallery={() => void commentPhotos.pickFromGallery()}
            onRemove={commentPhotos.remove}
            onRetry={commentPhotos.retry}
            hideActions
          />
          <MessageBar
            value={draft}
            onChangeText={setDraft}
            placeholder="Write a comment…"
            onAttach={() => setAttachOpen(true)}
            onSend={submitComment}
            canSend={canSendComment}
            sending={addComment.isPending}
            error={addComment.error?.message ?? null}
          />
        </BottomBar>
      ) : null}

      <BottomSheet visible={attachOpen} onClose={() => setAttachOpen(false)} title="Add photo">
        <View>
          <SheetRow
            icon="camera"
            label="Take photo"
            onPress={() => {
              setAttachOpen(false);
              void commentPhotos.takePhoto();
            }}
          />
          <SheetRow
            icon="image"
            label="Choose from gallery"
            divider
            onPress={() => {
              setAttachOpen(false);
              void commentPhotos.pickFromGallery();
            }}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit to-do"
        footer={
          <Button
            title="Save changes"
            onPress={saveEdit}
            loading={updateMut.isPending}
            disabled={!editTitle.trim() || editPhotos.busy}
            fullWidth
          />
        }
      >
        <View style={{ gap: space[3] }}>
          {todo?.system ? (
            <Text variant="section" color={colors.inkDeep}>
              {todo.title}
            </Text>
          ) : (
            <Input label="Title" value={editTitle} onChangeText={setEditTitle} placeholder="To-do title" />
          )}
          <Input
            label="Notes (optional)"
            value={editNotes}
            onChangeText={setEditNotes}
            placeholder="Extra details"
            multiline
          />
          <View style={{ gap: space[2] }}>
            <DateField label="Due date (optional)" value={editDue} onChange={setEditDue} />
            {askDueReason ? (
              <Input
                label="Why is the date changing?"
                value={dueReason}
                onChangeText={setDueReason}
                maxLength={500}
              />
            ) : null}
          </View>

          {members.length > 0 ? (
            <>
              <PeoplePicker label="Assign to" members={members} selected={editAssignees} onChange={setEditAssignees} meId={user?.id} />
              <PeoplePicker label="Notify when done" members={members} selected={editNotify} onChange={setEditNotify} meId={user?.id} />
            </>
          ) : null}

          <View style={{ gap: space[2] }}>
            <Text variant="label" color={colors.inkDeep}>
              Photos
            </Text>
            {keptImages.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: space[2] }}>
                  {keptImages.map((img) => (
                    <View key={img.publicId} style={styles.keptThumbWrap}>
                      <Image
                        source={{ uri: img.thumbUrl ?? img.url }}
                        style={styles.keptThumb}
                        contentFit="cover"
                      />
                      <PressableScale
                        onPress={() =>
                          setKeptImages((prev) => prev.filter((x) => x.publicId !== img.publicId))
                        }
                        accessibilityLabel="Remove photo"
                        style={styles.removePhotoBtn}
                      >
                        <Feather name="x" size={12} color={colors.primaryForeground} />
                      </PressableScale>
                    </View>
                  ))}
                </View>
              </ScrollView>
            ) : null}
            <PhotoAttachBar
              items={editPhotos.items}
              problem={editPhotos.problem}
              onCamera={() => void editPhotos.takePhoto()}
              onGallery={() => void editPhotos.pickFromGallery()}
              onRemove={editPhotos.remove}
              onRetry={editPhotos.retry}
            />
          </View>
        </View>
      </BottomSheet>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageSoft },
  item: { marginVertical: space[2] },
  historyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingLeft: space[3] },
  historyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 6,
    backgroundColor: colors.mutedForeground,
  },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  details: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
  },
  person: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  todoCard: {
    backgroundColor: tone.violet.bg,
    borderRadius: radius.xl,
    padding: space[3],
    gap: space[2],
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[2],
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.tealStrong,
    borderColor: colors.tealStrong,
  },
  keptThumbWrap: { position: 'relative' },
  keptThumb: { width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.muted },
  removePhotoBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: radius.full,
    backgroundColor: colors.inkDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
