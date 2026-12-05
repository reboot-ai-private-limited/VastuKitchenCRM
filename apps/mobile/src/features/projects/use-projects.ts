import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ComplaintDto,
  CompleteStageBodyDto,
  CreateCommentBodyDto,
  CreateFolderBodyDto,
  CreatePostBodyDto,
  CreateProjectBodyDto,
  CreateTodoBodyDto,
  DesignStage,
  OpsItemKey,
  OpsProjectDto,
  OpsStageKey,
  ProjectStage,
  RaiseRequirementBodyDto,
  RecordPaymentBodyDto,
  SetForecastBodyDto,
  SetItemBodyDto,
  SetMembersBodyDto,
  TimelineItemDto,
  UpdateFileBodyDto,
  UpdateFolderBodyDto,
  UpdateProjectBodyDto,
  UpdateTodoBodyDto,
  UpdateTodoListBodyDto,
} from '@vastu/contracts';
import { listComplaints } from '@/lib/api/endpoints/complaints';
import {
  completeOpsStage,
  getOpsJob,
  raiseOpsRequirement,
  recordOpsPayment,
  removeOpsPayment,
  resolveOpsRequirement,
  setOpsForecast,
  setOpsItem,
  setOpsOrderValue,
  startOps,
} from '@/lib/api/endpoints/operations';
import {
  createProjectFolder,
  deleteFile,
  deleteFolder,
  listProjectFiles,
  listProjectFolders,
  saveFromPhotos,
  updateFile,
  updateFolder,
  type ProjectFilesQuery,
} from '@/lib/api/endpoints/docs';
import {
  approvePost,
  changeDesignStage,
  changeStage,
  closeProject,
  createComment,
  createPost,
  createProject,
  deleteComment,
  deletePost,
  getProject,
  getProjectJourney,
  getTimeline,
  inviteCustomer,
  listComments,
  listPosts,
  listProjects,
  listProjectTodos,
  setProjectMembers,
  updateProject,
} from '@/lib/api/endpoints/projects';
import {
  createTodo,
  createTodoList,
  deleteTodo,
  listProjectTodoLists,
  updateTodo,
  updateTodoList,
} from '@/lib/api/endpoints/todos';

/** The list asks for the server maximum (100) per page; the screen pages further on demand. */
const LIST_PAGE_SIZE = 100;
export const FEED_POLL_MS = 15_000;
export const COMPLAINTS_POLL_MS = 45_000;

export const useProjectsList = (
  search: string,
  stage?: ProjectStage,
  designStage?: DesignStage,
  designerId?: string,
) =>
  useInfiniteQuery({
    queryKey: ['projects', 'list', { search, stage, designStage, designerId }],
    queryFn: ({ pageParam, signal }) =>
      listProjects(
        {
          page: pageParam,
          pageSize: LIST_PAGE_SIZE,
          search: search || undefined,
          stage,
          designStage,
          designerId,
        },
        signal,
      ),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    select: (d) => {
      const seen = new Set<string>();
      return d.pages.flatMap((p) => p.items).filter((p) => !seen.has(p.id) && seen.add(p.id));
    },
  });

export const useProjectDetail = (id: string) =>
  useQuery({
    queryKey: ['projects', 'detail', id],
    queryFn: ({ signal }) => getProject(id, signal),
    enabled: Boolean(id),
  });

export const useProjectJourney = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['projects', 'journey', id],
    queryFn: ({ signal }) => getProjectJourney(id, signal),
    enabled,
    retry: false,
  });

/** True while the screen is focused and the app is in the foreground: the only time we poll. */
export function useScreenActive(): boolean {
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);
  return focused && foreground;
}

export type FeedMode = 'ALL' | 'CLIENT';

const itemKey = (i: TimelineItemDto) => (i.kind === 'POST' ? `p:${i.post.id}` : `a:${i.activity.id}`);

async function fetchFeedPage(id: string, mode: FeedMode, before: string | undefined, signal?: AbortSignal) {
  if (mode === 'ALL') return getTimeline(id, before, signal, 30);
  const page = await listPosts(id, before, signal, 'CLIENT', 20);
  return {
    items: page.items.map((post): TimelineItemDto => ({ kind: 'POST', at: post.createdAt, post })),
    nextCursor: page.nextCursor,
  };
}

