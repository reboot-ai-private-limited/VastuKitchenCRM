import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { codeFor, planImport, type SheetRow } from '../../domain/stockImport.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts } from '../testing/fakes.js';
import { StockImportService } from './importStock.usecases.js';
import { CreateMasterUseCase } from './masters.usecases.js';
import { ProductService } from './products.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const row = (line: number, values: SheetRow['values']): SheetRow => ({ line, values });

async function setup() {
  const masters = new FakeMasters();
  const base = { address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null };
  await masters.create({ ...base, kind: 'warehouse', name: 'Main Warehouse', shortName: 'MAIN' });
  await masters.create({ ...base, kind: 'unit', name: 'Pieces', shortName: 'pcs' });
  const repo = new FakeProducts();
  const engine = new FakeEngine();
  const audit = new FakeAudit();
  const now = () => new Date('2026-12-24T10:00:00Z');
  const products = new ProductService({
    products: repo,
    masters,
    engine,
    audit,
    now,
    storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort,
    users: { find: async () => [] },
  });
  const service = new StockImportService({ products, repo, masters, engine, now, createMaster: new CreateMasterUseCase(masters, audit) });
  return { service, repo, engine, masters };
}

const rows = [
  row(2, { ITEM: 'HW_Hinge', BRAND: 'Acme', ARTICLE_NO: 'GET © 21.20', SIZE: '0', UNIT: 'PCS', LOCATION: 'R1/R2', CLOSE_STK: 10 }),
  row(3, { ITEM: 'hw_hinge', BRAND: 'Acme', ARTICLE_NO: 'GET © 21.20', SIZE: '8', UNIT: 'PCS', LOCATION: 'R1', CLOSE_STK: 5 }),
  row(4, { ITEM: 'HW_Hinge', BRAND: 'Acme', ARTICLE_NO: 'GET © 21.20', SIZE: '8', UNIT: 'PCS', LOCATION: 'R1', CLOSE_STK: 2 }),
  row(5, { ITEM: 'MDF BOARD', UNIT: 'SHEET', CLOSE_STK: 'abc' }),
  row(6, { ITEM: 'Wheel', UNIT: 'SET', CLOSE_STK: 3 }),
  row(7, { ITEM: 'Wheel', CLOSE_STK: 4 }),
];

describe('planning an import', () => {
  it('groups by item and unit, adds identical rows together and flags odd values', () => {
    const { products, issues } = planImport(rows);
    expect(products.map((p) => [p.name, p.category, p.variants.length])).toEqual([
      ['HW_Hinge', 'Hardware', 2],
      ['MDF BOARD', 'Boards', 1],
      ['Wheel (Set)', 'Uncategorised', 1],
      ['Wheel (Pieces)', 'Uncategorised', 1],
    ]);
    expect(products[0]!.variants[1]!.stock.get('R1')?.quantity).toBe(7);
    expect(issues.map((i) => i.line)).toEqual([4, 5]);
  });

  it('makes codes from the article number or the name, never twice', () => {
    const used = new Set<string>();
    expect(codeFor('GET © 21.20', 'x', used)).toBe('GET-21.20');
    expect(codeFor('get © 21.20', 'x', used)).toBe('GET-21.20-2');
    expect(codeFor(null, 'MDF Board', used)).toBe('MDF-BOARD');
  });
});

describe('importing', () => {
  it('adds the products with their stock, and a second upload changes nothing', async () => {
    const t = await setup();
    const preview = await t.service.preview(rows);
    expect(preview).toMatchObject({ variants: 5, quantity: 24, newBrands: ['Acme'], newRacks: ['Not assigned', 'R1'] });

    const first = await t.service.commit(actor, rows, 3);
    expect(first).toMatchObject({ created: 3, remaining: 1, failed: [] });
    const second = await t.service.commit(actor, rows, 3);
    expect(second).toMatchObject({ created: 1, remaining: 0, failed: [] });
    const again = await t.service.commit(actor, rows);
    expect(again).toMatchObject({ created: 0, remaining: 0 });
    expect((await t.service.preview(rows)).existing).toHaveLength(4);

    const total = (await t.engine.allQuants()).reduce((n, q) => n + q.qty, 0);
    expect(total).toBe(24);
  });
});
