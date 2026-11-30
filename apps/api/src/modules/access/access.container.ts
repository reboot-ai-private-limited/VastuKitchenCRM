import type { Router } from 'express';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import { AccessUseCases } from './application/access.usecases.js';
import { MongoAccessMatrixStore } from './infrastructure/mongoAccessMatrix.adapter.js';
import { buildAccessRouter } from './interface/access.route.js';

export interface AccessContainer {
  /** Loads the saved matrix into the request-time checks. Await it before serving requests. */
  load: () => Promise<void>;
  buildRouter: () => Router;
}

export function buildAccessContainer(deps: { identity: IdentityPublicContract }): AccessContainer {
  const uc = new AccessUseCases(new MongoAccessMatrixStore(), {
    names: async (ids) =>
      new Map((await deps.identity.getUserSummaries(ids)).map((u) => [u.id, u.name])),
  });
  return { load: () => uc.load(), buildRouter: () => buildAccessRouter(uc) };
}
