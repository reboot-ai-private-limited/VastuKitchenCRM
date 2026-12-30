import {
  DEFAULT_MATRIX,
  SECTIONS,
  STAFF_ROLES,
  permissionOf,
  permissionSchema,
  type AccessMatrixDto,
  type PermissionMatrix,
  type PermissionRow,
  type RoleName,
} from '@vastu/contracts';
import { currentMatrix, useMatrix } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';

export interface StoredMatrix {
  /** As saved; may predate roles or sections added since (those take their defaults). */
  matrix: unknown;
  updatedById: string | null;
  updatedAt: Date;
}

export interface AccessMatrixStorePort {
  load(): Promise<StoredMatrix | null>;
  save(value: StoredMatrix): Promise<void>;
}

export interface NameLookupPort {
  names(ids: string[]): Promise<Map<string, string>>;
}

/**
 * A saved matrix, completed with today's defaults for any role or section it does not know (added
 * after it was saved), invalid cells dropped. Admin is always everything.
 */
export function complete(saved: unknown): PermissionMatrix {
  const src = (saved ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const out = {} as PermissionMatrix;
  for (const role of STAFF_ROLES) {
    const row = {} as PermissionRow;
    for (const section of SECTIONS) {
      const cell = permissionSchema.safeParse(src[role]?.[section]);
      row[section] =
        role === 'ADMIN'
          ? { level: 'EDIT', scope: 'ALL' }
          : role !== 'WORKER' && cell.success
            ? cell.data
            : DEFAULT_MATRIX[role][section];
    }
    out[role] = row;
  }
  return out;
}

export class AccessUseCases {
  private meta: { updatedById: string | null; updatedAt: Date | null } = {
    updatedById: null,
    updatedAt: null,
  };

  constructor(
    private readonly store: AccessMatrixStorePort,
    private readonly people: NameLookupPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** At start-up: what the Admin saved (or the defaults) becomes what every check reads. */
  async load(): Promise<void> {
    const saved = await this.store.load();
    if (!saved) return;
    useMatrix(complete(saved.matrix));
    this.meta = { updatedById: saved.updatedById, updatedAt: saved.updatedAt };
  }

  async get(): Promise<AccessMatrixDto> {
    const by = this.meta.updatedById
      ? (await this.people.names([this.meta.updatedById])).get(this.meta.updatedById)
      : undefined;
    return {
      matrix: currentMatrix(),
      updatedAt: this.meta.updatedAt?.toISOString() ?? null,
      updatedBy: this.meta.updatedById && by ? { id: this.meta.updatedById, name: by } : null,
    };
  }

  /** Admin only (the route says so). Applies at once to every request after it. */
  async save(actorId: string, matrix: PermissionMatrix): Promise<AccessMatrixDto> {
    const next = complete(matrix);
    // Settings holds this very screen: nobody but the Admin may be locked out of it by accident.
    if (!STAFF_ROLES.some((r) => r === 'ADMIN' || next[r].settings.level === 'EDIT'))
      throw AppError.badRequest('Keep at least the Admin on Settings.');
    const at = this.now();
    await this.store.save({ matrix: next, updatedById: actorId, updatedAt: at });
    useMatrix(next);
    this.meta = { updatedById: actorId, updatedAt: at };
    return this.get();
  }

  /** The caller's own row (their menu). */
  mine(role: RoleName): PermissionRow {
    return Object.fromEntries(
      SECTIONS.map((s) => [s, permissionOf(currentMatrix(), role, s)]),
    ) as PermissionRow;
  }

  /** Back to exactly how access worked before the matrix. */
  reset(actorId: string): Promise<AccessMatrixDto> {
    return this.save(actorId, DEFAULT_MATRIX);
  }
}
