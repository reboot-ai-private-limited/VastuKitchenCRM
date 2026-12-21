import { describe, expect, it } from 'vitest';
import { HandoverReviewUseCases, HandoverRules, SalesOwnerJoins } from './review.usecases.js';
import { admin, designer, sales1, seedProject, world } from '../testing/fakes.js';

function setup() {
  const w = world();
  const rules = new HandoverRules(w.leads, w.directory);
  return {
    w,
    rules,
    joins: new SalesOwnerJoins(w.projects, rules),
    review: new HandoverReviewUseCases(
      w.access,
      w.projects,
      w.activities,
      w.directory,
      w.settings,
      w.storage,
      rules,
    ),
  };
}
const types = (w: ReturnType<typeof world>) => w.activities.rows.map((a) => a.type);

describe('review before handover', () => {
  it("lets the customer's sales person share and confirm, and records both in the chat", async () => {
    const { w, review, rules } = setup();
    const p = await seedProject(w);
    const before = await review.get(sales1, p.id);
    expect(before).toMatchObject({
      message: 'Hi Mrs Rao: https://g.page/r/test',
      canAct: true,
      canWaive: false,
      done: null,
    });
    await expect(rules.assertMayClose(sales1, p)).rejects.toThrow(/Review done/);

    await review.shared(sales1, p.id, 'WHATSAPP');
    await review.shared(sales1, p.id, 'WHATSAPP');
    const after = await review.done(sales1, p.id, {});
    expect(after.done?.by.name).toBe('Ravi');
    expect(types(w)).toEqual(['REVIEW_LINK_SHARED', 'REVIEW_DONE']);
    await expect(rules.assertMayClose(sales1, (await w.projects.findById(p.id))!)).resolves.toBe(
      undefined,
    );
  });

  it('refuses everyone but that sales person and the Admin', async () => {
    const { w, review, rules } = setup();
    const p = await seedProject(w);
    await expect(review.done(designer, p.id, {})).rejects.toMatchObject({ statusCode: 403 });
    await review.done(admin, p.id, {});
    await expect(
      rules.assertMayClose(designer, (await w.projects.findById(p.id))!),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('lets only the Admin waive it, with the reason in the chat', async () => {
    const { w, review, rules } = setup();
    const p = await seedProject(w);
    await expect(review.waive(sales1, p.id, 'Refused')).rejects.toMatchObject({ statusCode: 403 });
    const dto = await review.waive(admin, p.id, 'Customer refused');
    expect(dto.waived?.reason).toBe('Customer refused');
    expect(w.activities.rows.at(-1)).toMatchObject({
      type: 'REVIEW_WAIVED',
      data: { reason: 'Customer refused' },
    });
    await expect(rules.assertMayClose(sales1, (await w.projects.findById(p.id))!)).resolves.toBe(
      undefined,
    );
  });

  it('rejects a screenshot from somewhere else', async () => {
    const { w, review } = setup();
    const p = await seedProject(w);
    await expect(
      review.done(sales1, p.id, { proof: { publicId: 'elsewhere/x' } }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('adds the sales person to the project, and the new one after a reassignment', async () => {
    const { w, joins } = setup();
    const p = await seedProject(w, { step: 'HANDOVER' });
    expect(await joins.join(p.id)).toBe('sales1');
    expect((await w.projects.findById(p.id))!.memberIds).toContain('sales1');

    w.leads.owners.set('lead1', 'office1');
    expect(await joins.leadReassigned('lead1')).toEqual([{ projectId: p.id, ownerId: 'office1' }]);
    expect((await w.projects.findById(p.id))!.memberIds).toContain('office1');
  });
});
