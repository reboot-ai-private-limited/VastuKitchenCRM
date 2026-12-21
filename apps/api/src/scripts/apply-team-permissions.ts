/**
 * Brings an existing database in line with the new team rules. A saved permissions matrix keeps its
 * own cells when the built-in defaults change, so the changed ones are written here; and the sales
 * person of a lead joins its open projects.
 *
 * Dry run (default): prints what it would change. With `--apply`: changes it. Safe to run again.
 * Restart the API afterwards: it reads the matrix at start-up.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/apply-team-permissions.ts [--apply]
 */
import mongoose from 'mongoose';
import { DEFAULT_MATRIX, type Permission, type Section, type StaffRole } from '@vastu/contracts';
import { env } from '@/config/env.js';
import { AccessMatrixModel } from '@/modules/access/infrastructure/accessMatrix.schema.js';
import { UserModel } from '@/modules/identity/infrastructure/user.schema.js';
import { LeadModel } from '@/modules/leads/infrastructure/lead.schema.js';
import { ProjectModel } from '@/modules/projects/infrastructure/project.schema.js';

const CHANGED: ReadonlyArray<[StaffRole, Section]> = [
  ...(['TECHNICIAN', 'PRODUCTION', 'FACTORY', 'ACCOUNTS', 'DISPATCH', 'INSTALLATION'] as const).map(
    (role): [StaffRole, Section] => [role, 'leads'],
  ),
  ['OFFICE', 'whatsapp'],
  ['OFFICE', 'receipts'],
  ['OFFICE', 'deliveries'],
  ['OFFICE', 'moves'],
  ['FACTORY', 'warehouse'],
  ['FACTORY', 'receipts'],
  ['FACTORY', 'moves'],
  ['DISPATCH', 'warehouse'],
  ['DISPATCH', 'deliveries'],
  ['DISPATCH', 'gatePass'],
];

async function matrix(apply: boolean) {
  const doc = await AccessMatrixModel.findOne({ key: 'matrix' });
  if (!doc) return console.warn('No saved matrix: the new defaults already apply.');
  const saved = structuredClone(doc.matrix) as Record<string, Partial<Record<Section, Permission>>>;
  let changed = 0;
  for (const [role, section] of CHANGED) {
    const now = saved[role]?.[section];
    const next = DEFAULT_MATRIX[role][section];
    // A section that was never saved takes its default by itself.
    if (!now || (now.level === next.level && now.scope === next.scope)) continue;
    // Never take away Leads access the Admin chose to give.
    if (section === 'leads' && now.level !== 'NONE') continue;
    console.warn(`  ${role} · ${section}: ${now.level}/${now.scope} → ${next.level}/${next.scope}`);
    saved[role]![section] = next;
    changed += 1;
  }
  if (apply && changed) {
    doc.matrix = saved;
    doc.updatedAt = new Date();
    doc.markModified('matrix');
    await doc.save();
  }
  console.warn(`${apply ? 'Changed' : 'Would change'}: ${changed} permissions.`);
}

async function salesOwners(apply: boolean) {
  let changed = 0;
  for (const project of await ProjectModel.find({ stage: { $ne: 'CLOSED' }, leadId: { $ne: null } })) {
    const owner = (await LeadModel.findById(project.leadId, { assignedToId: 1 }).lean())?.assignedToId;
    if (!owner || project.memberIds.some((m) => String(m) === String(owner))) continue;
    const user = await UserModel.findOne({ _id: owner, active: true, role: { $ne: 'CUSTOMER' } }).lean();
    if (!user) continue;
    console.warn(`  ${project.name}: add ${user.name}`);
    changed += 1;
    if (apply) await ProjectModel.updateOne({ _id: project._id }, { $addToSet: { memberIds: owner } });
  }
  console.warn(`${apply ? 'Changed' : 'Would change'}: ${changed} projects.`);
}

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  await matrix(apply);
  await salesOwners(apply);
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
