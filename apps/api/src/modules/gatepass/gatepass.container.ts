import type { Router } from 'express';
import { env } from '@/config/env.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { BoqPublicContract } from '@/modules/boq/boq.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import { GatePassService } from './application/gatepass.usecases.js';
import {
  countGatePassesByIssuer,
  MongoGatePassRepository,
} from './infrastructure/mongoGatepass.adapter.js';
import type { GatePassPublicContract } from './gatepass.public.js';
import { buildGatePassRouter } from './interface/gatepass.route.js';

export interface GatePassContainer {
  contract: GatePassPublicContract;
  /** Mounted at `/api`. */
  buildRouter: () => Router;
}

export interface GatePassDeps {
  projects: ProjectsPublicContract;
  todos: TodosPublicContract;
  boq: BoqPublicContract;
  identity: IdentityPublicContract;
  settings: SettingsPublicContract;
  audit: AuditPublicContract;
}

export function buildGatePassContainer(deps: GatePassDeps): GatePassContainer {
  const service = new GatePassService({
    repo: new MongoGatePassRepository(),
    project: async (projectId) => {
      const p = await deps.projects.getProjectBasics(projectId);
      return p
        ? {
            name: p.name,
            customerId: p.customerId,
            siteAddress: p.siteAddress,
            closed: p.stage === 'CLOSED',
          }
        : null;
    },
    projectNames: (ids) => deps.projects.getProjectNames(ids),
    names: async (ids) =>
      new Map((await deps.identity.getUserSummaries(ids)).map((u) => [u.id, u.name])),
    boq: (projectId) => deps.boq.lines(projectId),
    dispatch: (projectId) => deps.todos.getDispatchTodo(projectId),
    dispatchReady: (includeLocked) => deps.todos.dispatchReady(includeLocked),
    requireRelease: () => deps.settings.get('gatePass.requireDispatchRelease'),
    activity: (projectId, actorId, data) =>
      deps.projects.recordActivity(projectId, { type: 'GATE_PASS', actorId, data }),
    audit: deps.audit,
  });
  return {
    contract: { madeCounts: countGatePassesByIssuer },
    buildRouter: () =>
      buildGatePassRouter({
        service,
        company: () => deps.settings.get('company.name'),
        timeZone: env.BUSINESS_TIMEZONE,
      }),
  };
}
