import { describe, expect, it } from 'vitest';
import { documentFor, imageStatus, limitsText } from './hr-documents';

const aadhaar = { minImages: 2, maxImages: 2, required: true };
const files = (n: number) => ({ files: Array.from({ length: n }, () => ({}) as never) });

describe('document images', () => {
  it('says how a document stands against its kind', () => {
    expect(imageStatus(aadhaar, null)).toMatchObject({
      state: 'empty',
      text: 'none yet',
      canAdd: true,
    });
    expect(imageStatus(aadhaar, files(1))).toMatchObject({
      state: 'short',
      text: '1 of 2 images',
      canAdd: true,
    });
    expect(imageStatus(aadhaar, files(2))).toMatchObject({
      state: 'done',
      text: '2 images',
      canAdd: false,
    });
    expect(imageStatus({ minImages: 0, maxImages: 3, required: false }, files(1))).toMatchObject({
      state: 'done',
      text: '1 image',
      canAdd: true,
    });
  });
  it('words the limits', () => {
    expect(limitsText({ minImages: 2, maxImages: 2 })).toBe('2 images');
    expect(limitsText({ minImages: 0, maxImages: 5 })).toBe('up to 5 images');
    expect(limitsText({ minImages: 1, maxImages: 2 })).toBe('1 to 2 images');
    expect(limitsText({ minImages: 1, maxImages: 1 })).toBe('1 image');
  });
  it('finds a document by kind, and "Other" by its name', () => {
    const docs = [
      { typeId: 'a', customName: null },
      { typeId: 'o', customName: 'Voter ID' },
    ] as never[];
    expect(documentFor(docs, 'a')).toBe(docs[0]);
    expect(documentFor(docs, 'o', 'voter id')).toBe(docs[1]);
    expect(documentFor(docs, 'o', 'licence')).toBeUndefined();
  });
});
