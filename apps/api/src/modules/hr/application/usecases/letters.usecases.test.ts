import { describe, expect, it } from 'vitest';
import type { GeneratedLetter, LetterTemplate } from '../../domain/ports.js';
import { LetterUseCases } from './letters.usecases.js';

const U = 'a'.repeat(24);
function make() {
  const templates: LetterTemplate[] = [];
  const letters: GeneratedLetter[] = [];
  let n = 0;
  const uc = new LetterUseCases(
    {
      list: async () => [...templates],
      find: async (id) => templates.find((t) => t.id === id) ?? null,
      create: async (t) => {
        const x = { ...t, id: `t${++n}` };
        templates.push(x);
        return x;
      },
      update: async (id, p) => {
        const i = templates.findIndex((t) => t.id === id);
        if (i < 0) return null;
        templates[i] = { ...templates[i]!, ...p };
        return templates[i]!;
      },
    },
    {
      list: async (f) => letters.filter((l) => !f?.userId || l.userId === f.userId),
      find: async (id) => letters.find((l) => l.id === id) ?? null,
      create: async (l) => {
        const x = { ...l, id: `l${++n}` };
        letters.push(x);
        return x;
      },
      update: async (id, p) => {
        const i = letters.findIndex((l) => l.id === id);
        if (i < 0) return null;
        letters[i] = { ...letters[i]!, ...p };
        return letters[i]!;
      },
      remove: async (id) => {
        letters.splice(letters.findIndex((l) => l.id === id), 1);
      },
    },
    { all: async () => [{ id: U, name: 'Amit Roy' }], one: async () => null } as never,
    { all: async () => [{ userId: U, employeeCode: 'VK021' }] } as never,
    { record: async () => {}, list: async () => [] },
    { now: () => new Date('2026-04-01T10:00:00Z') },
  );
  return { uc, templates, letters };
}

describe('letter templates', () => {
  it('adds the starting set the first time, once', async () => {
    const { uc } = make();
    const first = await uc.listTemplates();
    expect(first.map((t) => t.name)).toContain('Promotion letter');
    expect((await uc.listTemplates()).length).toBe(first.length);
  });
  it('refuses a second template with the same name', async () => {
    const { uc } = make();
    await uc.createTemplate('x', { name: 'Warning', body: 'Dear {{employee_name}}, ...', approver: null, active: true });
    await expect(uc.createTemplate('x', { name: 'warning', body: 'Dear {{employee_name}}, ...', approver: null, active: true })).rejects.toThrow(/already/);
  });
});

describe('generated letters', () => {
  async function one(issue: boolean) {
    const { uc, ...rest } = make();
    const [t] = await uc.listTemplates();
    const l = await uc.create('actor', { templateId: t!.id, userId: U, effectiveDate: '2026-04-01', text: 'Dear Amit Roy, congratulations.', issue });
    return { uc, l, ...rest };
  }
  it('saves a draft with the wording as written, and the person’s code', async () => {
    const { l } = await one(false);
    expect(l).toMatchObject({ status: 'DRAFT', employeeCode: 'VK021', issuedAt: null, text: 'Dear Amit Roy, congratulations.' });
  });
  it('can be issued at once, or later; then it cannot be issued again', async () => {
    expect((await one(true)).l.status).toBe('ISSUED');
    const { uc, l } = await one(false);
    expect((await uc.issue('actor', l.id)).status).toBe('ISSUED');
    await expect(uc.issue('actor', l.id)).rejects.toThrow(/already issued/);
  });
  it('lets a draft be deleted but keeps an issued letter', async () => {
    const draft = await one(false);
    await draft.uc.remove('actor', draft.l.id);
    expect(draft.letters).toHaveLength(0);
    const issued = await one(true);
    await expect(issued.uc.remove('actor', issued.l.id)).rejects.toThrow(/cannot be deleted/);
  });
  it('refuses an unknown employee or an inactive template', async () => {
    const { uc } = make();
    const [t] = await uc.listTemplates();
    await expect(uc.create('a', { templateId: t!.id, userId: 'b'.repeat(24), effectiveDate: '2026-04-01', text: 'Dear someone, hello.' })).rejects.toThrow(/No such employee/);
    await uc.updateTemplate('a', t!.id, { name: t!.name, body: t!.body, approver: null, active: false });
    await expect(uc.create('a', { templateId: t!.id, userId: U, effectiveDate: '2026-04-01', text: 'Dear Amit, hello.' })).rejects.toThrow(/not available/);
  });
});
