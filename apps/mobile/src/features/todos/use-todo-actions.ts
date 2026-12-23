/** Online-only changes to a to-do: files, the Admin's ways past a lock, and extra requirements. */
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { DOC_EXTENSIONS, type CreateTodoBodyDto, type TodoDto } from '@vastu/contracts';
import { useMyPermissions } from '@/features/hr/use-hr';
import { ApiError } from '@/lib/api/client';
import {
  completeTodo,
  createTodo,
  createTodoList,
  listProjectTodoLists,
  overrideTodo, setTodoStatus,
  signTodoFile,
  updateTodo,
} from '@/lib/api/endpoints/todos';
import { postToTicket, type PickedImage } from '@/lib/api/upload';
import { useSession } from '@/lib/auth/session';
import { mayRecordPayments } from './todo-helpers';
import { getProjectOrderStatus } from '@/lib/api/endpoints/warehouse';
import { useToggleTodo } from './use-todos';

export const MAX_TODO_FILES = 30;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** One change can open, finish or reopen other to-dos, so everything that shows them refreshes. */
export function refreshTodos(qc: QueryClient) {
  for (const key of ['todos', 'projects', 'operations', 'dashboard']) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
}

export function useMayRecordPayments(): boolean {
  const { user } = useSession();
  const perms = useMyPermissions();
  return mayRecordPayments(user?.role, perms.data);
}

export function useSetTodoStatus(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (status: string) => setTodoStatus(todoId, status),
    networkMode: 'always',
    // The design step is the project's too.
    onSettled: () => Promise.all([refreshTodos(qc), qc.invalidateQueries({ queryKey: ['projects'] })]),
  });
}

export function useOverrideTodo(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ action, reason }: { action: 'start' | 'skip' | 'clear'; reason: string }) =>
      overrideTodo(todoId, action, reason),
    networkMode: 'always',
    onSettled: () => refreshTodos(qc),
  });
}

/**
 * Ticking / unticking a to-do. The "Design approved" step approves the project's design, so it is
 * confirmed first and sent online (the server decides who may: Admin, Design lead, a designer on
 * the project); everything else goes through the offline outbox as before.
 */
export function useTickTodo() {
  const qc = useQueryClient();
  const toggle = useToggleTodo();
  const approve = useMutation({
    mutationFn: (todoId: string) => completeTodo(todoId),
    networkMode: 'always',
    onSuccess: () => refreshTodos(qc),
    onError: (e) =>
      Alert.alert(
        'Could not approve the design',
        e instanceof ApiError ? e.message : 'Could not reach the server. Try again.',
      ),
  });
  // Asking the server about the delivery takes a moment: a second tap must not ask twice.
  const busy = useRef(false);
  const [checking, setChecking] = useState(false);
  const tick = (todo: TodoDto, isDone: boolean) => {
    if (busy.current) return;
    if (!isDone && todo.system?.approvesDesign) {
      Alert.alert(
        'Approve the design?',
        'This approves the design and opens production. The next steps become ready for their teams.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Approve design', onPress: () => approve.mutate(todo.id) },
        ],
      );
      return;
    }
    const go = () => toggle.mutate({ id: todo.id, done: !isDone });
    if (isDone || !todo.system?.gatePass) return go();
    // Only a warning: with no answer from the server the tick goes through as usual.
    busy.current = true;
    setChecking(true);
    const settle = () => {
      busy.current = false;
      setChecking(false);
    };
    void getProjectOrderStatus(todo.projectId).then(
      (status) => {
        settle();
        return status.outstanding
          ? Alert.alert('Not fully delivered', 'Some ordered items have not reached the customer yet.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Mark done anyway', onPress: go },
            ])
          : go();
      },
      () => {
        settle();
        go();
      },
    );
  };
  return { tick, isPending: toggle.isPending || approve.isPending || checking };
}

