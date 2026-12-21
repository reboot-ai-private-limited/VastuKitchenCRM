import type { Router } from 'express';
import { env } from '@/config/env.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { BoqPublicContract } from '@/modules/boq/boq.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { InventoryPublicContract } from '@/modules/inventory/inventory.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import { GatePassService } from './application/gatepass.usecases.js';
import type { GatePassPublicContract } from './gatepass.public.js';
import { MongoGatePassRepository } from './infrastructure/mongoGatepass.adapter.js';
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
  inventory: InventoryPublicContract;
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
    dispatchReady: () => deps.todos.dispatchReady(),
    goodsGoneOut: (projectId, byId) => deps.todos.onGoodsGoneOut(projectId, byId),
    ship: async (actor, soId, wanted, ref) => {
      if (!(await deps.settings.get('inventory.gatePassDeliversStock'))) return null;
      return soId
        ? deps.inventory.shipReserved(actor, soId, wanted, ref)
        : { deliveries: [], short: wanted };
    },
    activity: (projectId, actorId, data) =>
      deps.projects.recordActivity(projectId, { type: 'GATE_PASS', actorId, data }),
    audit: deps.audit,
  });
  return {
    contract: { hasGoneOut: (projectId) => service.hasGoneOut(projectId) },
    buildRouter: () =>
      buildGatePassRouter({
        service,
        company: () => deps.settings.get('company.name'),
        timeZone: env.BUSINESS_TIMEZONE,
      }),
  };
}
