/** On the to-do screen: why it is where it is, its payment, its files and the ways past a lock. */
import { useState } from 'react';
import { Alert, Linking, StyleSheet, Switch, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { TodoDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Chip } from '@/components/ui/chip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space, tone } from '@/constants/theme';
import { SheetRow } from '@/features/projects/sheet-row';
import { useOpsJob } from '@/features/projects/use-projects';
import { ApiError } from '@/lib/api/client';
import { formatDate } from '@/lib/format';
import { PaymentPanel } from './payment-panel';
import { teamLabel, todoFlags } from './todo-row';
import { MAX_TODO_FILES, useMayRecordPayments, useOverrideTodo, useTodoFiles, useSetTodoStatus } from './use-todo-actions';

type Override = 'start' | 'skip' | 'clear';

const OVERRIDE: Record<Override, { title: string; ask: string }> = {
  start: { title: 'Start anyway', ask: 'Why start now?' },
  skip: { title: 'Not needed', ask: 'Why is it not needed?' },
  clear: { title: 'Clear with amount due', ask: 'Why can it go with money due?' },
};

/** A to-do that waits for a file: its buttons live in the bottom bar. */
export const waitsOnFile = (todo: TodoDto): boolean =>
  !!todo.system?.needsFile && !todo.completed && !todo.system.locked;

export function TodoSystemSection({ todo, closed = false }: { todo: TodoDto; closed?: boolean }) {
  const s = todo.system;
  const payment = !!s && s.paymentPercent !== null;
  const mayRecord = useMayRecordPayments();
  const [override, setOverride] = useState<Override | null>(null);
  const flags = todoFlags(todo);
  const setStatus = useSetTodoStatus(todo.id);

  const notes = [
    s?.locked && s.waitingFor.length > 0 ? `Waits for ${s.waitingFor.join(', ')}` : null,
    s?.locked ? `Goes to ${teamLabel(s.team)} when it opens` : null,
    s?.skippedReason ? `Not needed: ${s.skippedReason}` : null,
    s?.overrideReason ? `Started early: ${s.overrideReason}` : null,
    s?.clearedReason ? `Cleared with amount due: ${s.clearedReason}` : null,
    payment && !todo.completed
      ? `Done by itself once ${s?.paymentPercent}% of the order value is received.`
      : null,
    s?.needsFile && !todo.completed && todo.files.length === 0
      ? 'Needs a file before it can be done.'
      : null,
  ].filter((n): n is string => !!n);

  const canClear = !closed && payment && !s?.locked && !todo.completed && mayRecord;
  const canStart = !closed && !!s?.canOverride && s.locked;
  const canSkip = !closed && !!s?.canOverride && !todo.completed;

  return (
    <View style={{ gap: space[3] }}>
      {flags.length > 0 || notes.length > 0 ? (
        <View style={styles.card}>
          {flags.length > 0 ? (
            <View style={styles.wrap}>
              {flags.map((f) => (
                <Badge key={f.label} label={f.label} t={f.tone} />
              ))}
            </View>
          ) : null}
          {notes.map((n) => (
            <Text key={n} color={colors.inkDeep}>
              {n}
            </Text>
          ))}
        </View>
      ) : null}

      {s?.statuses?.length && !s.locked ? (
        <View style={styles.card}>
          <Text variant="label" color={colors.inkDeep}>
            Status
          </Text>
          <View style={styles.wrap}>
            {/* The last step is "done", reached with the Mark done / Approve button. */}
            {s.statuses.map((name, i) => (
              <Chip
                key={name}
                label={name}
                active={s.status === name}
                onPress={() => {
                  if (closed || !s.canChangeStatus || setStatus.isPending) return;
                  if (i === s.statuses!.length - 1 || s.status === name) return;
                  setStatus.mutate(name, {
                    onError: (e) => Alert.alert('Could not change the status', e.message),
                  });
                }}
              />
            ))}
          </View>
        </View>
      ) : null}

      {payment ? <PaymentCard projectId={todo.projectId} /> : null}

      <FilesCard todo={todo} closed={closed} />

      {canStart || canSkip || canClear ? (
        <View style={{ gap: space[2] }}>
          {canClear ? (
            <Button title={OVERRIDE.clear.title} variant="outline" onPress={() => setOverride('clear')} />
          ) : null}
          {canStart ? (
            <Button title={OVERRIDE.start.title} variant="outline" onPress={() => setOverride('start')} />
          ) : null}
          {canSkip ? (
            <Button title={OVERRIDE.skip.title} variant="outline" onPress={() => setOverride('skip')} />
          ) : null}
        </View>
      ) : null}

      {override ? (
        <ReasonSheet todoId={todo.id} action={override} onClose={() => setOverride(null)} />
      ) : null}
    </View>
  );
}

function PaymentCard({ projectId }: { projectId: string }) {
  const q = useOpsJob(projectId);
  const notYet = q.error instanceof ApiError && q.error.status === 404;
  return (
    <View style={styles.card}>
      <Text variant="section" color={colors.inkDeep}>
        Payment
      </Text>
      {q.data?.money ? (
        <PaymentPanel projectId={projectId} money={q.data.money} />
      ) : q.isPending ? (
        <Skeleton height={72} />
      ) : notYet || q.data ? (
        <Text muted>Payments can be recorded once the design is approved.</Text>
      ) : (
        <>
          <Text muted>Could not load the payments.</Text>
          <Button title="Try again" variant="outline" onPress={() => void q.refetch()} />
        </>
      )}
    </View>
  );
}

/** Add files, then "Mark done": the main buttons of a to-do that needs a file. */
export function FileActionBar({
  todo,
  marking,
  onMarkDone,
}: {
  todo: TodoDto;
  marking: boolean;
  onMarkDone: () => void;
}) {
  // Closes by itself after the upload unless switched off, to add several batches.
  const [markDone, setMarkDone] = useState(true);
  const adder = useFileAdder(todo, markDone);
  const has = todo.files.length + todo.images.length > 0;
  return (
    <View style={{ gap: space[2] }}>
      <View style={styles.switchRow}>
        <Text color={colors.inkDeep} style={{ flex: 1 }}>
          Mark done after upload
        </Text>
        <Switch
          value={markDone}
          onValueChange={setMarkDone}
          disabled={adder.busy}
          trackColor={{ true: colors.primary }}
          accessibilityLabel="Mark done after upload"
        />
      </View>
      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          <Button
            title={adder.progress ?? (has ? 'Add more' : 'Add file')}
            variant={has ? 'outline' : 'default'}
            loading={adder.busy}
            disabled={todo.files.length >= MAX_TODO_FILES}
            onPress={adder.choose}
            fullWidth
          />
        </View>
        {has ? (
          <View style={{ flex: 1 }}>
            <Button title="Mark done" variant="success" loading={marking} onPress={onMarkDone} fullWidth />
          </View>
        ) : null}
      </View>
      {adder.sheet}
    </View>
  );
}

const report = (title: string) => (problem: string | null) => {
  if (problem) Alert.alert(title, problem);
};

/** The "where from?" sheet and the upload behind it. */
function useFileAdder(todo: TodoDto, markDone: boolean) {
  const files = useTodoFiles(todo, markDone);
  const [choosing, setChoosing] = useState(false);

  const add = (source: 'documents' | 'camera' | 'gallery') => {
    setChoosing(false);
    // The picker cannot open while the sheet is still closing.
    setTimeout(() => void files.add(source).then(report('Some files were not added')), 350);
  };

  return {
    ...files,
    choose: () => setChoosing(true),
    sheet: (
      <BottomSheet visible={choosing} onClose={() => setChoosing(false)} title="Add files">
        <View>
          <SheetRow icon="file-text" label="Choose documents" onPress={() => add('documents')} />
          <SheetRow icon="camera" label="Take photo" divider onPress={() => add('camera')} />
          <SheetRow icon="image" label="Choose from gallery" divider onPress={() => add('gallery')} />
        </View>
      </BottomSheet>
    ),
  };
}

function FilesCard({ todo, closed }: { todo: TodoDto; closed: boolean }) {
  const files = useFileAdder(todo, false);

  const confirmRemove = (publicId: string, name: string) =>
    Alert.alert('Remove file?', name, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => void files.remove(publicId).then(report('Could not remove the file')),
      },
    ]);

  return (
    <View style={styles.card}>
      <Text variant="section" color={colors.inkDeep}>
        Files
      </Text>
      {todo.files.length === 0 ? <Text muted>No files yet.</Text> : null}
      {todo.files.map((f) => (
        <View key={f.publicId} style={styles.file}>
          <PressableScale
            onPress={() => void Linking.openURL(f.url).catch(() => Alert.alert('Could not open the file'))}
            accessibilityLabel={`Open ${f.fileName}`}
            style={styles.fileMain}
          >
            <Feather
              name={f.resourceType === 'image' ? 'image' : 'file-text'}
              size={18}
              color={tone.accent.fg}
            />
            <View style={{ flex: 1 }}>
              <Text variant="label" color={colors.inkDeep} numberOfLines={1}>
                {f.fileName}
              </Text>
              {f.addedAt ? (
                <Text variant="caption" muted>
                  {[f.addedBy, formatDate(f.addedAt)].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
            </View>
          </PressableScale>
          {closed ? null : (
            <PressableScale
              disabled={files.busy}
              onPress={() => confirmRemove(f.publicId, f.fileName)}
              accessibilityLabel={`Remove ${f.fileName}`}
              style={styles.iconBtn}
            >
              <Feather name="x" size={16} color={colors.inkMuted} />
            </PressableScale>
          )}
        </View>
      ))}
      {closed || waitsOnFile(todo) ? null : (
        <Button
          title={files.progress ?? 'Add files'}
          variant="outline"
          loading={files.busy}
          disabled={todo.files.length >= MAX_TODO_FILES}
          onPress={files.choose}
        />
      )}
      {files.sheet}
    </View>
  );
}

function ReasonSheet({
  todoId,
  action,
  onClose,
}: {
  todoId: string;
  action: Override;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = useOverrideTodo(todoId);
  const ready = reason.trim().length >= 3;

  const submit = () => {
    if (!ready || run.isPending) return;
    setError(null);
    run.mutate(
      { action, reason: reason.trim() },
      {
        onSuccess: onClose,
        onError: (e) =>
          setError(e instanceof ApiError ? e.message : 'Could not reach the server. Try again.'),
      },
    );
  };

  return (
    <BottomSheet
      visible
      onClose={() => !run.isPending && onClose()}
      title={OVERRIDE[action].title}
      footer={
        <Button title="Confirm" onPress={submit} loading={run.isPending} disabled={!ready} fullWidth />
      }
    >
      <Input
        label={OVERRIDE[action].ask}
        value={reason}
        onChangeText={setReason}
        maxLength={500}
        multiline
      />
      {error ? (
        <Text variant="caption" color={colors.destructive} accessibilityRole="alert" style={{ fontFamily: font.medium }}>
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: space[3],
    gap: space[2],
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: hit },
  actions: { flexDirection: 'row', gap: space[2] },
  file: { flexDirection: 'row', alignItems: 'center' },
  fileMain: { flex: 1, minHeight: hit, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  iconBtn: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
});
