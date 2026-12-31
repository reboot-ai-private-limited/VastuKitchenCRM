import type { UpdateLeadCoordinatesUseCase } from '../application/usecases/updateLeadCoordinates.usecase.js';
import type { LeadTeamPart, LeadWorkKind } from '@vastu/contracts';
import type { LeadTeamUseCase } from '../application/usecases/team.usecase.js';
import type { Request, RequestHandler } from 'express';
import type { ImportResultDto, LeadActivityDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { Actor } from '../application/services/leadAccess.js';
import type { BulkAssignLeadsUseCase } from '../application/usecases/bulkAssign.usecase.js';
import type { AssignLeadUseCase } from '../application/usecases/assignLead.usecase.js';
import type {
  EstimatorCandidatesUseCase,
  SetEstimatorsUseCase,
} from '../application/usecases/estimators.usecase.js';
import type { ChangeLeadStatusUseCase } from '../application/usecases/changeLeadStatus.usecase.js';
import type {
  GetCallStatsUseCase,
  ListCallsUseCase,
  RecordCallUseCase,
} from '../application/usecases/calls.usecase.js';
import type { CreateLeadUseCase } from '../application/usecases/createLead.usecase.js';
import type { GetLeadUseCase } from '../application/usecases/getLead.usecase.js';
import type { ImportLeadsUseCase } from '../application/usecases/importLeads.usecase.js';
import type { ListLeadsUseCase } from '../application/usecases/listLeads.usecase.js';
import type { GetLeadTimelineUseCase } from '../application/usecases/timeline.usecase.js';
import type { UpdateLeadUseCase } from '../application/usecases/updateLead.usecase.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type {
  CompleteLeadDesignUseCase,
  SetMeasurementDeletedUseCase,
  ListLeadDesignsUseCase,
  SignLeadDesignUploadUseCase,
} from '../application/usecases/designs.usecase.js';
import type {
  ListVisitsUseCase,
  RecordVisitUseCase,
  SignVisitMediaUploadUseCase,
} from '../application/usecases/visits.usecase.js';
import {
  toActivityDto,
  toCallDto,
  toCallStatDto,
  toLeadDesignDto,
  toLeadDto,
  toMeasurementLead,
  toLegacyLeadContact,
  toVisitDto,
} from './lead.mapper.js';
import type { ListLeadsQueryDto, CallStatsQueryDto } from '@vastu/contracts';

function actorOf(req: Request): Actor {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub, role: req.user.role, isLead: req.user.isLead };
}
const idOf = (req: Request): string => String(req.params['id']);

function leadMapper(req: Request) {
  const { role } = actorOf(req);
  if (role !== 'DESIGNER' && role !== 'MEASUREMENT') return toLeadDto;
  if (req.get('X-Client') === 'mobile' && req.get('X-Lead-View') !== 'contacts-v1') {
    return (view: Parameters<typeof toMeasurementLead>[0]) => toLegacyLeadContact(view, role);
  }
  return toMeasurementLead;
}

export function makeListLeadsController(useCase: ListLeadsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const query = req.query as unknown as ListLeadsQueryDto;
    const mapLead = leadMapper(req);
    const { items, total } = await useCase.execute(actorOf(req), query);
    const data = {
      items: items.map((view) => mapLead(view)),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
    sendSuccess(req, res, data, 'OK');
  });
}

export function makeCreateLeadController(
  useCase: CreateLeadUseCase,
  get: GetLeadUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const actor = actorOf(req);
    const lead = await useCase.execute(actor, req.body);
    sendSuccess(req, res, toLeadDto(await get.execute(actor, lead.id)), 'Lead created.', 201);
  });
}

export function makeUpdateCoordinatesController(
  update: UpdateLeadCoordinatesUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    await update.execute(actorOf(req), idOf(req), req.body);
    sendSuccess(req, res, {}, 'Location updated.');
  });
}

export function makeGetLeadController(useCase: GetLeadUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const actor = actorOf(req);
    const view = await useCase.execute(actor, idOf(req));
    sendSuccess(req, res, leadMapper(req)(view), 'OK');
  });
}

export function makeUpdateLeadController(useCase: UpdateLeadUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toLeadDto(await useCase.execute(actorOf(req), idOf(req), req.body)),
      'Lead updated.',
    );
  });
}

export function makeEstimatorCandidatesController(
  useCase: EstimatorCandidatesUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.execute(actorOf(req)), 'OK');
  });
}

export function makeSetEstimatorsController(useCase: SetEstimatorsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toLeadDto(await useCase.execute(actorOf(req), idOf(req), req.body)),
      'Estimators saved.',
    );
  });
}

export function makeAssignLeadController(useCase: AssignLeadUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toLeadDto(await useCase.execute(actorOf(req), idOf(req), req.body)),
      'Lead assigned.',
    );
  });
}

