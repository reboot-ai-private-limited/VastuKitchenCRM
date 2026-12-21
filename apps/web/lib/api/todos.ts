'use client';

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  CreateTodoBodyDto,
  CreateTodoCommentBodyDto,
  MyTodoDto,
  ProjectActivityDto,
  TodoCandidateDto,
  TodoCommentDto,
  TodoDto,
  TodoListDto,
  TodoMasterDto,
  UploadTicketDto,
  AddMeasurementBodyDto,
  LeadMeasurementDto,
  UpdateTodoBodyDto,
  UpdateTodoListBodyDto,
} from '@vastu/contracts';
import { withCompletion, withListCounts, type TodoStatusFilter } from '@/lib/todos';
import { uploadFileToTicket } from '@/lib/upload-file';
import { api } from './client';

/* Query keys: ['todos','lists',projectId] · ['todos','project',projectId,assignee] · ['todos','detail',id]
   · ['todos','comments',id] · ['todos','history',id] · ['todos','mine',status] */

export const useTodoLists = (projectId: string) =>
  useQuery({
    queryKey: ['todos', 'lists', projectId],
    queryFn: ({ signal }) => api<TodoListDto[]>(`/projects/${projectId}/todo-lists`, { signal }),
  });

/** Every to-do of the project (open and done): Open/Done/All is a client-side filter, so the counts never disagree. */
export const useProjectTodos = (projectId: string, assignedToMe: boolean) =>
  useQuery({
    queryKey: ['todos', 'project', projectId, assignedToMe ? 'me' : 'all'],
    queryFn: ({ signal }) =>
      api<TodoDto[]>(`/projects/${projectId}/todos`, {
        query: { status: 'all', assignee: assignedToMe ? 'me' : undefined },
        signal,
      }),
  });

export const useTodo = (id: string | null) =>
  useQuery({
    queryKey: ['todos', 'detail', id],
    queryFn: ({ signal }) => api<TodoDto>(`/todos/${id}`, { signal }),
    enabled: !!id,
  });

/** People of the to-do's department who can be added with it; empty for anyone not allowed to. */
export const useTodoCandidates = (id: string) =>
  useQuery({
    queryKey: ['todos', 'candidates', id],
    queryFn: ({ signal }) => api<TodoCandidateDto[]>(`/todos/${id}/candidates`, { signal }),
  });

export const useTodoComments = (id: string | null) =>
  useQuery({
    queryKey: ['todos', 'comments', id],
    queryFn: ({ signal }) => api<TodoCommentDto[]>(`/todos/${id}/comments`, { signal }),
    enabled: !!id,
  });

/** Every change to the to-do (assigned, dates, files, done …), oldest first. */
export const useTodoHistory = (id: string | null) =>
  useQuery({
    queryKey: ['todos', 'history', id],
    queryFn: ({ signal }) => api<ProjectActivityDto[]>(`/todos/${id}/history`, { signal }),
    enabled: !!id,
  });

export const useMyTodos = (status: TodoStatusFilter, scope: 'mine' | 'all' = 'mine') =>
  useQuery({
    queryKey: ['todos', 'mine', status, scope],
    queryFn: ({ signal }) => api<MyTodoDto[]>('/todos/mine', { query: { status, scope }, signal }),
    refetchOnWindowFocus: true,
  });

function afterChange(qc: QueryClient) {
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['todos'] }),
      // Every to-do action writes a line on the project timeline; the dashboard counts overdue ones.
      qc.invalidateQueries({ queryKey: ['projects', 'timeline'] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
}

export function useCreateList(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      api<TodoListDto>(`/projects/${projectId}/todo-lists`, { method: 'POST', body: { name } }),
    onSuccess: afterChange(qc),
  });
}

export function useUpdateList() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateTodoListBodyDto & { id: string }) =>
      api<TodoListDto>(`/todo-lists/${id}`, { method: 'PATCH', body }),
    onSuccess: afterChange(qc),
  });
}

export function useCreateTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      listId,
      ...body
    }: Partial<CreateTodoBodyDto> & { listId: string; title: string }) =>
      api<TodoDto>(`/todo-lists/${listId}/todos`, { method: 'POST', body }),
    onSuccess: afterChange(qc),
  });
}

export function useUpdateTodo(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateTodoBodyDto) =>
      api<TodoDto>(`/todos/${id}`, { method: 'PATCH', body }),
    onSuccess: afterChange(qc),
  });
}

export const useLeadMeasurements = (todoId: string) =>
  useQuery({
    queryKey: ['lead-measurements', todoId],
    queryFn: ({ signal }) => api<LeadMeasurementDto[]>(`/todos/${todoId}/lead-measurements`, { signal }),
  });

export function useAddMeasurement(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AddMeasurementBodyDto) =>
      api<TodoDto>(`/todos/${todoId}/measurements`, { method: 'POST', body }),
    onSuccess: afterChange(qc),
  });
}

