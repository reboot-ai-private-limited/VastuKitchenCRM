/* eslint-disable @typescript-eslint/no-explicit-any */
import { env } from '@/config/env.js';

/**
 * Adds demo Inventory data (warehouse and racks, vendors, brands, categories, about 20 products with
 * variants, a few with low or no stock, one purchase order half-received and one confirmed sales
 * order) to a database that already exists. Safe to run again: anything whose name or code exists is
 * left alone. Needs the API running and an Admin sign-in.
 *
 *   pnpm --filter @vastu/api seed:inventory
 *   (DEMO_ADMIN_PHONE / DEMO_ADMIN_PASSWORD, default: the demo owner)
 */
const API = process.env['DEMO_API_URL'] ?? `http://localhost:${env.PORT}/api`;
let token = '';

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Client': 'mobile',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message ?? ''}`);
  return json.data;
}

const masters = async (kind: string): Promise<any[]> =>
  (await call('GET', `/inventory/masters?kind=${kind}&pageSize=100`)).items;

/** The master with this name, made if it is missing. */
async function ensure(kind: string, name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const found = (await masters(kind)).find((m) => m.name === name);
  if (found) return found.id;
  return (await call('POST', '/inventory/masters', { kind, name, ...extra })).id;
}

// [name, category, vendor, unit, gst%, minLevel, [variant: code, brand, size, colour, dimension, cost, sale, opening]]
type V = [string, string | null, string | null, string | null, string | null, number, number, number];
const PRODUCTS: [string, string, string, string, number, number, V[]][] = [
  ['Plywood BWP', 'Boards', 'Shree Timber Traders', 'sheet', 18, 15, [
    ['PLY-BWP-18', 'Century', '18 mm', null, '8 x 4 ft', 2650, 3200, 60],
    ['PLY-BWP-12', 'Century', '12 mm', null, '8 x 4 ft', 1900, 2350, 8],
    ['PLY-BWP-6', 'Greenply', '6 mm', null, '8 x 4 ft', 1100, 1400, 0],
  ]],
  ['MDF board 8x6', 'Boards', 'Shree Timber Traders', 'sheet', 18, 5, [
    ['MDF-86-18', 'Century', '18 mm', null, '8 x 6 ft', 2900, 3500, 12],
  ]],
  ['Laminate 1 mm', 'Laminates', 'Shree Timber Traders', 'sheet', 18, 10, [
    ['LAM-WHT', 'Merino', '1 mm', 'Gloss white', '8 x 4 ft', 1250, 1600, 40],
    ['LAM-WAL', 'Merino', '1 mm', 'Walnut', '8 x 4 ft', 1350, 1750, 22],
    ['LAM-GRY', 'Greenlam', '1 mm', 'Slate grey', '8 x 4 ft', 1400, 1800, 6],
  ]],
  ['Soft-close hinge', 'Hardware', 'Hettich India', 'pcs', 18, 100, [
    ['HNG-SC-35', 'Hettich', '35 mm', 'Nickel', null, 85, 140, 400],
    ['HNG-SC-35B', 'Hettich', '35 mm', 'Black', null, 95, 155, 60],
    ['HNG-CRN', 'Hafele', 'Corner', 'Nickel', null, 120, 190, 0],
  ]],
  ['Telescopic channel', 'Hardware', 'Hettich India', 'pcs', 18, 40, [
    ['CHN-350', 'Ebco', '350 mm', 'Zinc', null, 180, 280, 120],
    ['CHN-450', 'Ebco', '450 mm', 'Zinc', null, 215, 330, 90],
    ['CHN-550', 'Ebco', '550 mm', 'Zinc', null, 250, 390, 18],
  ]],
  ['Handle', 'Hardware', 'Hafele Sales', 'pcs', 18, 50, [
    ['HDL-128-SS', 'Hafele', '128 mm', 'Steel', null, 110, 190, 150],
    ['HDL-160-BLK', 'Hafele', '160 mm', 'Matt black', null, 140, 240, 70],
    ['HDL-160-GLD', 'Hafele', '160 mm', 'Gold', null, 170, 290, 0],
  ]],
  ['Edge band tape', 'Fittings', 'Shree Timber Traders', 'm', 18, 300, [
    ['EDG-WHT', 'Rehau', '22 mm', 'White', null, 6, 10, 1200],
    ['EDG-WAL', 'Rehau', '22 mm', 'Walnut', null, 7, 11, 900],
  ]],
  ['Kitchen sink', 'Appliances', 'Hafele Sales', 'pcs', 18, 3, [
    ['SNK-SGL', 'Franke', 'Single bowl', 'Steel', '24 x 18 in', 6200, 8900, 6],
    ['SNK-DBL', 'Franke', 'Double bowl', 'Steel', '32 x 18 in', 9800, 13900, 2],
  ]],
  ['Chimney', 'Appliances', 'Hafele Sales', 'pcs', 18, 2, [
    ['CHM-60', 'Hafele', '60 cm', 'Black glass', null, 14500, 19900, 4],
    ['CHM-90', 'Hafele', '90 cm', 'Black glass', null, 17500, 23900, 0],
  ]],
  ['Wire basket', 'Fittings', 'Hettich India', 'pcs', 18, 6, [
    ['BSK-CUT', 'Ebco', 'Cutlery', 'Steel', '450 mm', 1450, 2300, 12],
    ['BSK-THL', 'Ebco', 'Thali', 'Steel', '600 mm', 2900, 4400, 9],
  ]],
  ['PU adhesive', 'Fittings', 'Shree Timber Traders', 'litre', 18, 10, [
    ['ADH-5L', 'Fevicol', '5 litre', null, null, 780, 1050, 14],
    ['ADH-20L', 'Fevicol', '20 litre', null, null, 2900, 3700, 5],
  ]],
];

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Demo data is never seeded in production.');
  const login = await call('POST', '/identity/auth/login', {
    phone: process.env['DEMO_ADMIN_PHONE'] ?? '9000000001',
    password: process.env['DEMO_ADMIN_PASSWORD'] ?? 'demo-admin-123',
  });
  token = login.accessToken;

  const wh = await ensure('warehouse', 'Main Warehouse', { shortName: 'MAIN', address: 'Factory, Salt Lake, Kolkata' });
  const rackA = await ensure('location', 'Rack A (boards)', { parentId: wh });
  const rackB = await ensure('location', 'Rack B (hardware)', { parentId: wh });
  const vendors = new Map<string, string>();
  for (const v of ['Shree Timber Traders', 'Hettich India', 'Hafele Sales'])
    vendors.set(v, await ensure('vendor', v, { gstin: null, phone: null }));
  const brands = new Map<string, string>();
  for (const b of new Set(PRODUCTS.flatMap((p) => p[6].map((v) => v[1]).filter(Boolean) as string[])))
    brands.set(b, await ensure('brand', b));
  const cats = new Map<string, string>();
  for (const c of new Set(PRODUCTS.map((p) => p[1]))) cats.set(c, await ensure('category', c));
  const units = new Map((await masters('unit')).map((u) => [u.shortName, u.id]));
  const gsts = new Map((await masters('gst')).map((g) => [g.percent, g.id]));

  const have = new Set<string>();
  for (let page = 1; ; page++) {
    const r = await call('GET', `/inventory/products?page=${page}&pageSize=100&includeArchived=true`);
    for (const p of r.items) have.add(p.name);
    if (page >= r.totalPages) break;
  }

  let made = 0;
  for (const [name, cat, vendor, unit, gst, minLevel, variants] of PRODUCTS) {
    if (have.has(name)) continue;
    await call('POST', '/inventory/products', {
      name,
      categoryId: cats.get(cat),
      unitId: units.get(unit),
      gstId: gsts.get(gst),
      vendorId: vendors.get(vendor),
      minLevel,
      openingLocationId: cat === 'Boards' || cat === 'Laminates' ? rackA : rackB,
      variants: variants.map(([code, brand, size, color, dimension, costPrice, salePrice, openingQuantity]) => ({
        code,
        brandId: brand ? brands.get(brand) : null,
        size,
        color,
        dimension,
        costPrice,
        salePrice,
        openingQuantity,
      })),
    });
    made++;
  }
  // Screws counted singly and bought by the box of 400.
  if (!have.has('Screw 19 mm')) {
    const boxId = await ensure('unit', 'Box', { shortName: 'box' });
    await call('POST', '/inventory/products', {
      name: 'Screw 19 mm',
      categoryId: cats.get('Hardware'),
      unitId: units.get('pcs'),
      priceUnitId: boxId,
      gstId: gsts.get(18),
      vendorId: vendors.get('Hettich India'),
      minLevel: 400,
      salePrice: 220,
      costPrice: 170,
      openingLocationId: rackB,
      variants: [{ code: 'SCR-19', brandId: null, size: '19 mm', color: null, dimension: null, packs: [{ unitId: boxId, size: 400 }], openingQuantity: 1000 }],
    });
  }
  console.log(`Inventory demo data: ${made} products added (${PRODUCTS.length - made} already there).`);

  // One purchase order half-received and one confirmed sales order, so incoming / reserved show up.
  const orders = (await call('GET', '/inventory/purchase-orders?pageSize=1')).total;
  if (orders === 0) {
    const all = (await call('GET', '/inventory/products?pageSize=100')).items;
    const variant = (code: string) => all.flatMap((p: any) => p.variants).find((v: any) => v.code === code).id;
    const po = await call('POST', '/inventory/purchase-orders', {
      vendorId: vendors.get('Shree Timber Traders'),
      note: 'Demo: board restock',
      lines: [
        { variantId: variant('PLY-BWP-12'), quantity: 40, unitPrice: 1900 },
        { variantId: variant('PLY-BWP-6'), quantity: 30, unitPrice: 1100 },
      ],
    });
    const confirmed = await call('POST', `/inventory/purchase-orders/${po.id}/confirm`);
    const receipt = await call('GET', `/inventory/receipts/${confirmed.receipts[0].id}`);
    await call('POST', `/inventory/receipts/${receipt.id}/validate`, {
      locationId: rackA,
      lines: receipt.lines.map((l: any) => ({ lineId: l.id, quantity: l.code === 'PLY-BWP-12' ? 25 : 0 })),
    });
    await call('POST', '/inventory/purchase-orders', {
      vendorId: vendors.get('Hafele Sales'),
      note: 'Demo: waiting for confirmation',
      lines: [{ variantId: variant('CHM-90'), quantity: 4, unitPrice: 17500 }],
    });
    // A sales order needs a customer record; reuse the demo one if an earlier run made it.
    const phone = '9000000099';
    const found = (await call('GET', `/customers?search=${phone}`)).items[0];
    const customer = found ?? (await call('POST', '/customers', { name: 'Demo customer', phone }));
    const so = await call('POST', '/inventory/sales-orders', {
      customer: { id: customer.id, name: customer.name, phone: customer.phone, address: null },
      note: 'Demo: kitchen order',
      lines: [
        { variantId: variant('HNG-SC-35'), quantity: 120, unitPrice: 140 },
        { variantId: variant('CHN-550'), quantity: 24, unitPrice: 390 },
        { variantId: variant('LAM-WHT'), quantity: 12, unitPrice: 1600 },
      ],
    });
    await call('POST', `/inventory/sales-orders/${so.id}/confirm`);
    console.log('Added a half-received purchase order, a quotation, and a confirmed sales order.');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
