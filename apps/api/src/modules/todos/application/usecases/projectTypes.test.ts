import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROJECT_TYPE_ID,
  DEFAULT_TODO_MASTER,
  expandWaits,
  todoMasterSchema,
  suggestProjectTypes,
  type ProjectTypeDto,
  type TodoMasterDto,
} from '@vastu/contracts';
import type { ProjectTypeRepositoryPort, TodoMasterRepositoryPort } from '../../domain/ports.js';
import { TodoMasterUseCase } from './plan.usecases.js';

class FakeMasters implements TodoMasterRepositoryPort, ProjectTypeRepositoryPort {
  types: ProjectTypeDto[] = [
    { id: DEFAULT_PROJECT_TYPE_ID, name: 'Kitchen', interestKeys: ['MODULAR_KITCHEN', 'FULL_HOME_INTERIOR'], archived: false, todoCount: 16 },
  ];
  lists = new Map<string, TodoMasterDto>();
  async get(id = DEFAULT_PROJECT_TYPE_ID) {
    return this.lists.get(id) ?? DEFAULT_TODO_MASTER;
  }
  async save(m: TodoMasterDto, id = DEFAULT_PROJECT_TYPE_ID) {
    this.lists.set(id, m);
  }
  async listTypes() {
    return this.types;
  }
  async findType(id: string) {
    return this.types.find((t) => t.id === id) ?? null;
  }
  async createType(i: { id: string; name: string; interestKeys: string[]; master: TodoMasterDto }) {
    const t = { id: i.id, name: i.name, interestKeys: i.interestKeys, archived: false, todoCount: i.master.items.length };
    this.types.push(t);
    this.lists.set(i.id, i.master);
    return t;
  }
  async updateType(id: string, patch: { name?: string; interestKeys?: string[]; archived?: boolean }) {
    const t = this.types.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, patch);
    return t;
  }
}
const admin = { id: 'a1', role: 'ADMIN' as const };

describe('project types', () => {
  it('adds a type as a copy of another list; editing one never touches the other', async () => {
    const repo = new FakeMasters();
    const uc = new TodoMasterUseCase(repo);
    const w = await uc.createType(admin, {
      name: 'Wardrobe',
      interestKeys: ['WARDROBE'],
      copyFromId: DEFAULT_PROJECT_TYPE_ID,
    });
    expect(w).toMatchObject({ id: 'wardrobe', todoCount: DEFAULT_TODO_MASTER.items.length });
    await uc.save(admin, 'wardrobe', { ...DEFAULT_TODO_MASTER, items: DEFAULT_TODO_MASTER.items.slice(0, 3) });
    expect((await uc.get(admin, 'wardrobe')).items).toHaveLength(3);
    expect((await uc.get(admin, DEFAULT_PROJECT_TYPE_ID)).items).toHaveLength(DEFAULT_TODO_MASTER.items.length);
  });

  it('adds a type with no to-dos unless a list is chosen to copy: empty means empty', async () => {
    const uc = new TodoMasterUseCase(new FakeMasters());
    const v = await uc.createType(admin, { name: 'Vanity', interestKeys: [] });
    expect(v).toMatchObject({ id: 'vanity', todoCount: 0 });
    expect((await uc.get(admin, 'vanity')).items).toHaveLength(0);
  });

  it('refuses a duplicate name, an unknown type, a non-admin, and archiving the original', async () => {
    const uc = new TodoMasterUseCase(new FakeMasters());
    await expect(uc.createType(admin, { name: 'kitchen', interestKeys: [] })).rejects.toThrow(/already exists/);
    await expect(uc.get(admin, 'nope')).rejects.toThrow(/not found/i);
    await expect(uc.createType({ id: 'u', role: 'SALES' }, { name: 'X', interestKeys: [] })).rejects.toThrow();
    await expect(uc.updateType(admin, DEFAULT_PROJECT_TYPE_ID, { archived: true })).rejects.toThrow(/original/);
  });

  it('any staff can list the types; the customer cannot', async () => {
    const uc = new TodoMasterUseCase(new FakeMasters());
    expect(await uc.listTypes({ id: 'u', role: 'SALES' })).toHaveLength(1);
    await expect(uc.listTypes({ id: 'c', role: 'CUSTOMER' })).rejects.toThrow();
  });
});

