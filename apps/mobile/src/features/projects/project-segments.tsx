import { folderTree } from './folder-tree';
import { QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import type { DocFileDto, FolderDto, ProjectDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { businessDate, formatBytes, formatDate } from '@/lib/format';
import { softTick } from '@/lib/haptics';
import { BottomBar } from './bottom-bar';
import { dayLabel } from './chat-stream';
import { ComplaintCard } from './complaint-card';
import { AddFromLeadSheet } from './add-from-lead-sheet';
import { DocUploadBar } from './doc-upload-bar';
import { useDocScope } from './docs-scope';
import type { ViewerPhoto } from './photo-viewer';
import { DaySeparator, TimelineEntryRow } from './timeline-item';
import {
  useCreateFolder,
  useDeleteFile,
  useDeleteFolder,
  useLeadFilesForProject,
  useProjectComplaints,
  useProjectFiles,
  useProjectFolders,
  useUpdateFile,
  useUpdateFolder,
} from './use-projects';

const pad = { padding: space[4], flexGrow: 1 } as const;

const fail = (title: string) => (e: unknown) =>
  Alert.alert(title, e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={{ alignItems: 'center', gap: space[3], paddingVertical: space[8] }}>
      <Text muted>Could not load this. Check your connection.</Text>
      <Button title="Try again" variant="outline" onPress={onRetry} />
    </View>
  );
}

function Loading() {
  return (
    <View style={{ gap: space[3] }}>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} height={70} width={i % 2 ? '70%' : '85%'} />
      ))}
    </View>
  );
}

/** Takes the bottom bar's place of an action on a closed project, as the chat does. */
function ClosedNotice({ text }: { text: string }) {
  return (
    <Text variant="caption" muted style={{ textAlign: 'center', paddingVertical: space[1] }}>
      {text}
    </Text>
  );
}

/* ── Complaints ─────────────────────────────────────────────────────────────── */