/** An extra requirement goes on an ordinary list, never on the master "Project plan". */
export function useAddExtra(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Partial<CreateTodoBodyDto> & { title: string }) => {
      const lists = await listProjectTodoLists(projectId);
      const list =
        lists.find((l) => !l.archived && l.name !== 'Project plan') ??
        (await createTodoList(projectId, 'To-dos'));
      return createTodo(list.id, body);
    },
    networkMode: 'always',
    onSettled: () => refreshTodos(qc),
  });
}

type Source = 'documents' | 'camera' | 'gallery';

async function pick(source: Source): Promise<PickedImage[] | string> {
  if (source === 'documents') {
    const res = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: '*/*',
    });
    if (res.canceled) return [];
    return res.assets.map((a) => ({
      uri: a.uri,
      name: a.name,
      type: a.mimeType ?? 'application/octet-stream',
      size: a.size,
    }));
  }
  const perm =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return 'Allow camera and photo access in Settings to attach photos.';
  const options = { mediaTypes: ['images' as const], quality: 0.6, exif: false };
  const res =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true });
  if (res.canceled) return [];
  return res.assets.map((a, i) => ({
    uri: a.uri,
    name: a.fileName ?? `photo-${Date.now()}-${i + 1}.jpg`,
    type: a.mimeType ?? 'image/jpeg',
    size: a.fileSize,
  }));
}

const asInput = ({ publicId, fileName, resourceType }: TodoDto['files'][number]) => ({
  publicId,
  fileName,
  resourceType,
});

export function useTodoFiles(todo: TodoDto) {
  const qc = useQueryClient();
  const [progress, setProgress] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const files = todo.files;

  /** Uploads every chosen file, then saves them together; one failure does not lose the rest. */
  const add = useCallback(
    async (source: Source): Promise<string | null> => {
      const chosen = await pick(source);
      if (typeof chosen === 'string') return chosen;
      if (chosen.length === 0) return null;
      const problems: string[] = [];
      const room = Math.max(0, MAX_TODO_FILES - files.length);
      if (chosen.length > room) problems.push(`A to-do holds up to ${MAX_TODO_FILES} files.`);
      const added: ReturnType<typeof asInput>[] = [];
      try {
        for (const [i, file] of chosen.slice(0, room).entries()) {
          setProgress(`Uploading ${i + 1} of ${Math.min(room, chosen.length)}`);
          const ext = (file.name.split('.').pop() ?? '').toLowerCase();
          const image = file.type.startsWith('image/');
          if (!image && !(DOC_EXTENSIONS as readonly string[]).includes(ext)) {
            problems.push(`${file.name}: this file type is not allowed.`);
            continue;
          }
          if (file.size && file.size > MAX_FILE_BYTES) {
            problems.push(`${file.name}: over 25 MB.`);
            continue;
          }
          try {
            const ticket = await signTodoFile(todo.projectId);
            const r = await postToTicket(ticket, file, () => undefined);
            added.push({
              publicId: r.public_id,
              fileName: file.name,
              resourceType: image ? 'image' : 'raw',
            });
          } catch (e) {
            problems.push(`${file.name}: ${e instanceof Error ? e.message : 'upload failed.'}`);
          }
        }
        if (added.length > 0) {
          try {
            await updateTodo(todo.id, {
              files: [...files.map(asInput), ...added],
            });
          } catch (e) {
            problems.push(e instanceof Error ? e.message : 'Could not save the files.');
          }
        }
      } finally {
        setProgress(null);
        refreshTodos(qc);
      }
      return problems.length ? problems.join('\n') : null;
    },
    [files, qc, todo.id, todo.projectId],
  );

  const remove = useCallback(
    async (publicId: string): Promise<string | null> => {
      setRemoving(true);
      try {
        await updateTodo(todo.id, {
          files: files.filter((f) => f.publicId !== publicId).map(asInput),
        });
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : 'Could not remove the file.';
      } finally {
        setRemoving(false);
        refreshTodos(qc);
      }
    },
    [files, qc, todo.id],
  );

  return { add, remove, progress, busy: progress !== null || removing };
}
