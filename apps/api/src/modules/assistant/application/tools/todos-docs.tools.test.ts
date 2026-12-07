import { describe, expect, it } from 'vitest';
import type {
  DocFileDto,
  FolderDto,
  ReminderRunResultDto,
  TodoDto,
  TodoListDto,
} from '@vastu/contracts';
import type { DocsPublicContract } from '@/modules/docs/docs.public.js';
import type { RemindersPublicContract } from '@/modules/reminders/reminders.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerTodosAndDocsTools } from './todos-docs.tools.js';

const DESIGNER_MEMBER: AiActor = { id: 'u_des_1', role: 'DESIGNER', isLead: false };
const DESIGNER_OUTSIDER: AiActor = { id: 'u_des_2', role: 'DESIGNER', isLead: false };
const ADMIN_USER: AiActor = { id: 'u_admin', role: 'ADMIN', isLead: true };

const SAMPLE_TODO: TodoDto = {
  id: 'todo_1',
  projectId: 'proj_1',
  listId: 'list_1',
  title: 'Check site electrical points',
  notes: null,
  images: [],
  assignees: [{ id: DESIGNER_MEMBER.id, name: 'Priya' }],
  notifyOnDone: [],
  dueOn: '2026-12-10',
  isOverdue: false,
  completed: null,
  createdBy: { id: DESIGNER_MEMBER.id, name: 'Priya' },
  commentCount: 0,
  files: [],
  system: null,
  siteRequirement: false,
  extraTeam: null,
  charge: null,
  canDelete: true,
  createdAt: '2026-12-04T09:00:00.000Z',
};

