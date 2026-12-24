/**
 * Loads a stock sheet from this machine, with the same rules as Products → Import.
 * Preview unless `--apply`. `--as <phone>` names the staff member the opening stock is recorded to.
 *   tsx src/scripts/import-stock.ts <file.xlsx> [--as <phone> --apply]
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { buildAuditContainer } from '@/modules/audit/audit.container.js';
import { StockImportService } from '@/modules/inventory/application/usecases/importStock.usecases.js';
import { CreateMasterUseCase } from '@/modules/inventory/application/usecases/masters.usecases.js';
import { ProductService } from '@/modules/inventory/application/usecases/products.usecases.js';
import { MongoMasterRepository } from '@/modules/inventory/infrastructure/mongoMaster.adapter.js';
import { MongoProductRepository, MongoStockEngine } from '@/modules/inventory/infrastructure/mongoProduct.adapter.js';
import { readStockSheet } from '@/modules/inventory/infrastructure/stockSheet.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';

async function main() {
  const file = process.argv[2];
  const phone = process.argv.includes('--as') ? process.argv[process.argv.indexOf('--as') + 1] : undefined;
  const apply = process.argv.includes('--apply');
  if (!file) throw new Error('Give the .xlsx file.');
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  const db = mongoose.connection.db!;
  console.log(`database ${db.databaseName} (${/127\.0\.0\.1|localhost/.test(uri) ? 'local copy' : 'REMOTE'}), ${apply ? 'APPLY' : 'preview'}`);

  const user = phone ? await db.collection('users').findOne({ phone, role: { $ne: 'CUSTOMER' }, active: true }) : null;
  if (apply && !user) throw new Error('--apply needs --as <phone of an active staff member>');

  const identity = {
    getUserSummaries: async () => (user ? [{ id: String(user._id), name: String(user['name']) }] : []),
  };
  const { contract: audit } = buildAuditContainer({ identity } as never);
  const masters = new MongoMasterRepository();
  const repo = new MongoProductRepository();
  const engine = new MongoStockEngine();
  const now = () => new Date();
  const products = new ProductService({
    products: repo,
    masters,
    engine,
    audit,
    now,
    // No pictures in a stock sheet.
    storage: {} as StoragePort,
    users: { find: async () => [] },
  });
  const service = new StockImportService({ products, repo, masters, engine, now, createMaster: new CreateMasterUseCase(masters, audit) });
  const rows = await readStockSheet(await readFile(file));

  const p = await service.preview(rows);
  console.log(`rows ${p.rows}: ${p.items.length} products, ${p.variants} variants, ${p.quantity} in stock`);
  console.log(`new: ${p.newBrands.length} brands, ${p.newCategories.length} categories, ${p.newUnits.length} units, ${p.newRacks.length} racks`);
  console.log(`already there and skipped: ${p.existing.length}`);
  for (const i of p.issues) console.log(`  row ${i.line}: ${i.message}`);

  if (apply) {
    const actor = { id: String(user!._id), role: String(user!['role']) };
    let created = 0;
    for (;;) {
      const r = await service.commit(actor, rows);
      created += r.created;
      for (const f of r.failed) console.log(`  failed ${f.name}: ${f.message}`);
      console.log(`added ${created}, remaining ${r.remaining}`);
      if (r.remaining === 0 || r.created === 0) break;
    }
  } else console.log('Nothing was changed.');
  await mongoose.disconnect();
}

main().catch(async (err: unknown) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
