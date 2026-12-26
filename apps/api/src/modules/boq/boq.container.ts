import type { Router } from 'express';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { InventoryPublicContract } from '@/modules/inventory/inventory.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import type { BoqPublicContract } from './boq.public.js';
import { BoqService } from './application/usecases/boq.usecases.js';
import type { BoqActor } from './domain/ports.js';
import { MongoBoqRepository } from './infrastructure/mongoBoq.adapter.js';
import { buildBoqRouter } from './interface/boq.route.js';

export interface BoqContainer {
  contract: BoqPublicContract;
  /** Mounted at `/api`: the router's paths are complete (`/projects/:id/boq` …). */
  buildRouter: () => Router;
}

export interface BoqDeps {
  projects: ProjectsPublicContract;
  todos: TodosPublicContract;
  customers: CustomersPublicContract;
  inventory: InventoryPublicContract;
  audit: AuditPublicContract;
  settings: SettingsPublicContract;
}

export function buildBoqContainer(deps: BoqDeps): BoqContainer {
  const repo = new MongoBoqRepository();
  const svc = new BoqService({
    audit: deps.audit,
    onChanged: (projectId) => deps.todos.onStockChanged(projectId),
    repo,
    projects: {
      access: async (actor: BoqActor, projectId) => {
        const m = await deps.projects.getMembership(actor, projectId);
        const basics = await deps.projects.getProjectBasics(projectId);
        return { name: m.name, customerId: basics?.customerId ?? '', isMember: m.memberIds.includes(actor.id) };
      },
    },
    todos: { boqTodo: (projectId) => deps.todos.getBoqTodo(projectId) },
    customers: {
      customer: async (actor, id) => {
        const c = await deps.customers.getCustomer(actor, id);
        return { id: c.id, name: c.name, phone: c.phone };
      },
    },
    inventory: {
      stocks: (ids) => (ids.length === 0 ? Promise.resolve([]) : deps.inventory.variantStocks(ids)),
      search: (s, limit) => deps.inventory.searchVariants(s, limit),
      nearestSize: (id, length) => deps.inventory.nearestSize(id, length),
      planCutLengths: (lines) => deps.inventory.planCutLengths(lines),
      createSalesQuotation: (a, b) => deps.inventory.createSalesQuotation(a, b),
      createPurchaseQuotation: (a, b) => deps.inventory.createPurchaseQuotation(a, b),
      salesOrder: (id) => deps.inventory.getSalesOrder(id).catch(() => null),
      purchaseOrder: (id) => deps.inventory.getPurchaseOrder(id).catch(() => null),
    },
  });
  return { contract: { lineCount: (id) => svc.lineCount(id), materialReady: (id) => svc.materialReady(id), onStockMoved: (ids) => svc.onStockMoved(ids), cutPlanned: (ids) => repo.plansCut(ids), lines: (id) => svc.gateLines(id) }, buildRouter: () => buildBoqRouter(svc, () => deps.settings.get('company.name')) };
}
