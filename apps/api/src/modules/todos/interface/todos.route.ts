import { staffSection } from '@/shared/access/permissions.js';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  createTodoBodySchema,
  createTodoCommentBodySchema,
  createTodoListBodySchema,
  listTodoListsQuerySchema,
  listTodosQuerySchema,
  myTodoSchema,
  myTodosQuerySchema,
  projectActivitySchema,
  todoCommentParamsSchema,
  todoCandidateSchema,
  todoCommentSchema,
  todoIdParamsSchema,
  todoListParamsSchema,
  todoListSchema,
  todoMasterSchema,
  masterQuerySchema,
  projectTypeSchema,
  projectTypeParamsSchema,
  createProjectTypeBodySchema,
  updateProjectTypeBodySchema,
  todoOverrideBodySchema,
  todoStatusBodySchema,
  addMeasurementBodySchema,
  setMeasurementFinalBodySchema,
  measurementParamsSchema,
  leadMeasurementSchema,
  todoProjectParamsSchema,
  todoSchema,
  updateTodoBodySchema,
  updateTodoListBodySchema,
} from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['To-dos'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const notFound = errorResponse(
  'Not found (also returned when you are not on the project: to-dos are team-only)',
);

const doc = (
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  summary: string,
  request: Record<string, unknown> | undefined,
  responses: Record<string | number, unknown>,
  description?: string,
) =>
  openApiRegistry.registerPath({
    method,
    path,
    tags: TAG,
    security,
    summary,
    ...(description ? { description } : {}),
    ...(request ? { request } : {}),
    responses,
  } as never);

const project = { params: todoProjectParamsSchema };
const list = { params: todoListParamsSchema };
const todo = { params: todoIdParamsSchema };

doc(
  'get',
  '/api/projects/{projectId}/todo-lists',
  'To-do lists with "3/8 completed" counts',
  { ...project, query: listTodoListsQuerySchema },
  { 200: okResponse('Lists', z.array(todoListSchema)), 404: notFound },
  'Archived lists are left out unless `archived=true`.',
);
doc(
  'post',
  '/api/projects/{projectId}/todo-lists',
  'Add a to-do list',
  { ...project, body: json(createTodoListBodySchema) },
  { 201: okResponse('Created', todoListSchema), 404: notFound },
);
doc(
  'patch',
  '/api/todo-lists/{listId}',
  'Rename or archive a list',
  { ...list, body: json(updateTodoListBodySchema) },
  { 200: okResponse('Updated', todoListSchema), 404: notFound },
);
doc(
  'get',
  '/api/projects/{projectId}/todos',
  'To-dos of a project (`status` open/done/all, `listId`, `assignee` = me or a user id)',
  { ...project, query: listTodosQuerySchema },
  { 200: okResponse('To-dos, grouped by list order', z.array(todoSchema)), 404: notFound },
);
doc(
  'post',
  '/api/todo-lists/{listId}/todos',
  'Add a to-do',
  { ...list, body: json(createTodoBodySchema) },
  {
    201: okResponse('Created', todoSchema),
    400: errorResponse('Assignees must be on the project; photos must come from this project'),
    409: errorResponse('List is archived'),
    404: notFound,
  },
  'Assignees and the "notify when done" people must be active members of the project (or an Admin), so nobody gets an alert they cannot open. Assignees are told. The creator is always told on completion. `dueOn` is a plain date (`YYYY-MM-DD`) in the business timezone.',
);
doc(
  'get',
  '/api/todos/mine',
  'My assignments: everything assigned to me, across projects, most urgent first',
  { query: myTodosQuerySchema },
  { 200: okResponse('To-dos with their project, list and bucket', z.array(myTodoSchema)) },
  '`bucket` is OVERDUE, TODAY, UPCOMING or NO_DATE (completed items are NO_DATE). Projects I can no longer open are left out.',
);
doc('get', '/api/todos/{todoId}', 'One to-do', todo, {
  200: okResponse('The to-do', todoSchema),
  404: notFound,
});
doc(
  'patch',
  '/api/todos/{todoId}',
  'Edit: title, notes, photos, assignees, notify-when-done, due date, or move to another list',
  { ...todo, body: json(updateTodoBodySchema) },
  {
    200: okResponse('Updated', todoSchema),
    400: errorResponse('Not a member / not a list of this project'),
    404: notFound,
  },
  'New assignees are told. A changed due date tells the assignees. `null` clears notes or the due date. Both changes appear on the project timeline.',
);
doc(
  'post',
  '/api/todos/{todoId}/complete',
  'Mark completed',
  todo,
  { 200: okResponse('Completed', todoSchema), 404: notFound },
  'Tells the creator and everyone on the "notify when done" list, except you. Completing a completed to-do changes and announces nothing.',
);
doc('post', '/api/todos/{todoId}/reopen', 'Mark open again', todo, {
  200: okResponse('Reopened', todoSchema),
  404: notFound,
});
doc('delete', '/api/todos/{todoId}', 'Delete a to-do (its creator, or Admin)', todo, {
  200: okResponse('Deleted', z.object({})),
  403: errorResponse('Not yours'),
  404: notFound,
});
doc(
  'get',
  '/api/todos/{todoId}/history',
  "The to-do's history, oldest first",
  todo,
  { 200: okResponse('History', z.array(projectActivitySchema)), 404: notFound },
  'Every change to this to-do (created, assigned, due date moved and why, files added, done, reopened, started early, not needed, cleared) as the same lines the project chat shows. Payment to-dos keep theirs here only. Merge with the comments by `at` for one chat-style stream.',
);
doc(
  'get',
  '/api/todos/{todoId}/candidates',
  "People of the to-do's department who are not on the project yet",
  todo,
  { 200: okResponse('Who can be added', z.array(todoCandidateSchema)), 404: notFound },
  'Choosing one as an assignee puts them on the project team. Empty unless you are an Admin, the department head or the project lead for that department.',
);
doc('get', '/api/todos/{todoId}/comments', 'The discussion, oldest first', todo, {
  200: okResponse('Comments', z.array(todoCommentSchema)),
  404: notFound,
});
doc(
  'post',
  '/api/todos/{todoId}/comments',
  'Comment',
  { ...todo, body: json(createTodoCommentBodySchema) },
  { 201: okResponse('Added', todoCommentSchema), 404: notFound },
  'Tells the assignees, the creator and earlier commenters, except you.',
);
doc(
  'delete',
  '/api/todos/{todoId}/comments/{commentId}',
  'Delete a comment (its author, or Admin)',
  { params: todoCommentParamsSchema },
  { 200: okResponse('Deleted', z.object({})), 403: errorResponse('Not yours') },
);

doc('get', '/api/todo-master', 'A project type\'s master list of locked to-dos (Admin). `typeId` defaults to the original', { query: masterQuerySchema }, {
  200: okResponse('Master list', todoMasterSchema),
});
doc('get', '/api/project-types', 'The project types (kitchen, wardrobe …), each with its own master list', undefined, {
  200: okResponse('Types', z.array(projectTypeSchema)),
});
doc('post', '/api/project-types', 'Add a project type, copying another one\'s list (Admin)', { body: json(createProjectTypeBodySchema) }, {
  200: okResponse('The type', projectTypeSchema),
});
doc('patch', '/api/project-types/{typeId}', 'Rename, link to lead interests, or archive a type (Admin)', { params: projectTypeParamsSchema, body: json(updateProjectTypeBodySchema) }, {
  200: okResponse('The type', projectTypeSchema),
});
doc(
  'put',
  '/api/todo-master',
  'Save the master list (Admin). Projects that already have to-dos keep them',
  { query: masterQuerySchema, body: json(todoMasterSchema) },
  { 200: okResponse('Saved', todoMasterSchema), 400: errorResponse('Loop or unknown to-do') },
);
doc(
  'post',
  '/api/projects/{projectId}/todos/from-master',
  'Add the master to-dos to a project (Admin)',
  project,
  { 200: okResponse('Added', z.object({})), 404: notFound },
);
doc(
  'post',
  '/api/projects/{projectId}/todo-files/sign',
  'Upload ticket for a to-do file',
  project,
  {
    200: okResponse('Ticket', z.object({})),
    404: notFound,
  },
);
for (const [path, summary] of [
  ['start', 'Start anyway (Admin)'],
  ['skip', 'Not needed (Admin)'],
] as const) {
  doc(
    'post',
    `/api/todos/{todoId}/${path}`,
    summary,
    { ...todo, body: json(todoOverrideBodySchema) },
    { 200: okResponse('Updated', todoSchema), 404: notFound },
  );
}

doc('get', '/api/todos/{todoId}/lead-measurements', 'Measurements taken while the project was a lead', todo, {
  200: okResponse('Lead measurements', z.array(leadMeasurementSchema)),
  404: notFound,
});
doc(
  'post',
  '/api/todos/{todoId}/measurements',
  'Add a preliminary measurement to the Measurement to-do',
  { ...todo, body: json(addMeasurementBodySchema) },
  { 200: okResponse('Updated', todoSchema), 403: errorResponse('Not the measurement team or assigned'), 404: notFound },
);
doc(
  'put',
  '/api/todos/{todoId}/measurements/{measurementId}/final',
  'Mark or unmark the final measurement; marking it completes the to-do',
  { params: measurementParamsSchema, body: json(setMeasurementFinalBodySchema) },
  { 200: okResponse('Updated', todoSchema), 403: errorResponse('Not the team lead or assigned'), 404: notFound },
);
doc(
  'delete',
  '/api/todos/{todoId}/measurements/{measurementId}',
  'Remove a preliminary measurement',
  { params: measurementParamsSchema },
  { 200: okResponse('Updated', todoSchema), 409: errorResponse('It is the final one'), 404: notFound },
);

export interface TodosControllers {
  leadMeasurements: RequestHandler;
  addMeasurement: RequestHandler;
  setMeasurementFinal: RequestHandler;
  removeMeasurement: RequestHandler;
  status: RequestHandler;
  listLists: RequestHandler;
  createList: RequestHandler;
  updateList: RequestHandler;
  listTodos: RequestHandler;
  createTodo: RequestHandler;
  mine: RequestHandler;
  getTodo: RequestHandler;
  history: RequestHandler;
  candidates: RequestHandler;
  updateTodo: RequestHandler;
  complete: RequestHandler;
  reopen: RequestHandler;
  deleteTodo: RequestHandler;
  listComments: RequestHandler;
  createComment: RequestHandler;
  deleteComment: RequestHandler;
  getMaster: RequestHandler;
  listTypes: RequestHandler;
  createType: RequestHandler;
  updateType: RequestHandler;
  saveMaster: RequestHandler;
  addMaster: RequestHandler;
  start: RequestHandler;
  skip: RequestHandler;
  signFile: RequestHandler;
  adopt: RequestHandler;
  clear: RequestHandler;
}

/**
 * Mounted at the ROOT of `/api` (the paths below are complete). Because of that, authentication is
 * applied PER ROUTE and never with `router.use(authenticate)`: a router-level guard would also catch
 * every request that merely passes through this router on its way elsewhere (the public proposal
 * links, the Swagger docs) and reject them with 401. Who may do what to WHICH project is decided by
 * membership inside the use cases; there is no role gate.
 */
export function buildTodosRouter(c: TodosControllers): Router {
  const router = Router();

  router.get(
    '/projects/:projectId/todo-lists',
    authenticate, staffSection('todos'),
    validate({ params: todoProjectParamsSchema, query: listTodoListsQuerySchema }),
    c.listLists,
  );
  router.post(
    '/projects/:projectId/todo-lists',
    authenticate, staffSection('todos'),
    validate({ params: todoProjectParamsSchema, body: createTodoListBodySchema }),
    c.createList,
  );
  router.patch(
    '/todo-lists/:listId',
    authenticate, staffSection('todos'),
    validate({ params: todoListParamsSchema, body: updateTodoListBodySchema }),
    c.updateList,
  );
  router.get(
    '/projects/:projectId/todos',
    authenticate, staffSection('todos'),
    validate({ params: todoProjectParamsSchema, query: listTodosQuerySchema }),
    c.listTodos,
  );
  router.post(
    '/todo-lists/:listId/todos',
    authenticate, staffSection('todos'),
    validate({ params: todoListParamsSchema, body: createTodoBodySchema }),
    c.createTodo,
  );

  // Fixed path first, so "mine" is never read as a :todoId.
  router.get('/todos/mine', authenticate, staffSection('todos'), validate({ query: myTodosQuerySchema }), c.mine);
  router.get('/todos/:todoId', authenticate, staffSection('todos'), validate({ params: todoIdParamsSchema }), c.getTodo);
  router.get(
    '/todos/:todoId/candidates',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema }),
    c.candidates,
  );
  router.patch(
    '/todos/:todoId',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema, body: updateTodoBodySchema }),
    c.updateTodo,
  );
  router.post(
    '/todos/:todoId/complete',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema }),
    c.complete,
  );
  router.post(
    '/todos/:todoId/reopen',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema }),
    c.reopen,
  );
  router.delete(
    '/todos/:todoId',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema }),
    c.deleteTodo,
  );
  router.get(
    '/todos/:todoId/history',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema }),
    c.history,
  );
  router.get(
    '/todos/:todoId/comments',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema }),
    c.listComments,
  );
  router.post(
    '/todos/:todoId/comments',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema, body: createTodoCommentBodySchema }),
    c.createComment,
  );
  router.delete(
    '/todos/:todoId/comments/:commentId',
    authenticate, staffSection('todos'),
    validate({ params: todoCommentParamsSchema }),
    c.deleteComment,
  );

  router.get(
    '/todos/:todoId/lead-measurements',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema }),
    c.leadMeasurements,
  );
  router.post(
    '/todos/:todoId/measurements',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema, body: addMeasurementBodySchema }),
    c.addMeasurement,
  );
  router.put(
    '/todos/:todoId/measurements/:measurementId/final',
    authenticate, staffSection('todos'),
    validate({ params: measurementParamsSchema, body: setMeasurementFinalBodySchema }),
    c.setMeasurementFinal,
  );
  router.delete(
    '/todos/:todoId/measurements/:measurementId',
    authenticate, staffSection('todos'),
    validate({ params: measurementParamsSchema }),
    c.removeMeasurement,
  );
  router.get('/todo-master', authenticate, validate({ query: masterQuerySchema }), c.getMaster);
  router.put('/todo-master', authenticate, validate({ query: masterQuerySchema, body: todoMasterSchema }), c.saveMaster);
  router.get('/project-types', authenticate, c.listTypes);
  router.post('/project-types', authenticate, validate({ body: createProjectTypeBodySchema }), c.createType);
  router.patch(
    '/project-types/:typeId',
    authenticate,
    validate({ params: projectTypeParamsSchema, body: updateProjectTypeBodySchema }),
    c.updateType,
  );
  const projectParams = validate({ params: todoProjectParamsSchema });
  router.post('/projects/:projectId/todos/from-master', authenticate, staffSection('todos'), projectParams, c.addMaster);
  router.post('/projects/:projectId/todos/adopt', authenticate, staffSection('todos'), projectParams, c.adopt);
  router.post('/projects/:projectId/todo-files/sign', authenticate, staffSection('todos'), projectParams, c.signFile);
  router.post(
    '/todos/:todoId/status',
    authenticate, staffSection('todos'),
    validate({ params: todoIdParamsSchema, body: todoStatusBodySchema }),
    c.status,
  );
  for (const [path, handler] of [
    ['start', c.start],
    ['skip', c.skip],
    ['clear', c.clear],
  ] as const) {
    router.post(
      `/todos/:todoId/${path}`,
      authenticate, staffSection('todos'),
      validate({ params: todoIdParamsSchema, body: todoOverrideBodySchema }),
      handler,
    );
  }
  return router;
}
