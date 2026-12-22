/** The Measurement to-do on the phone: several measurements with many photos; one is Final. */
import { useState } from 'react';
import { Alert, Image, Linking, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MeasurementDto, TodoDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { addMeasurement, removeMeasurement, setMeasurementFinal, signTodoFile } from '@/lib/api/endpoints/todos';
import { postToTicket } from '@/lib/api/upload';
import { formatDate } from '@/lib/format';
import { MAX_MEASUREMENT_FILES, UPLOAD_PARALLEL, measurementAccess, runLimited } from './measurement-helpers';
import { refreshTodos } from './use-todo-actions';

const say = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

type Picked = { uri: string; name: string; type: string; size?: number };

export function MeasurementPanel({ todo }: { todo: TodoDto }) {
  const qc = useQueryClient();
  const list = todo.measurements ?? [];
  const access = measurementAccess(todo);
  const [adding, setAdding] = useState(false);

  const final = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => setMeasurementFinal(todo.id, id, on),
    networkMode: 'always',
    onSettled: () => refreshTodos(qc),
    onError: (e) => Alert.alert('Could not change it', say(e, 'Could not reach the server.')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeMeasurement(todo.id, id),
    networkMode: 'always',
    onSettled: () => refreshTodos(qc),
    onError: (e) => Alert.alert('Could not remove it', say(e, 'Could not reach the server.')),
  });

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text variant="section" color={colors.inkDeep} style={{ flex: 1 }}>
          Measurements
        </Text>
        {access.canAdd ? <Button title="Add" size="sm" variant="outline" onPress={() => setAdding(true)} /> : null}
      </View>
      <Text variant="caption" color={colors.inkMuted}>
        {access.hint}
      </Text>
      {list.length === 0 ? <Text muted>No measurements yet.</Text> : null}
      {list.map((m) => (
        <MeasurementCard
          key={m.id}
          m={m}
          canFinal={access.canFinal}
          canRemove={access.canAdd && !m.final}
          busy={final.isPending || remove.isPending}
          onFinal={(on) => final.mutate({ id: m.id, on })}
          onRemove={() =>
            Alert.alert('Remove measurement?', m.title, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(m.id) },
            ])
          }
        />
      ))}
      {adding ? <AddSheet todo={todo} onClose={() => setAdding(false)} /> : null}
    </View>
  );
}

