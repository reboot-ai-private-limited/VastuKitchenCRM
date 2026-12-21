import type { CustomerBillingDto } from '@vastu/contracts';
import type { Actor, Billing, BillingRepositoryPort } from '../../domain/ports.js';
import type { GetCustomerUseCase } from './customers.usecases.js';

/** A customer's GST and billing details. Reading and writing both need the customer to be visible. */
export class CustomerBillingUseCases {
  constructor(
    private readonly customers: Pick<GetCustomerUseCase, 'execute'>,
    private readonly billing: BillingRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(actor: Actor, customerId: string): Promise<CustomerBillingDto> {
    await this.customers.execute(actor, customerId);
    const found = await this.billing.find(customerId);
    return {
      billingName: found?.billingName ?? null,
      gstin: found?.gstin ?? null,
      address: found?.address ?? null,
      state: found?.state ?? null,
      pincode: found?.pincode ?? null,
      updatedAt: found?.updatedAt.toISOString() ?? null,
    };
  }

  async save(actor: Actor, customerId: string, input: Billing): Promise<CustomerBillingDto> {
    await this.customers.execute(actor, customerId);
    await this.billing.save(customerId, input, actor.id, this.now());
    return this.get(actor, customerId);
  }
}
