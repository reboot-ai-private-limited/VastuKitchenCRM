import type {
  AddMeasurementBodyDto,
  CreateTodoBodyDto,
  CreateTodoCommentBodyDto,
  MyTodoDto,
  ProjectActivityDto,
  TodoCommentDto,
  TodoDto,
  TodoListDto,
  UpdateTodoBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

export const listMyTodos = (
  status: 'open' | 'done' | 'all' = 'open',
  scope?: 'mine' | 'all',
  signal?: AbortSignal,
) =>
  request<MyTodoDto[]>(
    'GET',
    `/todos/mine?status=${status}${scope === 'all' ? '&scope=all' : ''}`,
    undefined,
    { signal },
  );

export const listProjectTodoLists = (projectId: string, signal?: AbortSignal) =>
  request<TodoListDto[]>('GET', `/projects/${encodeURIComponent(projectId)}/todo-lists`, undefined, {
    signal,
  });

export const createTodoList = (projectId: string, name: string) =>
  request<TodoListDto>('POST', `/projects/${encodeURIComponent(projectId)}/todo-lists`, { name });

export const createTodo = (listId: string, body: Partial<CreateTodoBodyDto> & { title: string }) =>
  request<TodoDto>('POST', `/todo-lists/${encodeURIComponent(listId)}/todos`, body);

export const updateTodo = (todoId: string, body: UpdateTodoBodyDto) =>
  request<TodoDto>('PATCH', `/todos/${encodeURIComponent(todoId)}`, body);

export const deleteTodo = (todoId: string) =>
  request<unknown>('DELETE', `/todos/${encodeURIComponent(todoId)}`);

export const getTodo = (todoId: string, signal?: AbortSignal) =>
  request<TodoDto>('GET', `/todos/${encodeURIComponent(todoId)}`, undefined, { signal });

export const completeTodo = (todoId: string) =>
  request<TodoDto>('POST', `/todos/${encodeURIComponent(todoId)}/complete`, {});

export const reopenTodo = (todoId: string) =>
  request<TodoDto>('POST', `/todos/${encodeURIComponent(todoId)}/reopen`, {});

/** `start` = Start anyway, `skip` = Not needed, `clear` = go ahead with money still due. */
export const overrideTodo = (todoId: string, action: 'start' | 'skip' | 'clear', reason: string) =>
  request<TodoDto>('POST', `/todos/${encodeURIComponent(todoId)}/${action}`, { reason });

/** A one-time signed ticket for a file on a to-do. */
export const signTodoFile = (projectId: string) =>
  request<UploadTicketDto>(
    'POST',
    `/projects/${encodeURIComponent(projectId)}/todo-files/sign`,
    {},
  );

export const listTodoComments =(todoId: string, signal?: AbortSignal) =>
  request<TodoCommentDto[]>('GET', `/todos/${encodeURIComponent(todoId)}/comments`, undefined, { signal });

/** The to-do's own history (assigned, dates, files, done…), oldest first. */
export const listTodoHistory = (todoId: string, signal?: AbortSignal) =>
  request<ProjectActivityDto[]>('GET', `/todos/${encodeURIComponent(todoId)}/history`, undefined, {
    signal,
  });

export const addTodoComment = (todoId: string, body: CreateTodoCommentBodyDto) =>
  request<TodoCommentDto>('POST', `/todos/${encodeURIComponent(todoId)}/comments`, body);

export const deleteTodoComment = (todoId: string, commentId: string) =>
  request<unknown>(
    'DELETE',
    `/todos/${encodeURIComponent(todoId)}/comments/${encodeURIComponent(commentId)}`,
  );

export const setTodoStatus = (todoId: string, status: string) =>
  request<TodoDto>('POST', `/todos/${encodeURIComponent(todoId)}/status`, { status });

/** The Measurement to-do's measurements. Marking one Final does not finish the to-do. */
export const addMeasurement = (todoId: string, body: AddMeasurementBodyDto) =>
  request<TodoDto>('POST', `/todos/${encodeURIComponent(todoId)}/measurements`, body);

export const removeMeasurement = (todoId: string, measurementId: string) =>
  request<TodoDto>(
    'DELETE',
    `/todos/${encodeURIComponent(todoId)}/measurements/${encodeURIComponent(measurementId)}`,
  );

export const setMeasurementFinal = (todoId: string, measurementId: string, final: boolean) =>
  request<TodoDto>(
    'PUT',
    `/todos/${encodeURIComponent(todoId)}/measurements/${encodeURIComponent(measurementId)}/final`,
    { final },
  );
