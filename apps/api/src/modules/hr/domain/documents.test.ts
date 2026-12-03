import { describe, expect, it } from 'vitest';
import { documentKey, groupDocuments, missingDocuments, numberProblem, STANDARD_DOC_TYPES } from './documents.js';
import type { DocType, EmployeeDocument } from './ports.js';

const file = (id: string, over: Partial<EmployeeDocument> = {}): EmployeeDocument => ({
  id, userId: 'u1', typeId: 'aad', typeName: 'Aadhaar card', customName: null, number: null, type: null, label: id,
  publicId: `p/${id}`, format: 'jpg', bytes: 1, resourceType: null, uploadedById: null, uploadedAt: new Date(0), ...over,
});
const type = (over: Partial<DocType> = {}): DocType => ({ id: 'aad', name: 'Aadhaar card', hasNumber: true, numberLabel: 'Aadhaar number', numberPattern: '^\\d{12}$', minImages: 2, maxImages: 2, required: true, active: true, custom: false, order: 1, ...over });

describe('documents', () => {
  it('puts the images of one kind together, "Other" by its typed name, old files alone', () => {
    const g = groupDocuments([
      file('a1'), file('a2', { number: '123412341234' }),
      file('o1', { typeId: 'oth', typeName: 'Other', customName: 'Driving licence' }),
      file('o2', { typeId: 'oth', typeName: 'Other', customName: 'driving licence' }),
      file('o3', { typeId: 'oth', typeName: 'Other', customName: 'Voter ID' }),
      file('old', { typeId: null, typeName: 'ID proof', type: 'ID_PROOF' }),
    ]);
    expect(g.map((x) => [x.key, x.files.length])).toEqual([['t:aad', 2], ['t:oth:driving licence', 2], ['t:oth:voter id', 1], ['f:old', 1]]);
    expect(g[0]!.number).toBe('123412341234');
    expect(documentKey('oth', 'Driving Licence')).toBe('t:oth:driving licence');
  });

  it('lists required kinds that are short of images', () => {
    expect(missingDocuments([type()], [file('a1')])).toEqual(['Aadhaar card: 1 of 2 images (step 2).']);
    expect(missingDocuments([type()], [file('a1'), file('a2')])).toEqual([]);
    expect(missingDocuments([type({ required: false })], [])).toEqual([]);
    expect(missingDocuments([type({ minImages: 0 })], [])).toEqual(['Aadhaar card: 0 of 1 image (step 2).']);
  });

  it('checks a number against the kind pattern', () => {
    expect(numberProblem(type(), '123412341234')).toBeNull();
    expect(numberProblem(type(), '12')).toBe('Aadhaar number does not look right.');
    expect(numberProblem(type({ hasNumber: false }), '1')).toBe('This document does not take a number.');
  });

  it('seeds one custom "Other" and valid standard patterns', () => {
    expect(STANDARD_DOC_TYPES.filter((t) => t.custom)).toHaveLength(1);
    for (const t of STANDARD_DOC_TYPES) if (t.numberPattern) expect(() => new RegExp(t.numberPattern!)).not.toThrow();
  });
});