export function useSetMeasurementFinal(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, final }: { id: string; final: boolean }) =>
      api<TodoDto>(`/todos/${todoId}/measurements/${id}/final`, { method: 'PUT', body: { final } }),
    onSuccess: afterChange(qc),
  });
}

export function useRemoveMeasurement(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<TodoDto>(`/todos/${todoId}/measurements/${id}`, { method: 'DELETE' }),
    onSuccess: afterChange(qc),
  });
}

export function useDeleteTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/todos/${id}`, { method: 'DELETE' }),
    onSuccess: afterChange(qc),
  });
}

/**
 * Check / uncheck. The row flips at once in every cache that shows it (project lists, "my assignments",
 * the drawer, the "3/8 done" counters) and is put back with an error if the API refuses.
 * The API completes atomically and idempotently, so a double tap is harmless.
 */
export function useToggleTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      todo,
      done,
    }: {
      todo: Pick<TodoDto, 'id' | 'listId'> & Partial<Pick<TodoDto, 'system'>>;
      done: boolean;
      by: { id: string; name: string };
    }) => api<TodoDto>(`/todos/${todo.id}/${done ? 'complete' : 'reopen'}`, { method: 'POST' }),
    onMutate: async ({ todo, done, by }) => {
      await qc.cancelQueries({ queryKey: ['todos'] });
      const snapshot = qc.getQueriesData({ queryKey: ['todos'] });
      const completed = done ? { by, at: new Date().toISOString() } : null;
      for (const [key, data] of snapshot) {
        if (!data) continue;
        const kind = key[1];
        if (kind === 'project' || kind === 'mine')
          qc.setQueryData(key, withCompletion(data as TodoDto[], todo.id, completed));
        else if (kind === 'detail' && (data as TodoDto).id === todo.id)
          qc.setQueryData(key, { ...(data as TodoDto), completed });
        else if (kind === 'lists')
          qc.setQueryData(key, withListCounts(data as TodoListDto[], todo.listId, done));
      }
      return { snapshot };
    },
    onError: (_e, _v, ctx) => {
      for (const [key, data] of ctx?.snapshot ?? []) qc.setQueryData(key, data);
    },
    onSettled: async (_d, _e, { todo }) => {
      await afterChange(qc)();
      // Ticking "Design approved" approved the design: the project's stage and production moved.
      if (todo.system?.approvesDesign)
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['projects'] }),
          qc.invalidateQueries({ queryKey: ['operations'] }),
        ]);
    },
  });
}

export function useCreateTodoComment(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTodoCommentBodyDto) =>
      api<TodoCommentDto>(`/todos/${todoId}/comments`, { method: 'POST', body }),
    onSuccess: afterChange(qc),
  });
}

export function useDeleteTodoComment(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string) =>
      api(`/todos/${todoId}/comments/${commentId}`, { method: 'DELETE' }),
    onSuccess: afterChange(qc),
  });
}

/* ── locked to-dos from the master list ─────────────────────────────────── */

export function useAddMasterTodos(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api(`/projects/${projectId}/todos/from-master`, { method: 'POST' }),
    onSuccess: afterChange(qc),
  });
}

export function useOverrideTodo(todoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ action, reason }: { action: 'start' | 'skip' | 'clear'; reason: string }) =>
      api<TodoDto>(`/todos/${todoId}/${action}`, { method: 'POST', body: { reason } }),
    onSuccess: afterChange(qc),
  });
}

export async function uploadTodoFile(projectId: string, file: File) {
  const ticket = await api<UploadTicketDto>(`/projects/${projectId}/todo-files/sign`, {
    method: 'POST',
  });
  const up = await uploadFileToTicket(ticket, file, () => {});
  return {
    publicId: up.publicId,
    fileName: file.name,
    resourceType: up.resourceType === 'image' ? ('image' as const) : ('raw' as const),
  };
}

export const useTodoMaster = (typeId: string) =>
  useQuery({
    queryKey: ['todo-master', typeId],
    queryFn: ({ signal }) => api<TodoMasterDto>('/todo-master', { query: { typeId }, signal }),
  });

export function useSaveTodoMaster(typeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TodoMasterDto) =>
      api<TodoMasterDto>('/todo-master', { method: 'PUT', query: { typeId }, body }),
    onSuccess: (saved) => {
      qc.setQueryData(['todo-master', typeId], saved);
      void qc.invalidateQueries({ queryKey: ['project-types'] });
    },
  });
}

/** "Move to to-dos": a project that was being run by hand in Production. */
export function useAdoptProduction(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api(`/projects/${projectId}/todos/adopt`, { method: 'POST' }),
    onSuccess: () =>
      Promise.all([afterChange(qc)(), qc.invalidateQueries({ queryKey: ['operations'] })]),
  });
}

export function useSetTodoStatus(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (status: string) =>
      api<TodoDto>(`/todos/${id}/status`, { method: 'POST', body: { status } }),
    // The design step is the project's too.
    onSuccess: () =>
      Promise.all([afterChange(qc)(), qc.invalidateQueries({ queryKey: ['projects'] })]),
  });
}
