import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import type { AppContainers } from '@/container.js';
import { OpsModel } from '@/modules/operations/infrastructure/ops.schema.js';
import { createApp } from '../app.js';

/**
 * One-time: moves every open project still run by hand in Production onto locked to-dos, keeping
 * finished steps, dates and files. Lists what it would do; `--apply` does it, after saving a copy
 * of the affected data. `--only=<part of a project name>` limits it.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/move-to-todos.ts [--only=Ghosh] [--apply]
 */
const apply = process.argv.includes('--apply');
const only = process.argv
  .find((a) => a.startsWith('--only='))
  ?.slice(7)
  .toLowerCase();

async function main() {
  await mongoose.connect(env.MONGO_URI);
  let containers: AppContainers | undefined;
  createApp({ onContainers: (c) => (containers = c) });
  const { access, identity, todos } = containers!;
  await access.load();

  const records = await OpsModel.find({ fromTodos: { $ne: true } }).lean();
  const ids = records.map((r) => String(r.projectId));
  const raw = await mongoose.connection
    .collection('projects')
    .find({ _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } })
    .toArray();
  const chosen = raw.filter(
    (p) => p['stage'] !== 'CLOSED' && (!only || String(p['name']).toLowerCase().includes(only)),
  );
  console.log(`${chosen.length} project(s) to move:`);
  for (const p of chosen) console.log(`  - ${String(p['name'])}`);
  if (!apply || chosen.length === 0) return;

  // A copy of everything this touches, in case a project has to be put back.
  const dir = join(homedir(), 'vastukitchen-backups', new Date().toISOString().replace(/:/g, '-'));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const names = (await mongoose.connection.db!.listCollections().toArray()).map((c) => c.name);
  const projectIds = chosen.map((p) => p._id);
  for (const name of names) {
    const rows = await mongoose.connection
      .collection(name)
      .find(name === 'projects' ? { _id: { $in: projectIds } } : { projectId: { $in: [...projectIds, ...projectIds.map(String)] as never[] } })
      .toArray();
    if (rows.length > 0)
      writeFileSync(join(dir, `${name}.json`), mongoose.mongo.BSON.EJSON.stringify(rows), {
        mode: 0o600,
      });
  }
  console.log(`Copy saved in ${dir}`);

  const [adminId] = await identity.contract.getActiveAdminIds();
  for (const p of chosen) {
    try {
      await todos.contract.adoptProduction(String(p._id), adminId!);
      console.log(`moved: ${String(p['name'])}`);
    } catch (error) {
      console.log(`FAILED: ${String(p['name'])}: ${String(error)}`);
      process.exitCode = 1;
    }
  }
}

main()
  .catch((error) => {
    console.error(String(error));
    process.exitCode = 1;
  })
  // Events (chat lines, Docs, notifications) finish before the connection closes.
  .finally(() => setTimeout(() => void mongoose.disconnect().then(() => process.exit()), 8000));
