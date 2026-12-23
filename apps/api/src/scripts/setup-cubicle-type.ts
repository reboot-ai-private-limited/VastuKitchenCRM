import mongoose from 'mongoose';
import { DEFAULT_PRODUCT_TYPES, DEFAULT_PROJECT_TYPE_ID } from '@vastu/contracts';
import { env } from '@/config/env.js';
import { MongoProductTypeRepository } from '@/modules/settings/infrastructure/mongoProductType.adapter.js';
import { MongoTodoMasterRepository } from '@/modules/todos/infrastructure/mongoTodo.adapters.js';

/**
 * ONE-OFF, safe to run again. Sets up the two kinds of project:
 *  - the product interest "Toilet Cubicle";
 *  - the project type "Cubicle", with a copy of the original to-do list (edit it in Settings);
 *  - the original type renamed "Normal", suggested by every interest except Cubicle.
 *
 *   pnpm --filter @vastu/api setup:cubicle          # report only
 *   pnpm --filter @vastu/api setup:cubicle --yes    # do it
 */
const INTEREST = { key: 'TOILET_CUBICLE', name: 'Toilet Cubicle' };
const TYPE_ID = 'cubicle';

async function main() {
  const apply = process.argv.includes('--yes');
  await mongoose.connect(env.MONGO_URI);
  const products = new MongoProductTypeRepository();
  const todos = new MongoTodoMasterRepository();

  const saved = await products.findAll();
  const known = saved.length > 0 ? saved : DEFAULT_PRODUCT_TYPES;
  const interest =
    saved.find((t) => t.key === 'CUBICLE' || t.name.toLowerCase() === INTEREST.name.toLowerCase()) ??
    INTEREST;
  const others = known.map((t) => t.key).filter((k) => k !== interest.key);
  const types = await todos.listTypes();
  const cubicle = types.find((t) => t.id === TYPE_ID || t.name.toLowerCase() === 'cubicle');

  if (apply) {
    // The built-in list must be saved before a new one is added to it.
    await products.insertMissing([...(saved.length > 0 ? [] : DEFAULT_PRODUCT_TYPES), interest]);
    // Only the first time: later runs leave what the Admin has since changed in Settings.
    if (!cubicle) {
      await todos.createType({
        id: TYPE_ID,
        name: 'Cubicle',
        interestKeys: [interest.key],
        master: await todos.get(DEFAULT_PROJECT_TYPE_ID),
      });
      await todos.updateType(DEFAULT_PROJECT_TYPE_ID, { name: 'Normal', interestKeys: others });
    }
  }

  console.warn(
    `Database: ${mongoose.connection.name}\n` +
      `  interest "${interest.name}": ${saved.some((t) => t.key === interest.key) ? 'already there' : 'to add'}\n` +
      `  project type "Cubicle": ${cubicle ? 'already there, left as it is' : 'to add, with a copy of the to-dos'}\n` +
      (cubicle
        ? '  original type: left as it is\n'
        : `  original type: "Normal", suggested by ${others.join(', ')}\n`) +
      (apply ? 'Done.' : 'Nothing was changed. Run with --yes to apply.'),
  );
  await mongoose.disconnect();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
