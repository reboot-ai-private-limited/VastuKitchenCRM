import { Router } from 'express';
import { normalizePhoneInput, roleLabel, type RoleName } from '@vastu/contracts';
import { env, isProduction } from '@/config/env.js';
import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import { UserModel } from './infrastructure/user.schema.js';
import { findPhoneOwner, phoneTakenError } from './application/services/phoneOwner.js';
import { SessionIssuer } from './application/services/sessionIssuer.js';
import { ChangeEmployeePhoneUseCase } from './application/usecases/changeEmployeePhone.usecase.js';
import { ChangePasswordUseCase } from './application/usecases/changePassword.usecase.js';
import {
  AddCustomerPhoneUseCase,
  CreateCustomerInviteUseCase,
  CreateCustomerUseCase,
  GetCustomerPhonesUseCase,
  RedeemInviteUseCase,
  RemoveCustomerPhoneUseCase,
} from './application/usecases/customers.usecase.js';
import {
  BootstrapAdminUseCase,
} from './application/usecases/bootstrap.usecase.js';
import { DeleteAccountUseCase } from './application/usecases/deleteAccount.usecase.js';
import { CreateUserUseCase } from './application/usecases/createUser.usecase.js';
import { GetUserUseCase } from './application/usecases/getUser.usecase.js';
import { ListUsersUseCase } from './application/usecases/listUsers.usecase.js';
import {
  RequestOtpUseCase,
  VerifyOtpUseCase,
  DEV_OTP_CODE,
} from './application/usecases/otp.usecase.js';
import { LoginUseCase } from './application/usecases/login.usecase.js';
import { LogoutUseCase } from './application/usecases/logout.usecase.js';
import { RefreshSessionUseCase } from './application/usecases/refreshSession.usecase.js';
import { SetUserPasswordUseCase } from './application/usecases/setUserPassword.usecase.js';
import { UpdateUserUseCase } from './application/usecases/updateUser.usecase.js';
import { BcryptPasswordHasher } from './infrastructure/bcryptPasswordHasher.adapter.js';
import { CryptoTokenGenerator } from './infrastructure/cryptoTokenGenerator.adapter.js';
import { JwtAccessTokenSigner } from './infrastructure/jwtAccessTokenSigner.adapter.js';
import { MongoInviteRepository } from './infrastructure/mongoInvite.adapter.js';
import { MongoOtpRepository } from './infrastructure/mongoOtp.adapter.js';
import { ConsoleOtpSender, WaAgentOtpSender } from './infrastructure/waAgentOtpSender.adapter.js';
import { MongoSignInRepository } from './infrastructure/mongoSignIn.adapter.js';
import { GetUserAccessUseCase, ListSignInsUseCase } from './application/usecases/signIns.usecases.js';
import { makeGetUserAccessController, makeListSignInsController } from './interface/signIns.controller.js';
import { buildSignInsRouter } from './interface/signIns.route.js';
import { MongoSessionRepository } from './infrastructure/mongoSession.adapter.js';
import { MongoUserRepository } from './infrastructure/mongoUser.adapter.js';
import {
  makeChangePasswordController,
  makeLoginController,
  makeLogoutController,
  makeMeController,
  makeRedeemInviteController,
  makeRequestOtpController,
  makeVerifyOtpController,
  makeRefreshController,
} from './interface/auth.controller.js';
import { buildAuthRouter } from './interface/auth.route.js';
import {
  makeAddCustomerPhoneController,
  makeCreateCustomerController,
  makeCreateInviteController,
  makeGetCustomerPhonesController,
  makeRemoveCustomerPhoneController,
} from './interface/customers.controller.js';
import { buildCustomersRouter, type CustomerAccessCheck } from './interface/customers.route.js';
import {
  makeCreateUserController,
  makeCreateAccountController,
  makeDeleteAccountController,
  makeCreateDraftController,
  makeGetUserController,
  makeListUsersController,
  makeChangeEmployeePhoneController,
  makeSetUserPasswordController,
  makeUpdateUserController,
} from './interface/users.controller.js';
import { toUserDto } from './interface/user.mapper.js';
import { managerOf, type ActingUser } from './application/services/manager.js';
import { buildUsersRouter } from './interface/users.route.js';
import type { IdentityPublicContract } from './identity.public.js';

export interface IdentityRouterOptions {
  canAccessCustomer?: CustomerAccessCheck;
}

