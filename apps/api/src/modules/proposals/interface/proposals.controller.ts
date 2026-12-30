import type { Request, RequestHandler } from 'express';
import { stockUnitToQuoteUnit, type CatalogItemDto } from '@vastu/contracts';
import type { CatalogEntry } from '@/modules/stocks/stocks.public.js';
import type {
  PaginatedDto,
  ProposalDto,
  SendProposalResponseDto,
  SendProposalWhatsappResponseDto,
  ListProposalsQueryDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { ActorRef } from '../domain/leadsGateway.port.js';
import type { CreateProposalUseCase } from '../application/usecases/createProposal.usecase.js';
import type { DuplicateProposalUseCase } from '../application/usecases/duplicateProposal.usecase.js';
import type {
  GetProposalUseCase,
  ListProposalsUseCase,
} from '../application/usecases/queries.usecase.js';
import type {
  GetPublicProposalUseCase,
  RecordProposalSeenUseCase,
} from '../application/usecases/publicProposal.usecase.js';
import type { QuotationPdfUseCases } from '../application/usecases/quotationPdf.usecase.js';
import type { ProposalFilesUseCases } from '../application/usecases/proposalFiles.usecase.js';
import type { SendProposalUseCase } from '../application/usecases/sendProposal.usecase.js';
import type {
  GetProposalWhatsappTemplatesUseCase,
  SendProposalWhatsappUseCase,
} from '../application/usecases/sendProposalWhatsapp.usecase.js';
import type {
  DeleteProposalUseCase,
  UpdateProposalUseCase,
  SetProposalTypesUseCase,
} from '../application/usecases/updateProposal.usecase.js';
import type { ProposalViewBuilder } from '../application/services/proposalSupport.js';
import { toProposalDto, toPublicProposalDto } from './proposal.mapper.js';

function actorOf(req: Request): ActorRef {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub, role: req.user.role, isLead: req.user.isLead };
}
const idOf = (req: Request): string => String(req.params['id']);
const tokenOf = (req: Request): string => String(req.params['token']);

export function makeCreateController(
  useCase: CreateProposalUseCase,
  views: ProposalViewBuilder,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const proposal = await useCase.execute(actorOf(req), req.body);
    const [view] = await views.build([proposal]);
    sendSuccess(req, res, toProposalDto(view!), 'Draft created.', 201);
  });
}

export function makeListController(useCase: ListProposalsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const query = req.query as unknown as ListProposalsQueryDto;
    const { items, total } = await useCase.execute(actorOf(req), query);
    const data: PaginatedDto<ProposalDto> = {
      items: items.map(toProposalDto),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
    sendSuccess(req, res, data, 'OK');
  });
}

export function makeGetController(useCase: GetProposalUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, toProposalDto(await useCase.execute(actorOf(req), idOf(req))), 'OK');
  });
}

export function makeSetTypesController(
  useCase: SetProposalTypesUseCase,
  views: ProposalViewBuilder,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const { productTypes } = req.body as { productTypes: string[] };
    const proposal = await useCase.execute(actorOf(req), idOf(req), productTypes);
    const [view] = await views.build([proposal]);
    sendSuccess(req, res, toProposalDto(view!), 'Types saved.');
  });
}

export function makeUpdateController(
  useCase: UpdateProposalUseCase,
  views: ProposalViewBuilder,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const proposal = await useCase.execute(actorOf(req), idOf(req), req.body);
    const [view] = await views.build([proposal]);
    sendSuccess(req, res, toProposalDto(view!), 'Draft updated.');
  });
}

export function makeDeleteController(useCase: DeleteProposalUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    await useCase.execute(actorOf(req), idOf(req));
    sendSuccess(req, res, {}, 'Draft deleted.');
  });
}

export function makeDuplicateController(
  useCase: DuplicateProposalUseCase,
  views: ProposalViewBuilder,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const proposal = await useCase.execute(actorOf(req), idOf(req));
    const [view] = await views.build([proposal]);
    sendSuccess(req, res, toProposalDto(view!), 'Draft created from the earlier proposal.', 201);
  });
}