export function useChatFeed(id: string, mode: FeedMode, active: boolean) {
  const qc = useQueryClient();
  const base = ['projects', 'posts', id, mode] as const;
  const latestKey = [...base, 'latest'] as const;
  // History. The newest items are kept fresh by `latest` (polled), so reopening the chat or
  // returning to the app does not reload every loaded page again; saves and pulls still do.
  const pages = useInfiniteQuery({
    queryKey: [...base, 'pages'],
    queryFn: ({ pageParam, signal }) => fetchFeedPage(id, mode, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const latest = useQuery({
    queryKey: latestKey,
    queryFn: ({ signal }) => fetchFeedPage(id, mode, undefined, signal),
    refetchInterval: active ? FEED_POLL_MS : false,
    staleTime: FEED_POLL_MS,
    // On a first open the history load fetches the same newest page: wait for it and reuse it
    // (seeded below) instead of asking for it twice. Fetch on its own only if that load failed.
    enabled: qc.getQueryData(latestKey) !== undefined || pages.isError,
  });

  const firstPage = pages.data?.pages[0];
  useEffect(() => {
    if (firstPage && qc.getQueryData(latestKey) === undefined) {
      qc.setQueryData(latestKey, firstPage, { updatedAt: pages.dataUpdatedAt });
    }
    // latestKey is rebuilt each render from id and mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstPage, id, mode, qc]);

  const items = useMemo(() => {
    const map = new Map<string, TimelineItemDto>();
    for (const i of latest.data?.items ?? []) map.set(itemKey(i), i);
    for (const pg of pages.data?.pages ?? []) for (const i of pg.items) if (!map.has(itemKey(i))) map.set(itemKey(i), i);
    return [...map.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }, [latest.data, pages.data]);

  return {
    items,
    isPending: !pages.data && !latest.data && (pages.isPending || latest.isPending),
    isError: pages.isError && latest.isError,
    fetchStatus: pages.fetchStatus === 'fetching' || latest.fetchStatus === 'fetching'
      ? 'fetching' as const
      : pages.fetchStatus === 'paused' || latest.fetchStatus === 'paused' ? 'paused' as const : 'idle' as const,
    isFetchNextPageError: pages.isFetchNextPageError,
    hasNextPage: pages.hasNextPage,
    isFetchingNextPage: pages.isFetchingNextPage,
    fetchNextPage: () => void pages.fetchNextPage(),
    refetch: async () => {
      await Promise.all([latest.refetch(), pages.refetch()]);
    },
    isRefetching: latest.isRefetching,
  };
}

export const useProjectComplaints = (id: string, active: boolean) =>
  useQuery({
    queryKey: ['projects', 'complaints', id],
    queryFn: async ({ signal }): Promise<ComplaintDto[]> => {
      const all: ComplaintDto[] = [];
      for (let page = 1; page <= 5; page++) {
        const res = await listComplaints({ page, pageSize: 100, projectId: id }, undefined, signal);
        all.push(...res.items);
        if (all.length >= res.total || res.items.length === 0) break;
      }
      return all;
    },
    refetchInterval: active ? COMPLAINTS_POLL_MS : false,
  });

/* ── Project To-dos ─────────────────────────────────────────────────────────── */

export const useProjectTodoLists = (id: string) =>
  useQuery({
    queryKey: ['projects', 'todo-lists', id],
    queryFn: ({ signal }) => listProjectTodoLists(id, signal),
  });

export const useProjectTodos = (id: string, status: 'open' | 'done' | 'all', assignedToMe = false) =>
  useQuery({
    queryKey: ['projects', 'todos', id, status, assignedToMe ? 'me' : 'all'],
    queryFn: ({ signal }) => listProjectTodos(id, status, signal, assignedToMe ? 'me' : undefined),
  });

function useInvalidateTodos(projectId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['projects', 'todos', projectId] });
    void qc.invalidateQueries({ queryKey: ['projects', 'todo-lists', projectId] });
    void qc.invalidateQueries({ queryKey: ['projects', 'posts', projectId] });
    void qc.invalidateQueries({ queryKey: ['todos'] });
  };
}

export function useCreateTodoList(projectId: string) {
  const inv = useInvalidateTodos(projectId);
  return useMutation({ mutationFn: (name: string) => createTodoList(projectId, name), onSuccess: inv });
}

export function useUpdateTodoList(projectId: string) {
  const inv = useInvalidateTodos(projectId);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateTodoListBodyDto & { id: string }) => updateTodoList(id, body),
    onSuccess: inv,
  });
}