function MeasurementCard({
  m,
  canFinal,
  canRemove,
  busy,
  onFinal,
  onRemove,
}: {
  m: MeasurementDto;
  canFinal: boolean;
  canRemove: boolean;
  busy: boolean;
  onFinal: (on: boolean) => void;
  onRemove: () => void;
}) {
  const photos = m.files.filter((f) => f.resourceType !== 'raw');
  const docs = m.files.filter((f) => f.resourceType === 'raw');
  return (
    <View style={styles.item}>
      <View style={styles.head}>
        <Text color={colors.inkDeep} style={{ flex: 1, fontFamily: font.medium }}>
          {m.title}
        </Text>
        <Badge label={m.final ? 'Final' : 'Preliminary'} t={m.final ? 'success' : 'neutral'} />
      </View>
      {m.note ? <Text>{m.note}</Text> : null}
      {photos.length > 0 ? (
        <View style={styles.thumbs}>
          {photos.map((f) => (
            <PressableScale key={f.publicId} onPress={() => void Linking.openURL(f.url)} accessibilityLabel={f.fileName}>
              <Image source={{ uri: f.url }} style={styles.thumb} />
            </PressableScale>
          ))}
        </View>
      ) : null}
      {docs.map((f) => (
        <Text key={f.publicId} color={colors.primary} onPress={() => void Linking.openURL(f.url)}>
          {f.fileName}
        </Text>
      ))}
      <Text variant="caption" color={colors.inkMuted}>
        {m.by.name} · {formatDate(m.at)}
        {m.leadEntryId ? ' · from the lead' : ''}
      </Text>
      {canFinal || canRemove ? (
        <View style={styles.head}>
          {canFinal ? (
            <Button
              title={m.final ? 'Not final' : 'Make final'}
              size="sm"
              variant={m.final ? 'outline' : 'default'}
              disabled={busy}
              onPress={() => onFinal(!m.final)}
            />
          ) : null}
          {canRemove ? <Button title="Remove" size="sm" variant="ghost" disabled={busy} onPress={onRemove} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function AddSheet({ todo, onClose }: { todo: TodoDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;

  const choose = async (camera: boolean) => {
    setError(null);
    const perm = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError('Allow camera and photo access in Settings to attach photos.');
    const room = MAX_MEASUREMENT_FILES - photos.length;
    if (room <= 0) return setError(`Up to ${MAX_MEASUREMENT_FILES} photos in one measurement.`);
    const opts = { mediaTypes: ['images' as const], quality: 0.7, exif: false };
    const res = camera
      ? await ImagePicker.launchCameraAsync(opts)
      : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true, selectionLimit: room });
    if (res.canceled) return;
    const got = res.assets.slice(0, room).map((a, i) => ({
      uri: a.uri,
      name: a.fileName ?? `measurement-${Date.now()}-${i + 1}.jpg`,
      type: a.mimeType ?? 'image/jpeg',
      ...(a.fileSize ? { size: a.fileSize } : {}),
    }));
    setPhotos((cur) => [...cur, ...got]);
  };

  const save = async () => {
    setError(null);
    setProgress(photos.length > 0 ? `Uploading 0 of ${photos.length}…` : 'Saving…');
    try {
      const results = await runLimited(
        photos,
        UPLOAD_PARALLEL,
        async (p) => {
          const ticket = await signTodoFile(todo.projectId);
          const r = await postToTicket(ticket, p, () => undefined);
          return { publicId: r.public_id, fileName: p.name, resourceType: 'image' as const };
        },
        (done, total) => setProgress(`Uploading ${done} of ${total}…`),
      );
      const failed = results.filter((r) => !r.ok);
      if (failed.length > 0) {
        // Keep only the ones that did not go, so the person can try them again.
        setPhotos(failed.map((r) => r.item));
        setError(
          `${failed.length} photo${failed.length === 1 ? '' : 's'} did not upload. Nothing was saved: press Save to try again.`,
        );
        return;
      }
      await addMeasurement(todo.id, {
        title: title.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
        files: results.flatMap((r) => (r.ok ? [r.value] : [])),
      });
      refreshTodos(qc);
      onClose();
    } catch (e) {
      setError(say(e, 'Could not save. Check your connection and try again.'));
    } finally {
      setProgress(null);
    }
  };

  const ready = title.trim().length > 0 && (note.trim().length > 0 || photos.length > 0) && !busy;
  return (
    <BottomSheet
      visible
      onClose={() => !busy && onClose()}
      title="Add measurement"
      footer={<Button title={busy ? progress! : 'Save measurement'} onPress={save} loading={busy} disabled={!ready} fullWidth />}
    >
      <Input label="What was measured" value={title} onChangeText={setTitle} maxLength={120} placeholder="e.g. Kitchen wall A" />
      <Input label="Sizes and notes" value={note} onChangeText={setNote} maxLength={2000} multiline />
      <Text variant="label" color={colors.inkDeep}>
        Photos ({photos.length}/{MAX_MEASUREMENT_FILES})
      </Text>
      <View style={styles.thumbs}>
        {photos.map((p) => (
          <PressableScale
            key={p.uri}
            disabled={busy}
            onPress={() => setPhotos((cur) => cur.filter((x) => x.uri !== p.uri))}
            accessibilityLabel={`Remove ${p.name}`}
          >
            <Image source={{ uri: p.uri }} style={styles.thumb} />
          </PressableScale>
        ))}
      </View>
      <View style={styles.head}>
        <Button title="From gallery" size="sm" variant="outline" disabled={busy} onPress={() => void choose(false)} />
        <Button title="Take photo" size="sm" variant="outline" disabled={busy} onPress={() => void choose(true)} />
      </View>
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
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  item: { gap: space[1], padding: space[2], borderRadius: radius.md, borderWidth: 1, borderColor: colors.cardBorder },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  thumb: { width: 64, height: 64, borderRadius: radius.sm, backgroundColor: colors.cardBorder },
});
