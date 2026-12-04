import { POST_VISIBILITIES, postVisibilitySchema, todoDueSchema } from '@vastu/contracts';
import { z } from 'zod';
import type { DocsPublicContract } from '@/modules/docs/docs.public.js';
import type { RemindersPublicContract } from '@/modules/reminders/reminders.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export function registerTodosAndDocsTools(
  registry: ToolRegistry,
  deps: {
    todos: TodosPublicContract;
    docs: DocsPublicContract;
    reminders: RemindersPublicContract;
  },
): void {
  registry.register({
    name: 'todos_list_mine',
    description: 'List open/done to-do assignments for the caller (or all projects when Admin).',
    section: 'todos',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['open', 'done', 'all'] },
        scope: { type: 'string', enum: ['mine', 'all'] },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        status: z.enum(['open', 'done', 'all']).default('open'),
        scope: z.enum(['mine', 'all']).default('mine'),
      })
      .strict(),
    execute: async (args, ctx) => {
      const items = await deps.todos.listMyTodos(ctx.actor, args);
      return {
        summary: `Listed ${items.length} to-do assignment(s)`,
        data: { items, total: items.length },
        verifiedRefs: items.map((t) => ({
          kind: 'TODO' as const,
          id: t.projectId,
          subId: t.id,
          label: t.title,
        })),
      };
    },
  });

  registry.register({
    name: 'todos_list_project',
    description: 'List to-do lists and items on an authorized project.',
    section: 'todos',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        status: { type: 'string', enum: ['open', 'done', 'all'] },
        listId: { type: 'string' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        status: z.enum(['open', 'done', 'all']).default('open'),
        listId: z.string().min(1).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const [lists, todos] = await Promise.all([
        deps.todos.listLists(ctx.actor, args.projectId, false),
        deps.todos.listTodos(ctx.actor, args.projectId, {
          status: args.status,
          ...(args.listId ? { listId: args.listId } : {}),
        }),
      ]);
      return {
        summary: `Loaded ${todos.length} to-do(s) across ${lists.length} list(s)`,
        data: { lists, items: todos },
        verifiedRefs: todos.map((t) => ({
          kind: 'TODO' as const,
          id: t.projectId,
          subId: t.id,
          label: t.title,
        })),
      };
    },
  });

  registry.register({
    name: 'todos_create',
    description:
      'Create a project to-do item (automatically picks or creates a Follow-ups list when listId is omitted).',
    section: 'todos',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        listId: { type: 'string' },
        listName: { type: 'string' },
        title: { type: 'string' },
        notes: { type: 'string' },
        assigneeIds: { type: 'array', items: { type: 'string' } },
        dueOn: { type: 'string', description: 'YYYY-MM-DD' },
      },
      required: ['projectId', 'title'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        listId: z.string().min(1).optional(),
        listName: z.string().trim().min(1).max(120).optional(),
        title: z.string().trim().min(1).max(200),
        notes: z.string().trim().min(1).max(5000).optional(),
        assigneeIds: z.array(z.string().min(1)).max(20).default([]),
        dueOn: todoDueSchema.optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      let targetListId = args.listId;
      if (!targetListId) {
        const existing = await deps.todos.listLists(ctx.actor, args.projectId, false);
        const match = args.listName
          ? existing.find((l) => l.name.toLowerCase() === args.listName!.toLowerCase())
          : existing[0];
        if (match) {
          targetListId = match.id;
        } else {
          const createdList = await deps.todos.createList(ctx.actor, args.projectId, {
            name: args.listName ?? 'Follow-ups',
          });
          targetListId = createdList.id;
        }
      }

      const todo = await deps.todos.createTodo(
        ctx.actor,
        targetListId,
        {
          title: args.title,
          ...(args.notes ? { notes: args.notes } : {}),
          images: [],
          assigneeIds: args.assigneeIds,
          notifyOnDoneIds: [],
          ...(args.dueOn ? { dueOn: args.dueOn } : {}),
        },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Created to-do "${todo.title}"`,
        data: todo,
        targetRef: { kind: 'TODO', id: todo.projectId, subId: todo.id, label: todo.title },
      };
    },
  });

  registry.register({
    name: 'todos_update',
    description: 'Update, complete, or reopen an authorized project to-do.',
    section: 'todos',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        todoId: { type: 'string' },
        action: { type: 'string', enum: ['EDIT', 'COMPLETE', 'REOPEN'] },
        title: { type: 'string' },
        notes: { type: ['string', 'null'] },
        assigneeIds: { type: 'array', items: { type: 'string' } },
        dueOn: { type: ['string', 'null'], description: 'YYYY-MM-DD or null' },
      },
      required: ['todoId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        todoId: z.string().min(1),
        action: z.enum(['EDIT', 'COMPLETE', 'REOPEN']).default('EDIT'),
        title: z.string().trim().min(1).max(200).optional(),
        notes: z.string().trim().min(1).max(5000).nullable().optional(),
        assigneeIds: z.array(z.string().min(1)).max(20).optional(),
        dueOn: todoDueSchema.nullable().optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      if (args.action === 'COMPLETE') {
        const todo = await deps.todos.completeTodo(ctx.actor, args.todoId);
        return {
          summary: `Completed to-do "${todo.title}"`,
          data: todo,
          targetRef: { kind: 'TODO', id: todo.projectId, subId: todo.id, label: todo.title },
        };
      }
      if (args.action === 'REOPEN') {
        const todo = await deps.todos.reopenTodo(ctx.actor, args.todoId);
        return {
          summary: `Reopened to-do "${todo.title}"`,
          data: todo,
          targetRef: { kind: 'TODO', id: todo.projectId, subId: todo.id, label: todo.title },
        };
      }
      const todo = await deps.todos.updateTodo(ctx.actor, args.todoId, {
        ...(args.title !== undefined ? { title: args.title } : {}),
        ...(args.notes !== undefined ? { notes: args.notes } : {}),
        ...(args.assigneeIds !== undefined ? { assigneeIds: args.assigneeIds } : {}),
        ...(args.dueOn !== undefined ? { dueOn: args.dueOn } : {}),
      });
      return {
        summary: `Updated to-do "${todo.title}"`,
        data: todo,
        targetRef: { kind: 'TODO', id: todo.projectId, subId: todo.id, label: todo.title },
      };
    },
  });

  registry.register({
    name: 'todos_delete',
    description: 'Delete a project to-do item (requires user approval).',
    section: 'todos',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) => `Delete to-do ${args.todoId}`,
    parameters: {
      type: 'object',
      properties: {
        todoId: { type: 'string' },
      },
      required: ['todoId'],
      additionalProperties: false,
    },
    schema: z.object({ todoId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      await deps.todos.deleteTodo(ctx.actor, args.todoId);
      return {
        summary: `Deleted to-do ${args.todoId}`,
        data: { todoId: args.todoId, deleted: true },
      };
    },
  });

  registry.register({
    name: 'docs_list',
    description: 'List document folders and files on an authorized project.',
    section: 'projects',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        folderId: { type: 'string' },
        search: { type: 'string' },
        sharedOnly: { type: 'boolean' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        folderId: z.string().min(1).optional(),
        search: z.string().trim().min(1).max(100).optional(),
        sharedOnly: z.boolean().optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const [folders, files] = await Promise.all([
        deps.docs.listFolders(ctx.actor, args.projectId),
        deps.docs.listFiles(ctx.actor, args.projectId, {
          ...(args.folderId ? { folderId: args.folderId } : {}),
          ...(args.search ? { search: args.search } : {}),
          ...(args.sharedOnly !== undefined ? { shared: args.sharedOnly } : {}),
        }),
      ]);
      return {
        summary: `Listed ${folders.length} folder(s) and ${files.length} document(s)`,
        data: { folders, files },
        verifiedRefs: files.map((f) => ({
          kind: 'DOC' as const,
          id: args.projectId,
          subId: f.id,
          label: f.name,
        })),
      };
    },
  });

  registry.register({
    name: 'docs_create_folder',
    description: 'Create a document folder inside an authorized project.',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string' },
        parentId: { type: 'string' },
      },
      required: ['projectId', 'name'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        name: z.string().trim().min(1).max(80),
        parentId: z.string().min(1).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const folder = await deps.docs.createFolder(ctx.actor, args.projectId, {
        name: args.name,
        ...(args.parentId ? { parentId: args.parentId } : {}),
      });
      return {
        summary: `Created folder "${folder.name}"`,
        data: folder,
        targetRef: { kind: 'DOC', id: args.projectId, subId: folder.id, label: folder.name },
      };
    },
  });

  registry.register({
    name: 'docs_attach_uploaded',
    description:
      'Attach an already-uploaded storage file (UPLOADED_FILE) or an existing project post/to-do photo (FROM_PROJECT_PHOTO) into Project Docs. CLIENT visibility requires approval.',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: (args) => (args.visibility === 'CLIENT' ? 'WRITE_APPROVAL' : 'WRITE_STANDARD'),
    preview: (args) =>
      `Share document "${args.name ?? args.originalName ?? args.publicId}" with customer on project ${args.projectId}`,
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        mode: { type: 'string', enum: ['UPLOADED_FILE', 'FROM_PROJECT_PHOTO'] },
        publicId: { type: 'string' },
        name: { type: 'string' },
        originalName: { type: 'string' },
        format: { type: 'string' },
        bytes: { type: 'number' },
        resourceType: { type: 'string', enum: ['image', 'raw'] },
        folderId: { type: 'string' },
        visibility: { type: 'string', enum: [...POST_VISIBILITIES] },
      },
      required: ['projectId', 'mode', 'publicId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        mode: z.enum(['UPLOADED_FILE', 'FROM_PROJECT_PHOTO']),
        publicId: z.string().min(1).max(300),
        name: z.string().trim().min(1).max(200).optional(),
        originalName: z.string().trim().min(1).max(200).optional(),
        format: z.string().trim().toLowerCase().min(1).max(10).optional(),
        bytes: z.number().int().positive().optional(),
        resourceType: z.enum(['image', 'raw']).optional(),
        folderId: z.string().min(1).optional(),
        visibility: postVisibilitySchema.default('TEAM'),
      })
      .strict(),
    execute: async (args, ctx) => {
      if (args.mode === 'FROM_PROJECT_PHOTO') {
        const res = await deps.docs.saveFromPhotos(ctx.actor, args.projectId, {
          items: [{ publicId: args.publicId, ...(args.name ? { name: args.name } : {}) }],
          ...(args.folderId ? { folderId: args.folderId } : {}),
          visibility: args.visibility,
        });
        const first = res[0]!;
        return {
          summary: `Saved "${first.file.name}" to project Docs (${first.file.visibility})`,
          data: first,
          targetRef: {
            kind: 'DOC',
            id: args.projectId,
            subId: first.file.id,
            label: first.file.name,
          },
        };
      }
      if (!args.format || !args.originalName || !args.bytes) {
        throw new Error('format, originalName, and bytes are required for UPLOADED_FILE');
      }
      const file = await deps.docs.registerFile(ctx.actor, args.projectId, {
        publicId: args.publicId,
        format: args.format,
        originalName: args.originalName,
        bytes: args.bytes,
        ...(args.resourceType ? { resourceType: args.resourceType } : {}),
        ...(args.name ? { name: args.name } : {}),
        ...(args.folderId ? { folderId: args.folderId } : {}),
        visibility: args.visibility,
      });
      return {
        summary: `Attached "${file.name}" to project Docs (${file.visibility})`,
        data: file,
        targetRef: { kind: 'DOC', id: args.projectId, subId: file.id, label: file.name },
      };
    },
  });

  registry.register({
    name: 'docs_delete_file',
    description: 'Delete a document file from Project Docs (requires user approval).',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) => `Delete document file ${args.fileId}`,
    parameters: {
      type: 'object',
      properties: {
        fileId: { type: 'string' },
      },
      required: ['fileId'],
      additionalProperties: false,
    },
    schema: z.object({ fileId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      await deps.docs.deleteFile(ctx.actor, args.fileId);
      return {
        summary: `Deleted document file ${args.fileId}`,
        data: { fileId: args.fileId, deleted: true },
      };
    },
  });

  registry.register({
    name: 'reminders_run',
    description:
      'Run the idempotent CRM reminder sweep now (overdue proposals, stuck leads, overdue to-dos, open complaints, late ops stages). Admin only.',
    section: null,
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    actorGuard: (actor) => actor.role === 'ADMIN',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    schema: z.object({}).strict(),
    execute: async () => {
      const res = await deps.reminders.run();
      return {
        summary: 'Executed CRM reminder rules',
        data: res,
      };
    },
  });
}