export interface IdentityContainer {
  contract: IdentityPublicContract;
  /** The Super admin rule, for settings only a Super admin may change. */
  isSuperAdmin: (actor: ActingUser) => Promise<boolean>;
  buildRouter: (options?: IdentityRouterOptions) => Router;
  /** For the seed script (a second composition root); never used by the HTTP server. */
  bootstrap: {
    createAdmin: BootstrapAdminUseCase;
  };
}

export function buildIdentityContainer(staffAccessAllowed?: (id: string, issuedAt?: number) => Promise<boolean>, hasExited: (id: string) => Promise<boolean> = async () => false, events?: Pick<import('@/shared/events/appEvents.js').EventBus, 'emit'>, cleanup?: import('./infrastructure/mongoUser.adapter.js').TransferCleanup): IdentityContainer {
  // 1. Adapters
  const users = new MongoUserRepository(cleanup);
  const sessions = new MongoSessionRepository();
  const signIns = new MongoSignInRepository();
  const invites = new MongoInviteRepository();
  const hasher = new BcryptPasswordHasher(env.BCRYPT_COST);
  const signer = new JwtAccessTokenSigner();
  const tokens = new CryptoTokenGenerator();
  const otps = new MongoOtpRepository();
  const otpTemplate = env.WA_AGENT_OTP_TEMPLATE_ID
    ? { id: env.WA_AGENT_OTP_TEMPLATE_ID }
    : env.WA_AGENT_OTP_TEMPLATE
      ? { name: env.WA_AGENT_OTP_TEMPLATE, language: env.WA_AGENT_OTP_LANGUAGE }
      : null;
  if (!(env.WA_AGENT_API_KEY && env.WA_AGENT_PHONE_NUMBER_ID && otpTemplate)) {
    logger.warn(
      isProduction
        ? 'WA AGENT is not configured in production: WhatsApp OTP sign-in is disabled'
        : env.OTP_DEV_MODE
          ? 'WA AGENT is not configured: login codes print in this console and are always 123456'
          : 'WA AGENT is not configured: login codes print in this console',
    );
  }
  const otpSender =
    env.WA_AGENT_API_KEY && env.WA_AGENT_PHONE_NUMBER_ID && otpTemplate
      ? new WaAgentOtpSender(
          new WaAgentClient({
            apiKey: env.WA_AGENT_API_KEY,
            phoneNumberId: env.WA_AGENT_PHONE_NUMBER_ID,
            baseUrl: env.WA_AGENT_BASE_URL,
          }),
          otpTemplate,
        )
      : isProduction
        ? {
            send: async () => {
              throw AppError.unavailable(
                'WhatsApp login is not configured yet. Contact an admin.',
              );
            },
          }
        : new ConsoleOtpSender();

  // 2. Use cases, depending only on ports
  const issuer = new SessionIssuer(sessions, signer, tokens, {
    staffDays: env.REFRESH_TTL_DAYS,
    customerDays: env.CUSTOMER_REFRESH_TTL_DAYS,
  }, undefined, signIns, staffAccessAllowed, async (user) =>
    !!(await UserModel.exists({
      _id: user.id, phone: user.phone, phoneChangedAt: user.phoneChangedAt ?? null,
    })),
  );
  const login = new LoginUseCase(users, hasher, issuer);
  const requestOtp = new RequestOtpUseCase(
    users,
    otps,
    otpSender,
    tokens,
    env.OTP_DEV_MODE ? DEV_OTP_CODE : null,
  );
  const verifyOtp = new VerifyOtpUseCase(users, otps, tokens, issuer);
  const refresh = new RefreshSessionUseCase(
    sessions,
    users,
    tokens,
    issuer,
    env.REFRESH_GRACE_SECONDS * 1000,
  );
  const logout = new LogoutUseCase(sessions, tokens);
  const getUser = new GetUserUseCase(users);
  const changePassword = new ChangePasswordUseCase(users, hasher, sessions);
  const createUser = new CreateUserUseCase(users, hasher);
  const deleteAccount = new DeleteAccountUseCase(users, sessions, signIns);
  const updateUser = new UpdateUserUseCase(users, sessions, events);
  const setUserPassword = new SetUserPasswordUseCase(users, hasher, sessions);
  const listUsers = new ListUsersUseCase(users);
  const createCustomer = new CreateCustomerUseCase(users);
  const createInvite = new CreateCustomerInviteUseCase(
    users,
    invites,
    tokens,
    env.WEB_BASE_URL,
    env.CUSTOMER_INVITE_TTL_DAYS,
  );
  const redeemInvite = new RedeemInviteUseCase(users, invites, tokens, issuer);
  const getCustomerPhones = new GetCustomerPhonesUseCase(users);
  const addCustomerPhone = new AddCustomerPhoneUseCase(users);
  const removeCustomerPhone = new RemoveCustomerPhoneUseCase(users, sessions, invites);
  const listSignIns = new ListSignInsUseCase(users, signIns);
  const getUserAccess = new GetUserAccessUseCase(users, signIns);

  const summarise = (u: {
    id: string;
    name: string;
    phone: string;
    role: RoleName;
    customDesignation?: string | null;
    active: boolean;
    isLead?: boolean;
  }) => ({
    id: u.id,
    name: u.name,
    phone: u.phone,
    role: u.role,
    isLead: u.isLead ?? false,
    designation: u.customDesignation ?? roleLabel(u.role),
    active: u.active,
  });

  return {
    isSuperAdmin: async (actor) => (await managerOf(users, actor)).isSuper,
    contract: {
      getPermissionOverrides: async (id) => (await users.findById(id))?.permissionOverrides ?? {},
      getUserSummaries: async (ids) => (await users.findByIds(ids)).map(summarise),
      getCustomerNumbers: async ({ ids = [], phones = [] }) => {
        if (ids.length === 0 && phones.length === 0) return [];
        const docs = await UserModel.find({
          role: 'CUSTOMER',
          $or: [
            { _id: { $in: ids } },
            { phone: { $in: phones } },
            { additionalPhones: { $in: phones } },
          ],
        })
          .select('_id phone additionalPhones')
          .lean();
        return docs.map((d) => ({
          id: String(d._id),
          phones: [...(d.phone ? [d.phone] : []), ...(d.additionalPhones ?? [])],
        }));
      },
      designationHistory: async (id) => {
        const user = await UserModel.findById(id).select('designationHistory').lean();
        return user?.designationHistory ?? [];
      },
      detailsHistory: async (id) => {
        const user = await UserModel.findById(id).select('detailsHistory').lean();
        return user?.detailsHistory ?? [];
      },
      getStaff: async () =>
        (await users.findStaff()).map((u) => ({
          detailsOpen: u.detailsOpen ?? false,
          id: u.id,
          name: u.name,
          phone: u.phone,
          role: u.role,
          isLead: u.isLead,
          designation: u.customDesignation ?? roleLabel(u.role),
          attendanceType: u.attendanceType,
          fixedSalary: u.fixedSalary,
          employmentType: u.employmentType,
          payBasis: u.payBasis,
          dailyRate: u.dailyRate,
          weeklyOff: u.weeklyOff,
          active: u.active,
        })),
      getDrafts: async () =>
        (await users.findDrafts()).map((u) => ({
          id: u.id,
          name: u.name,
          phone: u.phone,
          role: u.role,
          designation: u.customDesignation ?? roleLabel(u.role),
          attendanceType: u.attendanceType,
          employmentType: u.employmentType,
          payBasis: u.payBasis,
          dailyRate: u.dailyRate,
          fixedSalary: u.fixedSalary,
          canLogin: u.passwordHash !== null,
          createdAt: u.createdAt,
        })),
      finishOnboarding: async (userId) => {
        const u = await users.findById(userId);
        if (u?.onboarding !== 'DRAFT') return false;
        if (u.rolePending) throw AppError.conflict('Ask an Admin to select the CRM role in Job details.');
        await users.update(userId, { active: true, onboarding: null });
        return true;
      },
      discardDraft: async (userId) => {
        const u = await users.findById(userId);
        if (u?.onboarding !== 'DRAFT') return false;
        await sessions.revokeAllForUser(userId);
        await signIns.removeForUser(userId);
        return users.remove(userId);
      },
      setDraftPhone: async (userId, phone) => {
        const u = await users.findById(userId);
        if (u?.onboarding !== 'DRAFT') return false;
        if (u.phone === phone) return true;
        const owner = await findPhoneOwner(users, phone, userId);
        if (owner) throw phoneTakenError(owner);
        await users.updatePhone(userId, phone);
        await sessions.revokeAllForUser(userId);
        return true;
      },
      setFirstCustomerPhone: async (customerId, phone) => {
        const u = await users.findById(customerId);
        if (u?.role !== 'CUSTOMER' || u.phone) return;
        const owner = await findPhoneOwner(users, phone, customerId);
        if (owner) throw phoneTakenError(owner);
        await users.updatePhone(customerId, phone);
      },
      listCustomerAccounts: async (q) => {
        const { items, total } = await users.list({ role: 'CUSTOMER', page: q.page, pageSize: q.pageSize, ...(q.search ? { search: q.search } : {}), ...(q.ids ? { ids: q.ids } : {}) });
        return { items: items.map((u) => ({ id: u.id, name: u.name, phone: u.phone, createdAt: u.createdAt })), total };
      },
      findCustomerAccount: async (id) => {
        const u = await users.findById(id);
        return u?.role === 'CUSTOMER' ? { id: u.id, name: u.name, phone: u.phone, createdAt: u.createdAt } : null;
      },
      deleteCustomerAccount: async (userId) => {
        const u = await users.findById(userId);
        if (u?.role !== 'CUSTOMER') return false;
        await sessions.revokeAllForUser(userId);
        await signIns.removeForUser(userId);
        return users.remove(userId);
      },
      setStaffActive: async (userId, active) => {
        const u = await users.findById(userId);
        if (!u || u.role === 'CUSTOMER') return;
        await users.update(userId, { active });
        if (!active) await sessions.revokeAllForUser(userId);
      },
      getActiveAdminIds: () => users.findActiveIdsByRole('ADMIN'),
      getSuperAdmins: async () => {
        const admins = (await users.findStaff()).filter((u) => u.role === 'ADMIN' && u.active);
        const supers = admins.filter((u) => u.isLead);
        return (supers.length > 0 ? supers : admins).map((u) => ({
          id: u.id,
          name: u.name,
          phone: u.phone,
        }));
      },
      findActiveAdminByPhone: async (phone) => {
        const normalized = normalizePhoneInput(phone);
        if (!normalized) return null;
        const u = await users.findByPhone(normalized);
        if (!u || !u.active || u.onboarding !== null || u.role !== 'ADMIN') return null;
        return { id: u.id, name: u.name, isLead: u.isLead };
      },
      createCustomer: async (input) => summarise(await createCustomer.execute(input)),
      createCustomerInvite: (customerId) => createInvite.execute(customerId),
      listStaffUsers: async (actor, query) => {
        const { items, total } = await listUsers.execute(query);
        return {
          items: items.map((u) => toUserDto(u, actor.role)),
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        };
      },
      createOnboardingDraft: async (actor, body) =>
        toUserDto(await createUser.draft(actor, body), actor.role),
      updateStaffUser: async (actor, targetId, body) =>
        toUserDto(await updateUser.execute(actor, targetId, body), actor.role),
    },
    bootstrap: {
      createAdmin: new BootstrapAdminUseCase(users, hasher),
    },
    buildRouter: (options?: IdentityRouterOptions) => {
      const router = Router();
      router.use(
        '/auth',
        buildAuthRouter({
          login: makeLoginController(login),
          refresh: makeRefreshController(refresh),
          logout: makeLogoutController(logout),
          me: makeMeController(getUser),
          changePassword: makeChangePasswordController(changePassword),
          redeemInvite: makeRedeemInviteController(redeemInvite),
          requestOtp: makeRequestOtpController(requestOtp),
          verifyOtp: makeVerifyOtpController(verifyOtp),
        }),
      );
      router.use(
        '/users',
        buildUsersRouter({
          list: makeListUsersController(listUsers),
          get: makeGetUserController(getUser),
          create: makeCreateUserController(createUser),
          createDraft: makeCreateDraftController(createUser),
          createAccount: makeCreateAccountController(createUser),
          deleteAccount: makeDeleteAccountController(deleteAccount),
          update: makeUpdateUserController(updateUser),
          changePhone: makeChangeEmployeePhoneController(new ChangeEmployeePhoneUseCase(users, sessions, hasExited)),
          setPassword: makeSetUserPasswordController(setUserPassword),
        }),
      );
      router.use(
        '/sign-ins',
        buildSignInsRouter({
          list: makeListSignInsController(listSignIns),
          get: makeGetUserAccessController(getUserAccess),
        }),
      );
      router.use(
        '/customers',
        buildCustomersRouter(
          {
            create: makeCreateCustomerController(createCustomer),
            invite: makeCreateInviteController(createInvite),
            getPhones: makeGetCustomerPhonesController(getCustomerPhones),
            addPhone: makeAddCustomerPhoneController(addCustomerPhone),
            removePhone: makeRemoveCustomerPhoneController(removeCustomerPhone),
          },
          options?.canAccessCustomer,
        ),
      );
      return router;
    },
  };
}