describe('To-dos, Reminders & Docs tools', () => {
  it('enforces project membership on todos/docs, gates deletes & CLIENT doc sharing with WRITE_APPROVAL, and restricts reminders_run to ADMIN', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    let deletedTodos = 0;
    let deletedFiles = 0;
    let reminderRuns = 0;

    const fakeTodos = {
      listLists: async (actor, projectId) => {
        if (projectId !== 'proj_1' || (actor.role !== 'ADMIN' && actor.id !== DESIGNER_MEMBER.id)) {
          throw AppError.notFound('Project not found.');
        }
        return [
          {
            id: 'list_1',
            projectId: 'proj_1',
            name: 'Follow-ups',
            archived: false,
            openCount: 1,
            doneCount: 0,
            createdAt: '2026-12-01T00:00:00.000Z',
          } satisfies TodoListDto,
        ];
      },
      createTodo: async (_actor, listId, body) => ({
        ...SAMPLE_TODO,
        listId,
        title: body.title,
        dueOn: body.dueOn ?? null,
      }),
      completeTodo: async (_actor, todoId) => ({
        ...SAMPLE_TODO,
        id: todoId,
        completed: {
          by: { id: DESIGNER_MEMBER.id, name: 'Priya' },
          at: '2026-12-04T10:00:00.000Z',
        },
      }),
      deleteTodo: async () => {
        deletedTodos += 1;
      },
    } as Partial<TodosPublicContract> as TodosPublicContract;

    const fakeDocs = {
      listFolders: async (actor, projectId) => {
        if (projectId !== 'proj_1' || (actor.role !== 'ADMIN' && actor.id !== DESIGNER_MEMBER.id)) {
          throw AppError.notFound('Project not found.');
        }
        return [
          {
            id: 'fld_1',
            projectId: 'proj_1',
            parentId: null,
            name: 'Drawings',
            tag: null,
            restricted: false,
            fileCount: 0,
            createdAt: '2026-12-01T00:00:00.000Z',
          } satisfies FolderDto,
        ];
      },
      listFiles: async () => [] as DocFileDto[],
      saveFromPhotos: async (_actor, projectId, body) =>
        body.items.map((item, idx) => ({
          created: true,
          file: {
            id: `file_${idx + 1}`,
            projectId,
            folderId: body.folderId ?? null,
            name: item.name ?? 'Site photo',
            originalName: 'photo.jpg',
            kind: 'IMAGE',
            format: 'jpg',
            bytes: 12000,
            fromTodo: false,
            visibility: body.visibility,
            uploadedBy: { id: DESIGNER_MEMBER.id, name: 'Priya' },
            url: 'https://cdn.example/photo.jpg',
            thumbUrl: null,
            previewUrl: null,
            downloadUrl: 'https://cdn.example/photo.jpg',
            canDelete: true,
            createdAt: '2026-12-04T10:00:00.000Z',
          } satisfies DocFileDto,
        })),
      deleteFile: async () => {
        deletedFiles += 1;
      },
    } as Partial<DocsPublicContract> as DocsPublicContract;

    const fakeReminders: RemindersPublicContract = {
      run: async () => {
        reminderRuns += 1;
        return {
          unseen: 1,
          noAction: 0,
          stagnant: 2,
          todoOverdue: 1,
          complaintOverdue: 0,
          opsOverdue: 0,
          followUpDue: 0,
        } satisfies ReminderRunResultDto;
      },
    };

    registerTodosAndDocsTools(registry, {
      todos: fakeTodos,
      docs: fakeDocs,
      reminders: fakeReminders,
    });

    // Outsider designer cannot create a to-do on proj_1 (404)
    const outsiderTodo = await registry.executeCall(
      {
        actor: DESIGNER_OUTSIDER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      {
        id: 'tc1',
        name: 'todos_create',
        rawArguments: JSON.stringify({ projectId: 'proj_1', title: 'Intrude' }),
      },
    );
    expect(outsiderTodo.action.status).toBe('FAILED');
    expect(outsiderTodo.action.errorCode).toBe('NOT_FOUND');

    // Member designer creates and completes a to-do on proj_1
    const created = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      {
        id: 'tc2',
        name: 'todos_create',
        rawArguments: JSON.stringify({
          projectId: 'proj_1',
          title: 'Confirm laminate shade',
          dueOn: '2026-12-12',
        }),
      },
    );
    expect(created.action.status).toBe('SUCCEEDED');

    const completed = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 2,
        idempotencyKey: 'r1:0:2',
      },
      {
        id: 'tc3',
        name: 'todos_update',
        rawArguments: JSON.stringify({ todoId: 'todo_1', action: 'COMPLETE' }),
      },
    );
    expect(completed.action.status).toBe('SUCCEEDED');

    // Deleting a to-do queues WRITE_APPROVAL
    const delTodo = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 3,
        idempotencyKey: 'r1:0:3',
      },
      { id: 'tc4', name: 'todos_delete', rawArguments: JSON.stringify({ todoId: 'todo_1' }) },
    );
    expect(delTodo.action.status).toBe('PENDING_APPROVAL');
    expect(deletedTodos).toBe(0);

    // Attaching existing photo to TEAM docs runs immediately; CLIENT visibility queues WRITE_APPROVAL
    const teamDoc = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 0,
        idempotencyKey: 'r1:1:0',
      },
      {
        id: 'tc5',
        name: 'docs_attach_uploaded',
        rawArguments: JSON.stringify({
          projectId: 'proj_1',
          mode: 'FROM_PROJECT_PHOTO',
          publicId: 'vaastu/projects/proj_1/img1',
          folderId: 'fld_1',
          visibility: 'TEAM',
        }),
      },
    );
    expect(teamDoc.action.status).toBe('SUCCEEDED');

    const clientDoc = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 1,
        idempotencyKey: 'r1:1:1',
      },
      {
        id: 'tc6',
        name: 'docs_attach_uploaded',
        rawArguments: JSON.stringify({
          projectId: 'proj_1',
          mode: 'FROM_PROJECT_PHOTO',
          publicId: 'vaastu/projects/proj_1/img1',
          visibility: 'CLIENT',
        }),
      },
    );
    expect(clientDoc.action.status).toBe('PENDING_APPROVAL');

    // Deleting a doc file queues WRITE_APPROVAL
    const delDoc = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 2,
        idempotencyKey: 'r1:1:2',
      },
      { id: 'tc7', name: 'docs_delete_file', rawArguments: JSON.stringify({ fileId: 'file_1' }) },
    );
    expect(delDoc.action.status).toBe('PENDING_APPROVAL');
    expect(deletedFiles).toBe(0);

    // reminders_run is forbidden for non-Admin and succeeds for Admin
    const designerReminders = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 3,
        idempotencyKey: 'r1:1:3',
      },
      { id: 'tc8', name: 'reminders_run', rawArguments: '{}' },
    );
    expect(designerReminders.action.status).toBe('FAILED');
    expect(reminderRuns).toBe(0);

    const adminReminders = await registry.executeCall(
      {
        actor: ADMIN_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 4,
        idempotencyKey: 'r1:1:4',
      },
      { id: 'tc9', name: 'reminders_run', rawArguments: '{}' },
    );
    expect(adminReminders.action.status).toBe('SUCCEEDED');
    expect(reminderRuns).toBe(1);
  });
});
