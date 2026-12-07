import { Router } from 'express';
import { normalizePhoneInput, type RoleName } from '@vastu/contracts';
import { env, isProduction } from '@/config/env.js';
import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import { SessionIssuer } from './application/services/sessionIssuer.js';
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
  SeedDesignationsUseCase,
} from './application/usecases/bootstrap.usecase.js';
import { DeleteAccountUseCase } from './application/usecases/deleteAccount.usecase.js';
import { CreateUserUseCase } from './application/usecases/createUser.usecase.js';
import {
  ApplyDesignationRoleUseCase,
  CreateDesignationUseCase,
  ListDesignationsUseCase,
  UpdateDesignationUseCase,
} from './application/usecases/designations.usecase.js';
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
import { MongoDesignationRepository } from './infrastructure/mongoDesignation.adapter.js';
import { MongoInviteRepository } from './infrastructure/mongoInvite.adapter.js';
import { MongoOtpRepository } from './infrastructure/mongoOtp.adapter.js';
import { ConsoleOtpSender, WaAgentOtpSender } from './infrastructure/waAgentOtpSender.adapter.js';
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
  makeApplyDesignationRoleController,
  makeCreateDesignationController,
  makeListDesignationsController,
  makeUpdateDesignationController,
} from './interface/designations.controller.js';
import { buildDesignationsRouter } from './interface/designations.route.js';
import {
  makeCreateUserController,
  makeCreateAccountController,
  makeDeleteAccountController,
  makeCreateDraftController,
  makeGetUserController,
  makeListUsersController,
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
    seedDesignations: SeedDesignationsUseCase;
    createAdmin: BootstrapAdminUseCase;
  };
}

export function buildIdentityContainer(): IdentityContainer {
  // 1. Adapters
  const users = new MongoUserRepository();
  const designations = new MongoDesignationRepository();
  const sessions = new MongoSessionRepository();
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
  });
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
  const createUser = new CreateUserUseCase(users, designations, hasher);
  const deleteAccount = new DeleteAccountUseCase(users, sessions);
  const updateUser = new UpdateUserUseCase(users, designations, sessions);
  const setUserPassword = new SetUserPasswordUseCase(users, hasher, sessions);
  const listUsers = new ListUsersUseCase(users);
  const listDesignations = new ListDesignationsUseCase(designations, users);
  const createDesignation = new CreateDesignationUseCase(designations, users);
  const applyDesignationRole = new ApplyDesignationRoleUseCase(designations, users, sessions);
  const updateDesignation = new UpdateDesignationUseCase(designations, users);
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
  const removeCustomerPhone = new RemoveCustomerPhoneUseCase(users);

  const summarise = (u: {
    id: string;
    name: string;
    phone: string;
    role: RoleName;
    designation: string | null;
    active: boolean;
    isLead?: boolean;
  }) => ({
    id: u.id,
    name: u.name,
    phone: u.phone,
    role: u.role,
    isLead: u.isLead ?? false,
    designation: u.designation,
    active: u.active,
  });

  return {
    isSuperAdmin: async (actor) => (await managerOf(users, actor)).isSuper,
    contract: {
      getUserSummaries: async (ids) => (await users.findByIds(ids)).map(summarise),
      getStaff: async () =>
        (await users.findStaff()).map((u) => ({
          id: u.id,
          name: u.name,
          phone: u.phone,
          role: u.role,
          isLead: u.isLead,
          designation: u.designation,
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
          designation: u.designation,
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
        await users.update(userId, { active: true, onboarding: null });
        return true;
      },
      discardDraft: async (userId) => {
        const u = await users.findById(userId);
        if (u?.onboarding !== 'DRAFT') return false;
        await sessions.revokeAllForUser(userId);
        return users.remove(userId);
      },
      setStaffActive: async (userId, active) => {
        const u = await users.findById(userId);
        if (!u || u.role === 'CUSTOMER') return;
        await users.update(userId, { active });
        if (!active) await sessions.revokeAllForUser(userId);
      },
      getActiveAdminIds: () => users.findActiveIdsByRole('ADMIN'),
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
      listDesignations: (includeInactive = false) => listDesignations.execute(includeInactive),
      createDesignation: (actor, name, role) => createDesignation.execute(name, role, actor),
    },
    bootstrap: {
      seedDesignations: new SeedDesignationsUseCase(designations),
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
          setPassword: makeSetUserPasswordController(setUserPassword),
        }),
      );
      router.use(
        '/designations',
        buildDesignationsRouter({
          apply: makeApplyDesignationRoleController(applyDesignationRole),
          list: makeListDesignationsController(listDesignations),
          create: makeCreateDesignationController(createDesignation),
          update: makeUpdateDesignationController(updateDesignation),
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