export function makeSendController(useCase: SendProposalUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const result = await useCase.execute(actorOf(req), idOf(req));
    const data: SendProposalResponseDto = {
      proposal: toProposalDto(result.view),
      publicUrl: result.publicUrl,
      whatsappUrl: result.whatsappUrl,
    };
    sendSuccess(req, res, data, 'Proposal ready to send.');
  });
}

export function makeWhatsappTemplatesController(
  useCase: GetProposalWhatsappTemplatesUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.execute(), 'OK');
  });
}

export function makeSendWhatsappController(useCase: SendProposalWhatsappUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const result = await useCase.execute(actorOf(req), idOf(req), req.body);
    const data: SendProposalWhatsappResponseDto = {
      proposal: toProposalDto(result.view),
      publicUrl: result.publicUrl,
      whatsappUrl: result.whatsappUrl,
      sentTo: result.sentTo,
      delivery: result.delivery,
    };
    sendSuccess(
      req,
      res,
      data,
      result.delivery === 'sent' ? 'Sent on WhatsApp.' : 'Ready to share (WhatsApp is not set up).',
    );
  });
}

/** Public. `no-store`: a cached copy would hide edits and, worse, hide the seen tracking. */
export function makePublicGetController(useCase: GetPublicProposalUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const view = await useCase.execute(tokenOf(req));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    sendSuccess(req, res, toPublicProposalDto(view), 'OK');
  });
}

/** Public. Always answers the same, whether or not the view was counted or the token exists. */
export function makePublicSeenController(useCase: RecordProposalSeenUseCase, duration = false): RequestHandler {
  return asyncHandler(async (req, res) => {
    await useCase.execute(
      tokenOf(req),
      req.headers['user-agent'],
      req.user ? { id: req.user.sub, role: req.user.role } : undefined,
      duration ? req.body.seconds : undefined,
    );
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(req, res, {}, 'OK');
  });
}

export function makeCatalogController(
  search: (q: string | undefined, limit: number) => Promise<CatalogEntry[]>,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const q = (req.query['search'] as string | undefined)?.trim() || undefined;
    const rows = await search(q, 20);
    const items: CatalogItemDto[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      unit: stockUnitToQuoteUnit(r.unit),
      rate: r.rate,
    }));
    sendSuccess(req, res, { items }, 'OK');
  });
}

function sendPdf(res: Parameters<RequestHandler>[1], r: { buffer: Buffer; filename: string }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${r.filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(r.buffer);
}

export function makePublicPdfController(uc: QuotationPdfUseCases): RequestHandler {
  return asyncHandler(async (req, res) => sendPdf(res, await uc.forToken(tokenOf(req))));
}

export function makeStaffPdfController(uc: QuotationPdfUseCases): RequestHandler {
  return asyncHandler(async (req, res) => sendPdf(res, await uc.forStaff(actorOf(req), idOf(req))));
}

const fileIdOf = (req: Parameters<RequestHandler>[0]) => String(req.params['fileId']);

export function makeProposalFileControllers(uc: ProposalFilesUseCases) {
  return {
    signFileUpload: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await uc.signUpload(actorOf(req), idOf(req)), 'OK');
    }),
    addFile: asyncHandler(async (req, res) => {
      sendSuccess(
        req,
        res,
        toProposalDto(await uc.add(actorOf(req), idOf(req), req.body)),
        'File added.',
        201,
      );
    }),
    renameFile: asyncHandler(async (req, res) => {
      sendSuccess(
        req,
        res,
        toProposalDto(await uc.rename(actorOf(req), idOf(req), fileIdOf(req), req.body.name)),
        'File renamed.',
      );
    }),
    removeFile: asyncHandler(async (req, res) => {
      sendSuccess(
        req,
        res,
        toProposalDto(await uc.remove(actorOf(req), idOf(req), fileIdOf(req))),
        'File removed.',
      );
    }),
  } satisfies Record<string, RequestHandler>;
}
