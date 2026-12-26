/**
 * Moves existing products to unit-decided cutting, size fields and box packs.
 *
 *   tsx src/scripts/migrate-units-and-sizes.ts --preview <out.xlsx>
 *   tsx src/scripts/migrate-units-and-sizes.ts --apply <corrected.xlsx> --as <phone>
 *
 * Preview changes nothing. Correct the file, then apply it. Take a backup before applying.
 */
import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { buildAuditContainer } from '@/modules/audit/audit.container.js';
import { CreateMasterUseCase, UpdateMasterUseCase } from '@/modules/inventory/application/usecases/masters.usecases.js';
import { UnitMigrationService } from '@/modules/inventory/application/usecases/migrateUnits.usecases.js';
import { ProductService } from '@/modules/inventory/application/usecases/products.usecases.js';
import { readMigrationSheet, writeMigrationSheet } from '@/modules/inventory/infrastructure/migrationSheet.js';
import { MongoCutPieceRepository } from '@/modules/inventory/infrastructure/mongoCutPiece.adapter.js';
import { MongoMasterRepository } from '@/modules/inventory/infrastructure/mongoMaster.adapter.js';
import { MongoProductRepository, MongoStockEngine } from '@/modules/inventory/infrastructure/mongoProduct.adapter.js';
import { MongoPurchaseRepository } from '@/modules/inventory/infrastructure/mongoPurchase.adapter.js';
import { MongoSalesRepository } from '@/modules/inventory/infrastructure/mongoSales.adapter.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';

const after = (flag: string) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);

async function main() {
  const out = after('--preview');
  const file = after('--apply');
  const phone = after('--as');
  if (!out === !file) throw new Error('Give either --preview <out.xlsx> or --apply <corrected.xlsx> --as <phone>.');
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  const db = mongoose.connection.db!;
  console.log(`database ${db.databaseName} (${/127\.0\.0\.1|localhost/.test(uri) ? 'local copy' : 'REMOTE'}), ${file ? 'APPLY' : 'preview'}`);

  const user = phone ? await db.collection('users').findOne({ phone, role: { $ne: 'CUSTOMER' }, active: true }) : null;
  if (file && !user) throw new Error('--apply needs --as <phone of an active staff member>');

  const identity = { getUserSummaries: async () => (user ? [{ id: String(user._id), name: String(user['name']) }] : []) };
  const { contract: audit } = buildAuditContainer({ identity } as never);
  const masters = new MongoMasterRepository();
  const repo = new MongoProductRepository();
  const engine = new MongoStockEngine();
  const sales = new MongoSalesRepository();
  const cutPieces = new MongoCutPieceRepository();
  const now = () => new Date();
  const products = new ProductService({
    products: repo,
    masters,
    engine,
    audit,
    now,
    // Pictures are neither added nor removed here; only their addresses are asked for.
    storage: { rootFolder: '', imageUrls: () => ({ url: '', thumbUrl: '' }), deleteAsset: async () => undefined } as unknown as StoragePort,
    users: { find: async () => [] },
    cutInUse: async (ids) => (await cutPieces.availableFor(ids, 0)).length > 0 || (await sales.hasOpenCutLines(ids)),
  });
  const service = new UnitMigrationService({
    products,
    repo,
    masters,
    engine,
    sales,
    purchases: new MongoPurchaseRepository(),
    createMaster: new CreateMasterUseCase(masters, audit),
    updateMaster: new UpdateMasterUseCase(masters, audit, (actor, unitId) => products.followUnit(actor, unitId)),
    now,
  });

  if (out) {
    const rows = await service.preview();
    await writeFile(out, await writeMigrationSheet(rows), { flag: 'wx' });
    console.log(`${rows.length} rows written to ${out}. Nothing was changed.`);
  } else {
    const r = await service.apply({ id: String(user!._id), role: String(user!['role']) }, await readMigrationSheet(await readFile(file!)));
    console.log(`changed ${r.changed.length} products, ${r.converted.length} of them from boxes to pieces`);
    for (const s of r.skipped) console.log(`  skipped ${s.item}: ${s.reason}`);
  }
  await mongoose.disconnect();
}

main().catch(async (err: unknown) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
