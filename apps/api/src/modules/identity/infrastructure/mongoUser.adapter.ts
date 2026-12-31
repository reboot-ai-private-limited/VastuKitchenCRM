import { isValidObjectId, type HydratedDocument } from 'mongoose';
import type { RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { NewUser, User, UserListFilter } from '../domain/user.entity.js';
import type { UserRepositoryPort } from '../domain/user.repository.port.js';
import { escapeRegex, isDuplicateKey } from '@/shared/db/mongoErrors.js';
import { SessionModel } from './session.schema.js';
import { UserModel, type UserDoc } from './user.schema.js';

function toEntity(doc: HydratedDocument<UserDoc>): User {
  return {
    id: doc.id as string,
    name: doc.name,
    ...(doc.phoneChangedAt ? { phoneChangedAt: doc.phoneChangedAt } : {}),
    phone: doc.phone ?? '',
    additionalPhones: doc.additionalPhones ?? [],
    role: doc.role,
    permissionOverrides: doc.permissionOverrides ?? {},
    detailsOpen: doc.detailsOpen ?? false,
    rolePending: doc.rolePending ?? false,
    customDesignation: doc.customDesignation ?? null,
    isLead: doc.isLead ?? false,
    attendanceType: doc.attendanceType,
    fixedSalary: doc.fixedSalary,
    employmentType: doc.employmentType ?? 'SALARIED',
    payBasis: doc.payBasis ?? null,
    dailyRate: doc.dailyRate ?? 0,
    weeklyOff: doc.weeklyOff ?? null,
    passwordHash: doc.passwordHash,
    active: doc.active,
    onboarding: doc.onboarding ?? null,
    createdAt: doc.createdAt,
  };
}

export type TransferCleanup = (
  session: import('mongoose').ClientSession, employee: User, byId: string,
) => Promise<() => void>;

export class MongoUserRepository implements UserRepositoryPort {
  constructor(private readonly cleanup?: TransferCleanup) {}

  async findById(id: string): Promise<User | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await UserModel.findById(id);
    return doc ? toEntity(doc) : null;
  }

  async findByPhone(phone: string): Promise<User | null> {
    if (!phone) return null;
    const doc = await UserModel.findOne({ $or: [{ phone }, { additionalPhones: phone }] });
    return doc ? toEntity(doc) : null;
  }

  async findByIds(ids: string[]): Promise<User[]> {
    const valid = ids.filter((id) => isValidObjectId(id));
    return (await UserModel.find({ _id: { $in: valid } })).map(toEntity);
  }

  async create(user: NewUser): Promise<User> {
    try {
      return toEntity(await UserModel.create(user));
    } catch (err) {
      if (isDuplicateKey(err))
        throw AppError.conflict('A user with this phone number already exists.');
      throw err;
    }
  }

  async update(
    id: string,
    patch: Parameters<UserRepositoryPort['update']>[1],
    titleChange?: Parameters<UserRepositoryPort['update']>[2],
    transfer?: Parameters<UserRepositoryPort['update']>[3],
  ): Promise<User | null> {
    if (!isValidObjectId(id)) return null;
    if (transfer) {
      const cleanup = this.cleanup;
      if (!cleanup) throw AppError.conflict('Role changes are unavailable.');
      const result = await UserModel.db.transaction(async (session) => {
        const at = new Date();
        const doc = await UserModel.findOneAndUpdate(
          { _id: id, role: transfer.expectedRole,
            ...(titleChange && { customDesignation: titleChange.expected }) },
          { $set: { ...patch, roleChangedAt: at },
            ...(titleChange && { $push: { designationHistory: {
              before: titleChange.before, after: titleChange.after, byId: titleChange.byId, at,
            } } }) },
          { session, new: true },
        );
        if (!doc) throw AppError.conflict('Job details changed. Reload and try again.');
        await SessionModel.updateMany({ userId: id, revokedAt: null }, { $set: { revokedAt: at } }, { session });
        const employee = toEntity(doc);
        const notify = await cleanup(session, employee, transfer.byId);
        return { employee, notify };
      });
      result.notify();
      return result.employee;
    }
    // Compare the previous title and role so concurrent edits cannot corrupt the timeline.
    if (titleChange) {
      const { expected, role, ...entry } = titleChange;
      const updated = await UserModel.findOneAndUpdate(
        { _id: id, customDesignation: expected, role },
        { $set: patch, $push: { designationHistory: { ...entry, at: new Date() } } },
        { new: true },
      );
      if (!updated) throw AppError.conflict('Job details changed. Reload and try again.');
      return toEntity(updated);
    }
    const doc = await UserModel.findByIdAndUpdate(id, { $set: patch }, { new: true });
    return doc ? toEntity(doc) : null;
  }

  async setDetailsOpen(id: string, open: boolean, byId: string) {
    const doc = await UserModel.findOneAndUpdate(
      { _id: id, onboarding: null, detailsOpen: open ? { $ne: true } : true },
      { $set: { detailsOpen: open }, $push: { detailsHistory: { open, byId, at: new Date() } } },
      { new: true },
    );
    return doc ? toEntity(doc) : null;
  }

  async changeEmployeePhone(target: User, phone: string | null, byId: string, at: Date) {
    try {
      const result = await UserModel.updateOne(
        { _id: target.id, onboarding: null, role: target.role, phone: target.phone || null,
          phoneChangedAt: target.phoneChangedAt ?? null },
        {
          $set: { phoneChangedAt: at, ...(phone ? { phone } : {}) },
          ...(!phone && { $unset: { phone: 1 } }),
          $push: { phoneHistory: { before: target.phone, after: phone, byId, at } },
        },
      );
      return result.modifiedCount === 1;
    } catch (err) {
      if (isDuplicateKey(err)) throw AppError.conflict('This number is already in use.');
      throw err;
    }
  }

  async updatePhone(id: string, phone: string): Promise<User | null> {
    if (!isValidObjectId(id)) return null;
    try {
      const doc = await UserModel.findByIdAndUpdate(id, { $set: { phone } }, { new: true });
      return doc ? toEntity(doc) : null;
    } catch (err) {
      if (isDuplicateKey(err)) throw AppError.conflict('A user with this phone number already exists.');
      throw err;
    }
  }

  async list(filter: UserListFilter): Promise<{ items: User[]; total: number }> {
    const query: Record<string, unknown> = {};
    // Customers are not employees: left out unless that role is asked for explicitly.
    query['role'] = filter.role ?? { $ne: 'CUSTOMER' };
    if (filter.ids) query['_id'] = { $in: filter.ids };
    query['onboarding'] = filter.drafts ? 'DRAFT' : { $ne: 'DRAFT' };
    if (filter.active !== undefined) query['active'] = filter.active;
    if (filter.lead) query['isLead'] = true;
    if (filter.search) {
      const rx = new RegExp(escapeRegex(filter.search), 'i');
      query['$or'] = [{ name: rx }, { phone: rx }];
    }
    const [docs, total] = await Promise.all([
      UserModel.find(query)
        .sort({ createdAt: -1 })
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize),
      UserModel.countDocuments(query),
    ]);
    return { items: docs.map(toEntity), total };
  }

  async findActiveIdsByRole(role: RoleName): Promise<string[]> {
    const docs = await UserModel.find({ role, active: true }).select('_id');
    return docs.map((d) => d.id as string);
  }

  async findStaff(): Promise<User[]> {
    return (
      await UserModel.find({ role: { $ne: 'CUSTOMER' }, onboarding: { $ne: 'DRAFT' } }).sort({ name: 1 })
    ).map(toEntity);
  }

  async findDrafts(): Promise<User[]> {
    return (await UserModel.find({ onboarding: 'DRAFT' }).sort({ createdAt: -1 })).map(toEntity);
  }

  async remove(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    return (await UserModel.deleteOne({ _id: id })).deletedCount === 1;
  }

  async hasActiveAdmin(): Promise<boolean> {
    return (await UserModel.exists({ role: 'ADMIN', active: true })) !== null;
  }

  async hasActiveSuperAdmin(): Promise<boolean> {
    return (await UserModel.exists({ role: 'ADMIN', active: true, isLead: true })) !== null;
  }
}
