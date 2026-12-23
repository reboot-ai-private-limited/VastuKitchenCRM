import type { Router } from 'express';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import { withOperationIdempotency } from '@/shared/idempotency/operationIdempotency.js';
import { CustomerViewBuilder } from './application/services/customerViews.js';
import {
  AddCustomerUseCase,
  EnsureCustomerRecordUseCase,
  GetCustomerUseCase,
  ImportCustomersUseCase,
  ListCustomersUseCase,
  RemoveCustomerUseCase,
  StartNewProjectForCustomerUseCase,
  UpdateCustomerDetailsUseCase,
} from './application/usecases/customers.usecases.js';
import {
  IdentityGateway,
  LeadsGateway,
  ProjectsGateway,
} from './infrastructure/gateways.adapter.js';
import { CustomerBillingUseCases } from './application/usecases/billing.usecases.js';
import { MongoBillingRepository } from './infrastructure/mongoBilling.adapter.js';
import * as c from './interface/customers.controller.js';
import { toCustomerDto } from './interface/customers.mapper.js';
import { buildCustomersRouter } from './interface/customers.route.js';
import type { CustomersPublicContract } from './customers.public.js';

export interface CustomersContainer {
  contract: CustomersPublicContract;
  /** Mounted at `/api/customers`. */
  buildRouter: () => Router;
}

export interface CustomersDeps {
  /** Other modules' public contracts: the only ways customers reaches them. */
  leads: LeadsPublicContract;
  projects: ProjectsPublicContract;
  identity: IdentityPublicContract;
}

/**
 * A read model over leads, identity and projects: a customer is a person with an account, their
 * lead is their record and timeline, and their projects hang off the account. No data of its own.
 */
export function buildCustomersContainer(deps: CustomersDeps): CustomersContainer {
  const leads = new LeadsGateway(deps.leads);
  const projects = new ProjectsGateway(deps.projects);
  const identity = new IdentityGateway(deps.identity);
  const views = new CustomerViewBuilder(projects, identity);

  const listUc = new ListCustomersUseCase(leads, identity, views);
  const getUc = new GetCustomerUseCase(leads, identity, views);
  const addUc = new AddCustomerUseCase(leads, identity, views);
  const removeUc = new RemoveCustomerUseCase(leads, identity, projects);
  const startAgainUc = new StartNewProjectForCustomerUseCase(leads, views);

  const billing = new CustomerBillingUseCases(getUc, new MongoBillingRepository());

  return {
    contract: {
      listCustomers: async (actor, query) => {
        const res = await listUc.execute(actor, query);
        return { items: res.items.map(toCustomerDto), total: res.total };
      },
      getCustomer: async (actor, customerId) =>
        toCustomerDto(await getUc.execute(actor, customerId)),
      addCustomer: (actor, body, opts) =>
        withOperationIdempotency('customers.addCustomer', actor.id, opts?.idempotencyKey, async () =>
          toCustomerDto(await addUc.execute(actor, body)),
        ),
      startNewProject: async (actor, customerId) =>
        toCustomerDto(await startAgainUc.execute(actor, customerId)),
    },
    buildRouter: () =>
      buildCustomersRouter({
        remove: c.makeRemove(removeUc),
        list: c.makeList(listUc),
        get: c.makeGet(getUc),
        getBilling: c.makeGetBilling(billing),
        saveBilling: c.makeSaveBilling(billing),
        add: c.makeAdd(addUc),
        importCustomers: c.makeImport(new ImportCustomersUseCase(leads, identity)),
        startNewProject: c.makeStartNewProject(startAgainUc),
        ensureRecord: c.makeEnsureRecord(new EnsureCustomerRecordUseCase(leads, identity, views)),
        updateDetails: c.makeUpdateDetails(new UpdateCustomerDetailsUseCase(leads, views)),
      }),
  };
}