export function useCreateTodo(projectId: string) {
  const inv = useInvalidateTodos(projectId);
  return useMutation({
    mutationFn: ({ listId, ...body }: Partial<CreateTodoBodyDto> & { listId: string; title: string }) =>
      createTodo(listId, body),
    onSuccess: inv,
  });
}

export function useUpdateTodo(projectId: string) {
  const inv = useInvalidateTodos(projectId);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateTodoBodyDto & { id: string }) => updateTodo(id, body),
    onSuccess: inv,
  });
}

export function useDeleteTodo(projectId: string) {
  const inv = useInvalidateTodos(projectId);
  return useMutation({ mutationFn: (todoId: string) => deleteTodo(todoId), onSuccess: inv });
}

/* ── Project Docs ───────────────────────────────────────────────────────────── */

export const useProjectFolders = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['projects', 'folders', id],
    queryFn: ({ signal }) => listProjectFolders(id, signal),
    enabled,
  });

export const useProjectFiles = (id: string, q: ProjectFilesQuery = {}) =>
  useQuery({
    queryKey: ['projects', 'files', id, q.folderId ?? null, q.search ?? '', q.shared ?? false],
    queryFn: ({ signal }) => listProjectFiles(id, q, signal),
  });

function useInvalidateDocs(projectId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['projects', 'files', projectId] });
    void qc.invalidateQueries({ queryKey: ['projects', 'folders', projectId] });
    void qc.invalidateQueries({ queryKey: ['projects', 'posts', projectId] });
  };
}

export function useCreateFolder(projectId: string) {
  const inv = useInvalidateDocs(projectId);
  return useMutation({
    mutationFn: (body: CreateFolderBodyDto) => createProjectFolder(projectId, body),
    onSuccess: inv,
  });
}

export function useUpdateFolder(projectId: string) {
  const inv = useInvalidateDocs(projectId);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateFolderBodyDto & { id: string }) => updateFolder(id, body),
    onSuccess: inv,
  });
}

export function useDeleteFolder(projectId: string) {
  const inv = useInvalidateDocs(projectId);
  return useMutation({ mutationFn: (folderId: string) => deleteFolder(folderId), onSuccess: inv });
}

export function useUpdateFile(projectId: string) {
  const inv = useInvalidateDocs(projectId);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateFileBodyDto & { id: string }) => updateFile(id, body),
    onSuccess: inv,
  });
}

export function useDeleteFile(projectId: string) {
  const inv = useInvalidateDocs(projectId);
  return useMutation({ mutationFn: (fileId: string) => deleteFile(fileId), onSuccess: inv });
}

export function useSaveToDocs(projectId: string) {
  const inv = useInvalidateDocs(projectId);
  return useMutation({
    mutationFn: (body: Parameters<typeof saveFromPhotos>[1]) => saveFromPhotos(projectId, body),
    onSuccess: inv,
  });
}

/* ── Posts & Comments ───────────────────────────────────────────────────────── */

export const usePostComments = (projectId: string, postId: string | null) =>
  useQuery({
    queryKey: ['projects', 'comments', projectId, postId],
    queryFn: ({ signal }) => listComments(projectId, postId as string, signal),
    enabled: !!postId,
  });

function useInvalidateFeed(projectId: string) {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['projects', 'posts', projectId] });
    void qc.invalidateQueries({ queryKey: ['projects', 'comments', projectId] });
  }, [qc, projectId]);
}

export function useCreatePost(projectId: string) {
  const invalidate = useInvalidateFeed(projectId);
  return useMutation({
    mutationFn: (body: CreatePostBodyDto) => createPost(projectId, body),
    onSuccess: invalidate,
  });
}

export function useCreateComment(projectId: string, postId: string) {
  const invalidate = useInvalidateFeed(projectId);
  return useMutation({
    mutationFn: (body: CreateCommentBodyDto) => createComment(projectId, postId, body),
    onSuccess: invalidate,
  });
}

