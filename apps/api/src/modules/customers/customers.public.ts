import type {
  AddCustomerBodyDto,
  CustomerDto,
  ListCustomersQueryDto,
  RoleName,
} from '@vastu/contracts';
import type { OperationOptions } from '@/shared/idempotency/operationIdempotency.js';

export interface CustomerActor {
  id: string;
  role: RoleName;
  isLead?: boolean | undefined;
}

/** The only thing another module may import from `customers/`. */
export interface CustomersPublicContract {
  listCustomers(
    actor: CustomerActor,
    query: ListCustomersQueryDto,
  ): Promise<{ items: CustomerDto[]; total: number }>;
  getCustomer(actor: CustomerActor, customerId: string): Promise<CustomerDto>;
  addCustomer(
    actor: CustomerActor,
    body: AddCustomerBodyDto,
    opts?: OperationOptions,
  ): Promise<CustomerDto>;
  startNewProject(actor: CustomerActor, customerId: string): Promise<CustomerDto>;
}