describe('suggesting projects from a lead\'s interests', () => {
  const types = [
    { id: 'default', name: 'Kitchen', interestKeys: ['MODULAR_KITCHEN', 'FULL_HOME_INTERIOR'], archived: false },
    { id: 'wardrobe', name: 'Wardrobe', interestKeys: ['WARDROBE', 'FULL_HOME_INTERIOR'], archived: false },
    { id: 'tv_unit', name: 'TV unit', interestKeys: ['TV_UNIT', 'FULL_HOME_INTERIOR'], archived: true },
  ];
  it('one interest gives one suggestion, several give several, none gives none', () => {
    expect(suggestProjectTypes(['WARDROBE'], types).map((t) => t.projectTypeId)).toEqual(['wardrobe']);
    expect(suggestProjectTypes(['MODULAR_KITCHEN', 'WARDROBE'], types).map((t) => t.projectTypeId)).toEqual(['default', 'wardrobe']);
    expect(suggestProjectTypes(['OTHER'], types)).toEqual([]);
  });
  it('a whole-home interest suggests every live type it is linked to, never an archived one', () => {
    expect(suggestProjectTypes(['FULL_HOME_INTERIOR'], types).map((t) => t.projectTypeId)).toEqual(['default', 'wardrobe']);
  });
});

describe('stages and parallel steps', () => {
  it('the built-in list is valid and Drilling and Clean open together after edge binding', () => {
    expect(todoMasterSchema.safeParse(DEFAULT_TODO_MASTER).success).toBe(true);
    const w = expandWaits(DEFAULT_TODO_MASTER.items);
    expect(w.get('BORING')).toEqual(['EDGE_BINDING']);
    expect(w.get('CLEANING')).toEqual(['EDGE_BINDING']);
    expect(w.get('PACKING')).toEqual(['BORING', 'CLEANING']);
  });

  it('"waits for a whole stage" becomes the keys of that stage, never the step itself', () => {
    const base = { waitsFor: [] as string[] };
    const items = [
      { key: 'A', ...base, stage: 'Production' },
      { key: 'B', ...base, stage: 'Production' },
      { key: 'C', ...base, stage: 'Production', waitsForStages: ['Production'] },
      { key: 'D', ...base, stage: 'Dispatch', waitsFor: ['X'], waitsForStages: ['Production'] },
    ];
    const w = expandWaits(items);
    expect(w.get('C')).toEqual(['A', 'B']);
    expect(w.get('D')).toEqual(['X', 'A', 'B', 'C']);
  });

  it('refuses a stage nobody has, and a loop made through a stage', () => {
    const mk = (over: Partial<TodoMasterDto['items'][number]>[]) => ({
      autoCreate: false,
      items: over.map((o, i) => ({
        key: `K${i}`, title: `T${i}`, team: 'FACTORY' as const, waitsFor: [], dueFrom: 'OPEN' as const,
        dueDays: null, assign: 'NONE' as const, personId: null, needsFile: false, highImpact: false, money: false, ...o,
      })),
    });
    expect(todoMasterSchema.safeParse(mk([{ waitsForStages: ['Ghost'] }])).success).toBe(false);
    // K0 (stage A) waits for stage B; K1 (stage B) waits for stage A.
    expect(
      todoMasterSchema.safeParse(
        mk([{ stage: 'A', waitsForStages: ['B'] }, { stage: 'B', waitsForStages: ['A'] }]),
      ).success,
    ).toBe(false);
    expect(todoMasterSchema.safeParse(mk([{ stage: 'A' }, { stage: 'B', waitsForStages: ['A'] }])).success).toBe(true);
  });
});