export function useDeletePost(projectId: string) {
  const invalidate = useInvalidateFeed(projectId);
  return useMutation({ mutationFn: (postId: string) => deletePost(projectId, postId), onSuccess: invalidate });
}

export function useDeleteComment(projectId: string, postId: string) {
  const invalidate = useInvalidateFeed(projectId);
  return useMutation({
    mutationFn: (commentId: string) => deleteComment(projectId, postId, commentId),
    onSuccess: invalidate,
  });
}

export function useApprovePost(projectId: string) {
  const invalidate = useInvalidateFeed(projectId);
  return useMutation({ mutationFn: (postId: string) => approvePost(projectId, postId), onSuccess: invalidate });
}

/* ── Project Mutations ──────────────────────────────────────────────────────── */

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProjectBodyDto) => createProject(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

function useProjectChange<V>(projectId: string, fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['projects', 'detail', projectId] });
      void qc.invalidateQueries({ queryKey: ['projects', 'list'] });
      void qc.invalidateQueries({ queryKey: ['projects', 'posts', projectId] });
    },
  });
}

export const useUpdateProject = (id: string) =>
  useProjectChange(id, (body: UpdateProjectBodyDto) => updateProject(id, body));
export const useSetMembers = (id: string) =>
  useProjectChange(id, (body: SetMembersBodyDto) => setProjectMembers(id, body));
export const useChangeStage = (id: string) =>
  useProjectChange(id, (s: 'DESIGN' | 'PRODUCTION' | 'SITE') => changeStage(id, s));
export const useChangeDesignStage = (id: string) =>
  useProjectChange(id, (s: DesignStage) => changeDesignStage(id, s));
export const useCloseProject = (id: string) => useProjectChange(id, () => closeProject(id));
export const useInviteCustomer = () => useMutation({ mutationFn: (customerId: string) => inviteCustomer(customerId) });

/* ── Production / Operations (online-only) ─────────────────────────────────── */

export const useOpsJob = (projectId: string) =>
  useQuery({
    queryKey: ['operations', 'job', projectId],
    queryFn: ({ signal }) => getOpsJob(projectId, signal),
    retry: false,
  });

function useOpsJobMutation<V>(projectId: string, call: (v: V) => Promise<OpsProjectDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (job) => {
      qc.setQueryData(['operations', 'job', projectId], job);
      void qc.invalidateQueries({ queryKey: ['operations', 'list'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

export const useStartOps = (projectId: string) =>
  useOpsJobMutation(projectId, () => startOps(projectId));

export const useSetOpsForecast = (projectId: string) =>
  useOpsJobMutation(projectId, (v: { stage: OpsStageKey; body: SetForecastBodyDto }) =>
    setOpsForecast(projectId, v.stage, v.body),
  );

export const useSetOpsItem = (projectId: string) =>
  useOpsJobMutation(
    projectId,
    (v: { stage: OpsStageKey; item: OpsItemKey; body: SetItemBodyDto }) =>
      setOpsItem(projectId, v.stage, v.item, v.body),
  );

export const useCompleteOpsStage = (projectId: string) =>
  useOpsJobMutation(projectId, (v: { stage: OpsStageKey; body?: CompleteStageBodyDto }) =>
    completeOpsStage(projectId, v.stage, v.body),
  );

export const useRaiseOpsRequirement = (projectId: string) =>
  useOpsJobMutation(projectId, (body: RaiseRequirementBodyDto) =>
    raiseOpsRequirement(projectId, body),
  );

export const useResolveOpsRequirement = (projectId: string) =>
  useOpsJobMutation(projectId, (v: { id: string; resolution?: string }) =>
    resolveOpsRequirement(projectId, v.id, v.resolution),
  );

export const useRecordOpsPayment = (projectId: string) =>
  useOpsJobMutation(projectId, (body: RecordPaymentBodyDto) =>
    recordOpsPayment(projectId, body),
  );

export const useRemoveOpsPayment = (projectId: string) =>
  useOpsJobMutation(projectId, (paymentId: string) =>
    removeOpsPayment(projectId, paymentId),
  );

export const useSetOpsOrderValue = (projectId: string) =>
  useOpsJobMutation(projectId, (orderValue: number) =>
    setOpsOrderValue(projectId, orderValue),
  );
