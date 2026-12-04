import type { AccessMatrixDto, PermissionMatrix } from '@vastu/contracts';

/** The only thing another module may import from `access/`. */
export interface AccessPublicContract {
  getMatrix(): Promise<AccessMatrixDto>;
  saveMatrix(actorId: string, matrix: PermissionMatrix): Promise<AccessMatrixDto>;
}