export function ComplaintsSegment({ project, active }: { project: ProjectDto; active: boolean }) {
  const router = useRouter();
  const { user } = useSession();
  const q = useProjectComplaints(project.id, active);
  const closed = project.stage === 'CLOSED';
  // Newest first, so each day's complaints sit together under one separator.
  const items = useMemo(
    () => [...(q.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [q.data],
  );
  return (
    <View style={styles.root}>
      <FlatList
        data={items}
        keyExtractor={(c) => c.id}
        contentContainerStyle={pad}
        refreshControl={
          <PullRefresh onRefresh={() => q.refetch()} />
        }
        ListEmptyComponent={
          q.isPending ? <QueryLoading query={q}>{(
            <Loading />
          )}</QueryLoading> : hasReadError(q) ? (
            <Failed onRetry={() => void q.refetch()} />
          ) : (
            <EmptyState icon="life-buoy" message="No complaints on this project" />
          )
        }
        renderItem={({ item, index }) => {
          const previous = items[index - 1];
          const newDay =
            !previous || businessDate(previous.createdAt) !== businessDate(item.createdAt);
          const author = item.raisedBy?.name ?? item.customer.name;
          return (
            <View>
              {newDay ? <DaySeparator label={dayLabel(item.createdAt)} /> : null}
              <View style={styles.item}>
                <TimelineEntryRow authorName={author} accentAvatar={item.raisedBy?.id === user?.id}>
                  <ComplaintCard
                    complaint={item}
                    mine={item.raisedBy?.id === user?.id}
                    onPress={() =>
                      router.push({ pathname: '/complaints/[id]', params: { id: item.id } })
                    }
                  />
                </TimelineEntryRow>
              </View>
            </View>
          );
        }}
      />
      <BottomBar>
        {closed ? (
          <ClosedNotice text="This project is closed. It takes no new complaints." />
        ) : (
          <Button
            title="Raise complaint"
            onPress={() =>
              router.push({ pathname: '/complaints/new', params: { projectId: project.id } })
            }
            fullWidth
          />
        )}
      </BottomBar>
    </View>
  );
}

/* ── Docs ───────────────────────────────────────────────────────────────────── */

type DocModalState =
  | { kind: 'new-folder' }
  | { kind: 'folder-actions'; folder: FolderDto }
  | { kind: 'rename-folder'; folder: FolderDto }
  | { kind: 'file-actions'; file: DocFileDto }
  | { kind: 'rename-file'; file: DocFileDto }
  | { kind: 'move-file'; file: DocFileDto }
  | null;

type DocListItem =
  | { type: 'folder'; key: string; folder: FolderDto; depth: number; hasChildren: boolean }
  | { type: 'file'; key: string; file: DocFileDto };

export function DocsSegment({
  project,
  targetFileId,
  onOpenPhotos,
  canEdit = true,
}: {
  project: Pick<ProjectDto, 'id' | 'stage'>;
  /** False for someone who may only read a lead's documents. */
  canEdit?: boolean;
  /** `?file=` deep link: open this file once the list is loaded. */
  targetFileId?: string;
  onOpenPhotos: (photos: ViewerPhoto[], index: number) => void;
}) {
  const { user } = useSession();
  const isStaff = !!user && user.role !== 'CUSTOMER';
  const closed = project.stage === 'CLOSED';
  const ofLead = useDocScope() === 'leads';
  const writable = !closed && canEdit;

  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sharedOnly, setSharedOnly] = useState(false);
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const isSearching = !!debouncedSearch || sharedOnly;

  const foldersQ = useProjectFolders(project.id, isStaff);
  const filesQ = useProjectFiles(project.id, {
    ...(isStaff && !isSearching ? { folderId: activeFolderId ?? 'root' } : {}),
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(sharedOnly ? { shared: true } : {}),
  });

  const createFolderMut = useCreateFolder(project.id);
  const updateFolderMut = useUpdateFolder(project.id);
  const deleteFolderMut = useDeleteFolder(project.id);
  const updateFileMut = useUpdateFile(project.id);
  const deleteFileMut = useDeleteFile(project.id);

  const leadFilesQ = useLeadFilesForProject(project.id, isStaff && !ofLead && !closed);
  const [fromLead, setFromLead] = useState(false);
  const [modal, setModal] = useState<DocModalState>(null);
  const [nameInput, setNameInput] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const handled = useRef<string | null>(null);

  const allFolders = useMemo(() => foldersQ.data ?? [], [foldersQ.data]);
  const folderById = useMemo(() => new Map(allFolders.map((f) => [f.id, f])), [allFolders]);

  const breadcrumbs = useMemo(() => {
    const chain: FolderDto[] = [];
    let cur = activeFolderId ? folderById.get(activeFolderId) : undefined;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? folderById.get(cur.parentId) : undefined;
    }
    return chain;
  }, [activeFolderId, folderById]);

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const rows = useMemo<DocListItem[]>(() => {
    const out: DocListItem[] = [];
    if (isStaff && !isSearching) {
      for (const row of folderTree(allFolders, activeFolderId, expanded)) {
        out.push({ type: 'folder', key: `folder:${row.folder.id}`, ...row });
      }
    }
    const files = [...(filesQ.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const file of files) {
      out.push({ type: 'file', key: `file:${file.id}`, file });
    }
    return out;
  }, [isStaff, isSearching, allFolders, activeFolderId, expanded, filesQ.data]);

  const openFile = (f: DocFileDto) => {
    if (f.kind === 'IMAGE') {
      onOpenPhotos(
        [{ publicId: f.id, url: f.previewUrl ?? f.url, thumbUrl: f.thumbUrl ?? f.url }],
        0,
      );
    } else {
      void Linking.openURL(f.downloadUrl).catch(() => undefined);
    }
  };

  useEffect(() => {
    if (!targetFileId || handled.current === targetFileId || !filesQ.data) return;
    handled.current = targetFileId;
    const f = filesQ.data.find((x) => x.id === targetFileId);
    if (!f) return;
    setTimeout(() => setHighlight(f.id), 0);
    setTimeout(() => setHighlight(null), 2500);
    if (f.kind === 'IMAGE') {
      onOpenPhotos(
        [{ publicId: f.id, url: f.previewUrl ?? f.url, thumbUrl: f.thumbUrl ?? f.url }],
        0,
      );
    } else {
      void Linking.openURL(f.downloadUrl).catch(() => undefined);
    }
  }, [targetFileId, filesQ.data, onOpenPhotos]);

  const submitFolderName = () => {
    const name = nameInput.trim();
    if (!name) return;
    if (modal?.kind === 'new-folder') {
      createFolderMut.mutate(
        { name, ...(activeFolderId ? { parentId: activeFolderId } : {}) },
        {
          onSuccess: () => setModal(null),
          onError: fail('Could not create folder'),
        },
      );
    } else if (modal?.kind === 'rename-folder') {
      updateFolderMut.mutate(
        { id: modal.folder.id, name },
        {
          onSuccess: () => setModal(null),
          onError: fail('Could not rename folder'),
        },
      );
    }
  };

  const confirmDeleteFolder = (folder: FolderDto) => {
    setModal(null);
    Alert.alert(
      'Delete folder?',
      `Delete "${folder.name}"? Any files inside must be moved or deleted first.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            deleteFolderMut.mutate(folder.id, {
              onSuccess: () => {
                if (activeFolderId === folder.id) setActiveFolderId(folder.parentId);
              },
              onError: fail('Could not delete folder'),
            }),
        },
      ],
    );
  };

  const submitFileName = () => {
    const name = nameInput.trim();
    if (!name || modal?.kind !== 'rename-file') return;
    updateFileMut.mutate(
      { id: modal.file.id, name },
      {
        onSuccess: () => setModal(null),
        onError: fail('Could not rename file'),
      },
    );
  };

  const toggleFileVisibility = (file: DocFileDto) => {
    const next = file.visibility === 'CLIENT' ? 'TEAM' : 'CLIENT';
    setModal(null);
    updateFileMut.mutate(
      { id: file.id, visibility: next },
      { onError: fail('Could not change visibility') },
    );
  };

  const moveFileTo = (file: DocFileDto, folderId: string | null) => {
    setModal(null);
    updateFileMut.mutate(
      { id: file.id, folderId },
      { onError: fail('Could not move file') },
    );
  };

  const confirmDeleteFile = (file: DocFileDto) => {
    setModal(null);
    Alert.alert('Delete file?', `"${file.name}" will be permanently removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteFileMut.mutate(file.id, { onError: fail('Could not delete file') }),
      },
    ]);
  };

  const refetch = () => Promise.all([filesQ.refetch(), isStaff ? foldersQ.refetch() : null]);

  return (
    <View style={styles.root}>
      <View style={styles.topControls}>
        <View style={styles.controlRow}>
          <View style={styles.docSearch}>
            <Feather name="search" size={15} color={colors.inkMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search documents"
              placeholderTextColor={colors.placeholder}
              returnKeyType="search"
              style={styles.docSearchInput}
            />
            {search ? (
              <PressableScale onPress={() => setSearch('')} accessibilityLabel="Clear search">
                <Feather name="x" size={15} color={colors.inkMuted} />
              </PressableScale>
            ) : null}
          </View>
          {isStaff && !ofLead ? (
            <PressableScale
              onPress={() => {
                softTick();
                setSharedOnly((v) => !v);
              }}
              style={[styles.filterPill, sharedOnly && styles.filterPillActive]}
            >
              <Feather
                name="users"
                size={14}
                color={sharedOnly ? colors.primaryForeground : colors.inkDeep}
              />
              <Text
                variant="caption"
                color={sharedOnly ? colors.primaryForeground : colors.inkDeep}
                style={{ fontFamily: sharedOnly ? font.semibold : font.medium }}
              >
                Shared
              </Text>
            </PressableScale>
          ) : null}
          {isStaff && writable ? (
            <PressableScale
              onPress={() => {
                setNameInput('');
                setModal({ kind: 'new-folder' });
              }}
              accessibilityLabel="New folder"
              style={styles.secondaryChipBtn}
            >
              <Feather name="folder-plus" size={15} color={colors.inkDeep} />
            </PressableScale>
          ) : null}
        </View>

        {isStaff && !isSearching && breadcrumbs.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.breadcrumbRow}>
              <PressableScale onPress={() => setActiveFolderId(null)} style={styles.crumb}>
                <Text variant="caption" color={colors.tealStrong} style={{ fontFamily: font.semibold }}>
                  All files
                </Text>
              </PressableScale>
              {breadcrumbs.map((f, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <View key={f.id} style={styles.crumbWrap}>
                    <Feather name="chevron-right" size={13} color={colors.inkMuted} />
                    <PressableScale
                      disabled={isLast}
                      onPress={() => setActiveFolderId(f.id)}
                      style={styles.crumb}
                    >
                      <Text
                        variant="caption"
                        color={isLast ? colors.inkDeep : colors.tealStrong}
                        style={{ fontFamily: font.semibold }}
                      >
                        {f.name}
                      </Text>
                    </PressableScale>
                  </View>
                );
              })}
            </View>
          </ScrollView>
        ) : null}
      </View>

      <FlatList
        data={rows}
        keyExtractor={(item) => item.key}
        contentContainerStyle={[pad, { gap: space[2] }]}
        refreshControl={
          <PullRefresh onRefresh={refetch} />
        }
        ListEmptyComponent={
          filesQ.isPending ? <QueryLoading query={filesQ}>{(
            <Loading />
          )}</QueryLoading> : hasReadError(filesQ) ? (
            <Failed onRetry={refetch} />
          ) : (
            <EmptyState
              icon="folder"
              message={
                isSearching
                  ? 'No matching documents'
                  : activeFolderId
                    ? 'This folder is empty'
                    : 'No documents yet'
              }
            />
          )
        }
        renderItem={({ item }) => {
          if (item.type === 'folder') {
            const f = item.folder;
            return (
              <View style={[styles.docCard, { marginLeft: item.depth * space[4] }]}>
                {item.hasChildren ? (
                  <PressableScale
                    onPress={() => toggleExpanded(f.id)}
                    accessibilityLabel={`${expanded.has(f.id) ? 'Collapse' : 'Expand'} ${f.name}`}
                    accessibilityState={{ expanded: expanded.has(f.id) }}
                    style={{ width: 32, height: 44, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Feather
                      name={expanded.has(f.id) ? 'chevron-down' : 'chevron-right'}
                      size={18}
                      color={colors.inkMuted}
                    />
                  </PressableScale>
                ) : null}
                <PressableScale
                  onPress={() => {
                    softTick();
                    setActiveFolderId(f.id);
                  }}
                  style={styles.docMain}
                >
                  <View style={styles.folderIcon}>
                    <Feather name="folder" size={18} color={colors.tealStrong} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label" color={colors.inkDeep} numberOfLines={1}>
                      {f.name}
                    </Text>
                    {f.tag ? (
                      <Badge
                        label={f.tag === 'PRODUCTION' ? 'Production' : 'Extra'}
                        t={f.tag === 'PRODUCTION' ? 'accent' : 'violet'}
                      />
                    ) : null}
                    <Text variant="caption" color={colors.inkMuted} style={styles.tabular}>
                      {f.fileCount} {f.fileCount === 1 ? 'file' : 'files'}
                    </Text>
                  </View>
                </PressableScale>
                {writable ? (
                  <PressableScale
                    onPress={() => setModal({ kind: 'folder-actions', folder: f })}
                    accessibilityLabel="Folder actions"
                    style={styles.moreBtn}
                  >
                    <Feather name="more-horizontal" size={18} color={colors.inkMuted} />
                  </PressableScale>
                ) : null}
              </View>
            );
          }

          const f = item.file;
          const meta = [
            f.format?.toUpperCase(),
            f.bytes != null ? formatBytes(f.bytes) : null,
            formatDate(f.createdAt),
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <View style={[styles.docCard, highlight === f.id && styles.docCardHighlight]}>
              <PressableScale onPress={() => openFile(f)} style={styles.docMain}>
                {f.thumbUrl ? (
                  <Image source={{ uri: f.thumbUrl }} style={styles.fileThumb} contentFit="cover" />
                ) : (
                  <View style={styles.fileIcon}>
                    <Feather
                      name={f.kind === 'IMAGE' ? 'image' : 'file-text'}
                      size={18}
                      color={colors.inkMuted}
                    />
                  </View>
                )}
                <View style={{ flex: 1, gap: 3 }}>
                  <Text variant="label" color={colors.inkDeep} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <View style={styles.tagRow}>
                    {isStaff && !ofLead ? (
                      <Badge
                        label={f.visibility === 'CLIENT' ? 'Client' : 'Team'}
                        t={f.visibility === 'CLIENT' ? 'success' : 'neutral'}
                      />
                    ) : null}
                    <Text variant="caption" color={colors.inkMuted} numberOfLines={1} style={{ flex: 1 }}>
                      {meta}
                    </Text>
                  </View>
                </View>
              </PressableScale>
              {isStaff && writable ? (
                <PressableScale
                  onPress={() => setModal({ kind: 'file-actions', file: f })}
                  accessibilityLabel="File actions"
                  style={styles.moreBtn}
                >
                  <Feather name="more-horizontal" size={18} color={colors.inkMuted} />
                </PressableScale>
              ) : null}
            </View>
          );
        }}
      />

      {canEdit ? (
        <BottomBar>
          {closed ? (
            <ClosedNotice text="This project is closed. It takes no new documents." />
          ) : (
            <View style={{ gap: space[2] }}>
              {leadFilesQ.data?.length ? (
                <Button title="Add from lead" variant="outline" onPress={() => setFromLead(true)} fullWidth />
              ) : null}
              <DocUploadBar projectId={project.id} isCustomer={!isStaff} folderId={activeFolderId} />
            </View>
          )}
        </BottomBar>
      ) : null}

      {fromLead && leadFilesQ.data ? (
        <AddFromLeadSheet
          projectId={project.id}
          files={leadFilesQ.data}
          folderId={activeFolderId}
          onClose={() => setFromLead(false)}
        />
      ) : null}

      <BottomSheet
        visible={!!modal}
        onClose={() => setModal(null)}
        title={
          modal?.kind === 'new-folder'
            ? 'New folder'
            : modal?.kind === 'rename-folder'
              ? 'Rename folder'
              : modal?.kind === 'folder-actions'
                ? modal.folder.name
                : modal?.kind === 'rename-file'
                  ? 'Rename file'
                  : modal?.kind === 'move-file'
                    ? 'Move to folder'
                    : modal?.file.name ?? 'Document'
        }
        footer={
          modal?.kind === 'new-folder' || modal?.kind === 'rename-folder' ? (
            <Button
              title={modal.kind === 'new-folder' ? 'Create folder' : 'Save name'}
              onPress={submitFolderName}
              loading={createFolderMut.isPending || updateFolderMut.isPending}
              disabled={!nameInput.trim()}
              fullWidth
            />
          ) : modal?.kind === 'rename-file' ? (
            <Button
              title="Save name"
              onPress={submitFileName}
              loading={updateFileMut.isPending}
              disabled={!nameInput.trim()}
              fullWidth
            />
          ) : undefined
        }
      >
        {modal?.kind === 'new-folder' || modal?.kind === 'rename-folder' ? (
          <Input
            label="Folder name"
            value={nameInput}
            onChangeText={setNameInput}
            placeholder="e.g. 3D Renders, Site Drawings"
            autoFocus
          />
        ) : modal?.kind === 'folder-actions' ? (
          <View style={{ gap: space[1] }}>
            <PressableScale
              onPress={() => {
                setNameInput(modal.folder.name);
                setModal({ kind: 'rename-folder', folder: modal.folder });
              }}
              style={styles.sheetActionRow}
            >
              <Feather name="edit-2" size={18} color={colors.inkDeep} />
              <Text variant="label" color={colors.inkDeep}>
                Rename folder
              </Text>
            </PressableScale>
            <PressableScale
              onPress={() => confirmDeleteFolder(modal.folder)}
              style={styles.sheetActionRow}
            >
              <Feather name="trash-2" size={18} color={colors.destructive} />
              <Text variant="label" color={colors.destructive}>
                Delete folder
              </Text>
            </PressableScale>
          </View>
        ) : modal?.kind === 'file-actions' ? (
          <View style={{ gap: space[1] }}>
            {ofLead ? null : (
            <PressableScale
              onPress={() => toggleFileVisibility(modal.file)}
              style={styles.sheetActionRow}
            >
              <Feather
                name={modal.file.visibility === 'CLIENT' ? 'lock' : 'users'}
                size={18}
                color={colors.inkDeep}
              />
              <Text variant="label" color={colors.inkDeep}>
                {modal.file.visibility === 'CLIENT' ? 'Make team-only' : 'Share with client'}
              </Text>
            </PressableScale>
            )}
            <PressableScale
              onPress={() => {
                setNameInput(modal.file.name);
                setModal({ kind: 'rename-file', file: modal.file });
              }}
              style={styles.sheetActionRow}
            >
              <Feather name="edit-2" size={18} color={colors.inkDeep} />
              <Text variant="label" color={colors.inkDeep}>
                Rename file
              </Text>
            </PressableScale>
            <PressableScale
              onPress={() => setModal({ kind: 'move-file', file: modal.file })}
              style={styles.sheetActionRow}
            >
              <Feather name="folder" size={18} color={colors.inkDeep} />
              <Text variant="label" color={colors.inkDeep}>
                Move to folder
              </Text>
            </PressableScale>
            {modal.file.canDelete ? (
              <PressableScale
                onPress={() => confirmDeleteFile(modal.file)}
                style={styles.sheetActionRow}
              >
                <Feather name="trash-2" size={18} color={colors.destructive} />
                <Text variant="label" color={colors.destructive}>
                  Delete file
                </Text>
              </PressableScale>
            ) : null}
          </View>
        ) : modal?.kind === 'rename-file' ? (
          <Input
            label="File name"
            value={nameInput}
            onChangeText={setNameInput}
            placeholder="Document name"
            autoFocus
          />
        ) : modal?.kind === 'move-file' ? (
          <View style={{ gap: space[1] }}>
            <PressableScale
              onPress={() => moveFileTo(modal.file, null)}
              style={styles.sheetActionRow}
            >
              <Feather name="home" size={18} color={colors.inkDeep} />
              <Text variant="label" color={colors.inkDeep} style={{ flex: 1 }}>
                All files (top level)
              </Text>
              {modal.file.folderId === null ? (
                <Feather name="check" size={16} color={colors.tealStrong} />
              ) : null}
            </PressableScale>
            {allFolders.map((f) => (
              <PressableScale
                key={f.id}
                onPress={() => moveFileTo(modal.file, f.id)}
                style={styles.sheetActionRow}
              >
                <Feather name="folder" size={18} color={colors.tealStrong} />
                <Text variant="label" color={colors.inkDeep} style={{ flex: 1 }}>
                  {f.name}
                </Text>
                {modal.file.folderId === f.id ? (
                  <Feather name="check" size={16} color={colors.tealStrong} />
                ) : null}
              </PressableScale>
            ))}
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageSoft },
  item: { marginVertical: space[2] },
  topControls: {
    paddingHorizontal: space[4],
    paddingTop: space[3],
    paddingBottom: space[2],
    gap: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  filterPillActive: {
    backgroundColor: colors.tealStrong,
    borderColor: colors.tealStrong,
  },
  secondaryChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: space[3],
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  moreBtn: {
    width: 40,
    height: hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  tabular: { fontVariant: ['tabular-nums'] },
  sheetActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: hit,
    paddingHorizontal: space[2],
  },
  docSearch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 36,
    paddingHorizontal: space[3],
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  docSearchInput: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 14,
    color: colors.inkDeep,
  },
  breadcrumbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  crumbWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  crumb: {
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingLeft: space[3],
    paddingRight: space[1],
    minHeight: 60,
  },
  docCardHighlight: {
    borderColor: colors.tealStrong,
    backgroundColor: colors.primarySoft,
  },
  docMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[3],
  },
  folderIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileThumb: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.pageSoft,
  },
});
