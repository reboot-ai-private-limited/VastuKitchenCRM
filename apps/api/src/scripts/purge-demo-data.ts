/**
 * One-off clean-up of the demo data (2026-12-24): three Admin accounts, every unassigned lead,
 * every project, all inventory, and the files nothing points at any more.
 *
 * Dry run unless `--apply`. Back up first.
 *   tsx src/scripts/purge-demo-data.ts                                   # records
 *   tsx src/scripts/purge-demo-data.ts --files --backup <dir>            # stored files, after the records
 */
import 'dotenv/config';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { DeleteObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import mongoose from 'mongoose';

const apply = process.argv.includes('--apply');
const filesStep = process.argv.includes('--files');
const backupDir = process.argv[process.argv.indexOf('--backup') + 1];

/** Who goes, by id; the name is checked too, so another database cannot lose the wrong person. */
const ADMINS: Record<string, string> = {
  '6af5bdf32b3cb8f1195925c6': 'Owner',
  '6af5bef9e1b468eb9eba0ef9': 'Arjit Das',
  '6b13b54887c59a9279e2e619': 'Prodip Sengupta',
};

/** Emptied completely: everything that belongs to a project or to stock. */
const EMPTIED = [
  'projects',
  'todos',
  'todolists',
  'todocomments',
  'project_boq',
  'project_ops',
  'projectoperations',
  'projectposts',
  'projectcomments',
  'projectactivities',
  'projectvalueentries',
  'docfiles',
  'docfolders',
  'complaints',
  'gate_passes',
  'gate_pass_projects',
  'gate_pass_counters',
  'inventory_products',
  'inventory_quants',
  'inventory_moves',
  'inventory_transfers',
  'inventory_purchase_orders',
  'inventory_receipts',
  'inventory_sales_orders',
  'inventory_deliveries',
  'inventory_returns',
  'inventory_return_locks',
  'inventory_cut_pieces',
  'inventory_counters',
  'stock_items',
  'stock_movements',
];

const oid = (v: unknown) => String(v);
/** Ids are stored as ObjectIds in some collections and as text in others. */
const either = (ids: string[]) => [...ids, ...ids.map((i) => new mongoose.Types.ObjectId(i))];

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  const db = mongoose.connection.db!;
  const local = /127\.0\.0\.1|localhost/.test(uri);
  console.log(`database ${db.databaseName} (${local ? 'local copy' : 'REMOTE'}), ${apply ? 'APPLY' : 'dry run'}`);
  if (filesStep) await purgeFiles(db, local);
  else await purgeRecords(db);
  await mongoose.disconnect();
}