export function makeChangeStatusController(useCase: ChangeLeadStatusUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toLeadDto(await useCase.execute(actorOf(req), idOf(req), req.body)),
      'Status updated.',
    );
  });
}

export function makeTimelineController(useCase: GetLeadTimelineUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const items = await useCase.execute(actorOf(req), idOf(req));
    const data: LeadActivityDto[] = items.map(toActivityDto);
    sendSuccess(req, res, data, 'OK');
  });
}

export function makeRecordCallController(useCase: RecordCallUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const view = await useCase.execute(actorOf(req), idOf(req), req.body);
    // 201 for a new call, 200 when it was already recorded (the app retried).
    sendSuccess(
      req,
      res,
      toCallDto(view),
      view.created ? 'Call recorded.' : 'Call already recorded.',
      view.created ? 201 : 200,
    );
  });
}

export function makeListCallsController(useCase: ListCallsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, (await useCase.execute(actorOf(req), idOf(req))).map(toCallDto), 'OK');
  });
}

export function makeSignVisitMediaUploadController(
  useCase: SignVisitMediaUploadUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.execute(actorOf(req), idOf(req)), 'Upload ticket issued.');
  });
}

export function makeRecordVisitController(
  useCase: RecordVisitUseCase,
  storage: StoragePort,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toVisitDto(await useCase.execute(actorOf(req), idOf(req), req.body), storage),
      'Visit recorded.',
      201,
    );
  });
}

export function makeListVisitsController(
  useCase: ListVisitsUseCase,
  storage: StoragePort,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      (await useCase.execute(actorOf(req), idOf(req))).map((v) => toVisitDto(v, storage)),
      'OK',
    );
  });
}

export function makeCallStatsController(useCase: GetCallStatsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const stats = await useCase.execute(req.query as unknown as CallStatsQueryDto);
    sendSuccess(req, res, stats.map(toCallStatDto), 'OK');
  });
}

export function makeImportLeadsController(useCase: ImportLeadsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const result: ImportResultDto = await useCase.execute(actorOf(req), req.body);
    sendSuccess(req, res, result, `Imported ${result.created} lead(s).`, 201);
  });
}

/** `/design/...` routes are the DESIGN kind; `/work/:kind/...` names it. */
const kindOf = (req: Request): LeadWorkKind =>
  (req.params['kind'] as LeadWorkKind | undefined) ?? 'DESIGN';

export function makeSignLeadDesignUploadController(
  useCase: SignLeadDesignUploadUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await useCase.execute(actorOf(req), idOf(req), kindOf(req)),
      'Upload ticket issued.',
    );
  });
}

export function makeCompleteLeadDesignController(
  useCase: CompleteLeadDesignUseCase,
  storage: StoragePort,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toLeadDesignDto(
        await useCase.execute(actorOf(req), idOf(req), req.body, kindOf(req)),
        storage,
      ),
      'Saved.',
      201,
    );
  });
}

export function makeSetMeasurementDeletedController(useCase: SetMeasurementDeletedUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const kind = req.params['kind'] ? kindOf(req) : 'MEASUREMENT';
    await useCase.execute(actorOf(req), idOf(req), req.body.id, req.body.deleted, kind);
    const label = kind === 'DESIGN' ? 'Design' : kind === 'ESTIMATE' ? 'Estimate' : 'Measurement';
    sendSuccess(req, res, {}, req.body.deleted ? `${label} deleted.` : `${label} restored.`);
  });
}

export function makeListLeadDesignsController(
  useCase: ListLeadDesignsUseCase,
  storage: StoragePort,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      (await useCase.execute(actorOf(req), idOf(req), kindOf(req), req.query['deleted'] === 'true')).map((d) =>
        toLeadDesignDto(d, storage),
      ),
      'OK',
    );
  });
}

export function makeAddMemberController(useCase: LeadTeamUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toLeadDto(await useCase.add(actorOf(req), idOf(req), req.body)),
      'Added to the team.',
    );
  });
}

export function makeRemoveMemberController(useCase: LeadTeamUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      toLeadDto(await useCase.remove(actorOf(req), idOf(req), String(req.params['userId']))),
      'Removed from the team.',
    );
  });
}

export function makeTeamCandidatesController(useCase: LeadTeamUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const part = (req.query as { part: LeadTeamPart }).part;
    const people = await useCase.candidates(actorOf(req), idOf(req), part);
    sendSuccess(
      req,
      res,
      people.map((p) => ({ id: p.id, name: p.name, role: p.role })),
      'OK',
    );
  });
}

export function makeBulkAssignController(useCase: BulkAssignLeadsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.assign(actorOf(req), req.body), 'Leads assigned.');
  });
}

export function makeAssignOptionsController(useCase: BulkAssignLeadsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.options(actorOf(req)), 'OK');
  });
}
