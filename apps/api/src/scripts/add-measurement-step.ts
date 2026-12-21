import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import type { AppContainers } from '@/container.js';
import { TodoMasterModel, TodoModel } from '@/modules/todos/infrastructure/todo.schemas.js';
import { DEFAULT_TODO_MASTER, type MasterTodoDto } from '@vastu/contracts';
import { createApp } from '../app.js';

/**
 * One-time: puts the Measurement step into saved master to-do lists, and into open projects whose
 * design is not approved yet. Lists what it would do; `--apply` does it.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/add-measurement-step.ts [--apply]
 */
const apply = process.argv.includes('--apply');

async function main() {
  await mongoose.connect(env.MONGO_URI);
  let containers: AppContainers | undefined;
  createApp({ onContainers: (c) => (containers = c) });
  const { access, identity, todos } = containers!;
  await access.load();

  const step = DEFAULT_TODO_MASTER.items.find((i) => i.measurement)!;
  for (const doc of await TodoMasterModel.find()) {
    const items = doc.items as MasterTodoDto[];
    if (items.some((i) => i.measurement || i.key === step.key)) continue;
    console.log(`master list "${doc.name ?? doc._id}": add Measurement`);
    if (!apply) continue;
    doc.items = [
      step,
      ...items.map((i) =>
        i.key === 'DESIGN_APPROVED' ? { ...i, waitsFor: [...i.waitsFor, step.key] } : i,
      ),
    ];
    await doc.save();
  }

  const designs = await TodoModel.find({
    'system.key': 'DESIGN_APPROVED',
    completedAt: null,
    deletedAt: null,
  }).lean();
  const [adminId] = await identity.contract.getActiveAdminIds();
  console.log(`${designs.length} project(s) with the design not approved yet (closed ones are skipped):`);
  for (const d of designs) {
    const id = String(d.projectId);
    if (!apply) {
      console.log(`  - ${id}`);
      continue;
    }
    try {
      console.log(`  ${(await todos.contract.addMeasurementStep(id, adminId!)) ? 'added' : 'left'}: ${id}`);
    } catch (error) {
      console.log(`  FAILED: ${id}: ${String(error)}`);
      process.exitCode = 1;
    }
  }
}

main()
  .catch((error) => {
    console.error(String(error));
    process.exitCode = 1;
  })
  // Events (chat lines, notifications) finish before the connection closes.
  .finally(() => setTimeout(() => void mongoose.disconnect().then(() => process.exit()), 8000));
