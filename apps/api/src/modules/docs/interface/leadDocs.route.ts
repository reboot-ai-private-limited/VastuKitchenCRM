import { STAFF_ROLES } from '@vastu/contracts';
import { Router, type RequestHandler } from 'express';
import {
  addFromLeadBodySchema,
  createFolderBodySchema,
  docsProjectParamsSchema,
  fileIdParamsSchema,
  folderIdParamsSchema,
  listFilesQuerySchema,
  registerFileBodySchema,
  updateFileBodySchema,
  updateFolderBodySchema,
  type AddFromLeadBodyDto,
} from '@vastu/contracts';
import { staffSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { LeadFilesUseCases } from '../application/usecases/leadFiles.usecases.js';
import type { DocsControllers } from './docs.route.js';

/**
 * A lead's documents, with the project handlers (`:projectId` is the lead's id here), and linking
 * them into a project. Everyone who may open the lead reads; Admin and Sales add and organise.
 */
export function buildLeadDocsRouter(
  c: Omit<DocsControllers, 'saveFromPhotos' | 'getFile'>,
  fromLead: LeadFilesUseCases,
): Router {
  const router = Router();
  const fullLead = requireRole(...STAFF_ROLES.filter((role) => role !== 'MEASUREMENT' && role !== 'DESIGNER'));
  const see: RequestHandler[] = [authenticate, fullLead, staffSection('leads')];
  const write: RequestHandler[] = [...see, requireRole('ADMIN', 'SALES')];
  const owner = validate({ params: docsProjectParamsSchema });
  const base = '/leads/:projectId';

  router.post(`${base}/files/uploads/sign`, ...write, owner, c.sign);
  router.get(
    `${base}/files`,
    ...see,
    validate({ params: docsProjectParamsSchema, query: listFilesQuerySchema }),
    c.listFiles,
  );
  router.post(
    `${base}/files`,
    ...write,
    validate({ params: docsProjectParamsSchema, body: registerFileBodySchema }),
    c.registerFile,
  );
  router.get(`${base}/folders`, ...see, owner, c.listFolders);
  router.post(
    `${base}/folders`,
    ...write,
    validate({ params: docsProjectParamsSchema, body: createFolderBodySchema }),
    c.createFolder,
  );
  router.patch(
    '/lead-folders/:folderId',
    ...write,
    validate({ params: folderIdParamsSchema, body: updateFolderBodySchema }),
    c.updateFolder,
  );
  router.delete(
    '/lead-folders/:folderId',
    ...write,
    validate({ params: folderIdParamsSchema }),
    c.deleteFolder,
  );
  router.patch(
    '/lead-files/:fileId',
    ...write,
    validate({ params: fileIdParamsSchema, body: updateFileBodySchema }),
    c.updateFile,
  );
  router.delete(
    '/lead-files/:fileId',
    ...write,
    validate({ params: fileIdParamsSchema }),
    c.deleteFile,
  );

  const project = [authenticate, fullLead, staffSection('projects')];
  router.get(
    '/projects/:projectId/lead-files',
    ...project,
    owner,
    asyncHandler(async (req, res) =>
      sendSuccess(
        req,
        res,
        await fromLead.list(
          { id: req.user!.sub, role: req.user!.role, isLead: req.user!.isLead },
          String(req.params['projectId']),
        ),
      ),
    ),
  );
  router.post(
    '/projects/:projectId/files/from-lead',
    ...project,
    validate({ params: docsProjectParamsSchema, body: addFromLeadBodySchema }),
    asyncHandler(async (req, res) => {
      const added = await fromLead.add(
        { id: req.user!.sub, role: req.user!.role, isLead: req.user!.isLead },
        String(req.params['projectId']),
        req.body as AddFromLeadBodyDto,
      );
      sendSuccess(req, res, { added }, 'Added to Docs.', 201);
    }),
  );
  return router;
}
