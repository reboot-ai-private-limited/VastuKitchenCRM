import {
  MAX_CUSTOMER_ADDITIONAL_PHONES,
  type ClientKind,
  type CreateCustomerBodyDto,
  type CustomerPhonesDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { DeviceContext } from '../../domain/signIn.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { InviteRepositoryPort } from '../../domain/invite.repository.port.js';
import type { TokenGeneratorPort } from '../../domain/tokenGenerator.port.js';
import type { User } from '../../domain/user.entity.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import type { IssuedSession, SessionIssuer } from '../services/sessionIssuer.js';

const invalidInvite = () =>
  new AppError({
    statusCode: 401,
    code: 'TOKEN_INVALID',
    message: 'This link has expired or was already used. Ask for a new one.',
  });

/** A customer account: no password, no attendance — they only open invite links. */
export class CreateCustomerUseCase {
  constructor(private readonly users: UserRepositoryPort) {}

  async execute(input: CreateCustomerBodyDto): Promise<User> {
    const existing = await this.users.findByPhone(input.phone);
    if (existing) {
      // The same person is often both a lead and a past customer: reuse the account.
      if (existing.role === 'CUSTOMER') return existing;
      throw AppError.conflict('This phone number belongs to a staff account.');
    }
    return this.users.create({
      name: input.name,
      phone: input.phone,
      role: 'CUSTOMER',
      attendanceType: null,
      fixedSalary: 0,
      passwordHash: null,
      active: true,
    });
  }
}

export interface CreatedInvite {
  token: string;
  url: string;
  expiresAt: Date;
}

export class CreateCustomerInviteUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly invites: InviteRepositoryPort,
    private readonly tokens: TokenGeneratorPort,
    private readonly webBaseUrl: string,
    private readonly ttlDays: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(customerId: string, phone?: string): Promise<CreatedInvite> {
    const customer = await this.users.findById(customerId);
    if (!customer || customer.role !== 'CUSTOMER') throw AppError.notFound('Customer not found.');
    if (!customer.active) throw AppError.badRequest('This customer is deactivated.');

    const to = phone ?? customer.phone;
    if (!to) throw AppError.badRequest('Add a phone number for this customer first.');
    // A family member's number becomes one of this customer's login numbers.
    if (to !== customer.phone && !customer.additionalPhones.includes(to))
      await new AddCustomerPhoneUseCase(this.users).execute(customerId, to);

    // Each person has their own link: a new one replaces only theirs.
    await this.invites.revokeFor(customerId, to === customer.phone ? [to, null] : [to]);

    const { token, hash } = this.tokens.generate();
    const expiresAt = new Date(this.now().getTime() + this.ttlDays * 86_400_000);
    await this.invites.create({ userId: customerId, tokenHash: hash, phone: to, expiresAt });

    const base = this.webBaseUrl.replace(/\/+$/, '');
    return { token, url: `${base}/invite/${token}`, expiresAt };
  }
}

/** Opening the link signs the customer in; the link works once. */
export class RedeemInviteUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly invites: InviteRepositoryPort,
    private readonly tokens: TokenGeneratorPort,
    private readonly issuer: SessionIssuer,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    token: string,
    client: ClientKind,
    device: DeviceContext | null = null,
  ): Promise<IssuedSession> {
    const invite = await this.invites.consume(this.tokens.hash(token), this.now());
    if (!invite) throw invalidInvite();

    const user = await this.users.findById(invite.userId);
    if (!user || !user.active || user.role !== 'CUSTOMER') throw invalidInvite();
    return this.issuer.issue(user, client, undefined, { phone: invite.phone ?? user.phone, method: 'INVITE', device });
  }
}

export class GetCustomerPhonesUseCase {
  constructor(private readonly users: UserRepositoryPort) {}

  async execute(customerId: string): Promise<CustomerPhonesDto> {
    const customer = await this.users.findById(customerId);
    if (!customer || customer.role !== 'CUSTOMER') throw AppError.notFound('Customer not found.');
    return { primaryPhone: customer.phone, additionalPhones: customer.additionalPhones };
  }
}

export class AddCustomerPhoneUseCase {
  constructor(private readonly users: UserRepositoryPort) {}

  async execute(customerId: string, phone: string): Promise<CustomerPhonesDto> {
    const customer = await this.users.findById(customerId);
    if (!customer || customer.role !== 'CUSTOMER') throw AppError.notFound('Customer not found.');
    if (customer.phone === phone || customer.additionalPhones.includes(phone)) {
      throw AppError.conflict('This phone number is already linked to this customer.');
    }
    if (customer.additionalPhones.length >= MAX_CUSTOMER_ADDITIONAL_PHONES) {
      throw AppError.badRequest(
        `At most ${MAX_CUSTOMER_ADDITIONAL_PHONES} additional login numbers can be added.`,
      );
    }
    const taken = await this.users.findByPhone(phone);
    if (taken) {
      throw AppError.conflict('This phone number already belongs to another account.');
    }
    const next = [...customer.additionalPhones, phone];
    const updated = await this.users.update(customerId, { additionalPhones: next });
    if (!updated) throw AppError.notFound('Customer not found.');
    return { primaryPhone: updated.phone, additionalPhones: updated.additionalPhones };
  }
}

export class RemoveCustomerPhoneUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly sessions: SessionRepositoryPort,
    private readonly invites: InviteRepositoryPort,
  ) {}

  async execute(customerId: string, phone: string): Promise<CustomerPhonesDto> {
    const customer = await this.users.findById(customerId);
    if (!customer || customer.role !== 'CUSTOMER') throw AppError.notFound('Customer not found.');
    if (!customer.additionalPhones.includes(phone)) {
      throw AppError.notFound('Phone number not found on this customer.');
    }
    const next = customer.additionalPhones.filter((p) => p !== phone);
    const updated = await this.users.update(customerId, { additionalPhones: next });
    if (!updated) throw AppError.notFound('Customer not found.');
    // Whoever holds that number stops being able to renew their sign-in.
    await this.sessions.revokeByPhone(customerId, phone);
    await this.invites.revokeFor(customerId, [phone]);
    return { primaryPhone: updated.phone, additionalPhones: updated.additionalPhones };
  }
}