async function purgeRecords(db: mongoose.mongo.Db) {
  const col = (n: string) => db.collection(n);

  const admins: string[] = [];
  for (const [id, name] of Object.entries(ADMINS)) {
    const u = await col('users').findOne({ _id: new mongoose.Types.ObjectId(id) });
    if (!u) continue;
    if (u['name'] !== name || u['role'] !== 'ADMIN') throw new Error(`${id} is not Admin ${name}`);
    admins.push(id);
  }
  const superLeft = await col('users').countDocuments({
    role: 'ADMIN',
    active: true,
    isLead: true,
    _id: { $nin: admins.map((i) => new mongoose.Types.ObjectId(i)) },
  });
  if (superLeft === 0) throw new Error('This would leave no Super admin.');

  const leadDocs = await col('leads').find({ assignedToId: null }).toArray();
  const leads = leadDocs.map((l) => oid(l._id));
  // A customer account goes only when every lead of theirs goes.
  const customers: string[] = [];
  for (const l of leadDocs) {
    if (!l['customerId']) continue;
    const id = oid(l['customerId']);
    const kept = await col('leads').countDocuments({
      customerId: { $in: either([id]) },
      assignedToId: { $ne: null },
    });
    const isCustomer = await col('users').countDocuments({ _id: new mongoose.Types.ObjectId(id), role: 'CUSTOMER' });
    if (!kept && isCustomer) customers.push(id);
  }
  const people = [...admins, ...customers];
  const projects = (await col('projects').find().toArray()).map((p) => oid(p._id));
  console.log(`admins ${admins.length}, unassigned leads ${leads.length}, their customers ${customers.length}, projects ${projects.length}`);

  const keptLeads = (await col('leads').find({ assignedToId: { $ne: null } }).toArray()).map((l) => oid(l._id));

  const rules: Array<[string, object]> = [
    ['users', { _id: { $in: people.map((i) => new mongoose.Types.ObjectId(i)) } }],
    ...['sessions', 'devices', 'signins', 'whatsapp_read_states'].map(
      (n): [string, object] => [n, { userId: { $in: either(people) } }],
    ),
    ['customerinvites', { customerId: { $in: either(customers) } }],
    ['customerbillings', { customerId: { $in: either(customers) } }],
    ['leads', { _id: { $in: leads.map((i) => new mongoose.Types.ObjectId(i)) } }],
    ...['leadactivities', 'leadvisits', 'leaddesigns', 'leadcalls', 'leaddocfiles', 'leaddocfolders'].map(
      (n): [string, object] => [n, { leadId: { $in: either(leads) } }],
    ),
    ['notifications', {
      $or: [
        { userId: { $in: either(people) } },
        { 'ref.kind': { $in: ['PROJECT', 'TODO', 'OPS', 'COMPLAINT', 'PROPOSAL'] } },
        { 'ref.id': { $in: either(leads) } },
      ],
    }],
    ['ai_knowledge_chunks', {
      $or: [
        { leadId: { $in: either(leads) } },
        { projectId: { $ne: null } },
        { entityId: { $in: either([...leads, ...projects, ...people]) } },
        // Left behind by records deleted earlier.
        { leadId: { $nin: [null, ...either(keptLeads)] } },
        ...((await col('proposals').countDocuments({})) === 0 ? [{ sourceType: 'PROPOSAL' }] : []),
      ],
    }],
    ...EMPTIED.map((n): [string, object] => [n, {}]),
    ['inventory_masters', {
      $or: [
        { kind: { $in: ['location', 'vendor', 'brand', 'category'] } },
        { kind: 'unit', name: 'test' },
      ],
    }],
  ];

  const exists = new Set((await db.listCollections().toArray()).map((c) => c.name));
  for (const [name, filter] of rules) {
    if (!exists.has(name)) continue;
    const n = await col(name).countDocuments(filter);
    if (!n) continue;
    const total = await col(name).countDocuments({});
    console.log(`  ${name.padEnd(28)} remove ${String(n).padStart(5)}   keep ${total - n}`);
    if (apply) await col(name).deleteMany(filter);
  }

  if (!apply) return console.log('Nothing was changed.');
  // What still mentions a removed id, so nothing is left dangling unnoticed.
  const gone = [...people, ...leads, ...projects];
  for (const name of exists) {
    if (/^(audit_logs|hr_audit|ai_)/.test(name)) continue;
    let hits = 0;
    for await (const doc of col(name).find({})) {
      const text = JSON.stringify(doc);
      if (gone.some((id) => text.includes(id))) hits++;
    }
    if (hits) console.log(`  still mentioned in ${name}: ${hits}`);
  }
}

async function purgeFiles(db: mongoose.mongo.Db, local: boolean) {
  const { S3_BUCKET: Bucket, S3_REGION: region, STORAGE_ROOT_FOLDER: root } = process.env;
  if (!Bucket || !region || !root) throw new Error('S3 is not configured');
  if (apply && local) throw new Error('Files are only deleted when checked against the live database.');
  if (!backupDir || !existsSync(backupDir)) throw new Error('Give --backup <folder of the downloaded files>');

  const s3 = new S3Client({ region });
  const objects: Array<{ key: string; size: number }> = [];
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: `${root}/`, ContinuationToken: token }));
    for (const o of page.Contents ?? []) objects.push({ key: o.Key!, size: o.Size ?? 0 });
    token = page.NextContinuationToken;
  } while (token);

  let mentions = '';
  for (const { name } of await db.listCollections().toArray()) {
    if (/^(audit_logs|ai_|sessions|notifications)/.test(name)) continue;
    for await (const doc of db.collection(name).find({})) mentions += JSON.stringify(doc);
  }
  const stale = objects.filter((o) => !mentions.includes(o.key.replace(/\.[^./]+$/, '')));
  console.log(`files ${objects.length}, still used ${objects.length - stale.length}, stale ${stale.length}`);
  for (const o of objects) if (!stale.includes(o)) console.log('  keep', o.key);

  for (const o of stale) {
    const copy = path.join(backupDir, o.key);
    if (!existsSync(copy) || statSync(copy).size !== o.size) throw new Error(`Not backed up: ${o.key}`);
  }
  if (!apply) return console.log('Nothing was deleted.');
  for (const o of stale) await s3.send(new DeleteObjectCommand({ Bucket, Key: o.key }));
  console.log(`deleted ${stale.length} files`);
}

main().catch(async (err: unknown) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
