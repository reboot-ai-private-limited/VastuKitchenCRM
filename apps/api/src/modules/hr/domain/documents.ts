import type { DocType, EmployeeDocument } from './ports.js';

/** The kinds a company starts with. HR can rename, change or switch them off. */
export const STANDARD_DOC_TYPES: Array<Omit<DocType, 'id'>> = [
  { name: 'Aadhaar card', hasNumber: true, numberLabel: 'Aadhaar number', numberPattern: '^\\d{12}$', minImages: 1, maxImages: 2, required: false, active: true, custom: false, order: 1 },
  { name: 'PAN card', hasNumber: true, numberLabel: 'PAN', numberPattern: '^[A-Z]{5}[0-9]{4}[A-Z]$', minImages: 1, maxImages: 1, required: false, active: true, custom: false, order: 2 },
  { name: 'Photo', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 1, maxImages: 1, required: false, active: true, custom: false, order: 3 },
  { name: 'Address proof', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 1, maxImages: 2, required: false, active: true, custom: false, order: 4 },
  { name: 'Bank passbook or cheque', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 1, maxImages: 1, required: false, active: true, custom: false, order: 5 },
  { name: 'Education certificates', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 0, maxImages: 5, required: false, active: true, custom: false, order: 6 },
  { name: 'Experience letter', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 0, maxImages: 3, required: false, active: true, custom: false, order: 7 },
  { name: 'Offer letter', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 0, maxImages: 2, required: false, active: true, custom: false, order: 8 },
  { name: 'Other (type the name)', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 0, maxImages: 5, required: false, active: true, custom: true, order: 99 },
];

/** Old fixed kinds → the name they are shown under. */
export const LEGACY_TYPE_NAME: Record<string, string> = {
  ID_PROOF: 'ID proof',
  ADDRESS_PROOF: 'Address proof',
  PHOTO: 'Photo',
  OFFER_LETTER: 'Offer letter',
  EDUCATION: 'Education certificates',
  EXPERIENCE: 'Experience letter',
  BANK: 'Bank passbook or cheque',
  OTHER: 'Other',
};

export interface DocumentGroup {
  key: string;
  typeId: string | null;
  typeName: string;
  customName: string | null;
  number: string | null;
  files: EmployeeDocument[];
}

/** One document per kind (and per typed name for "Other"); a file from before the master stands alone. */
export function groupDocuments(rows: readonly EmployeeDocument[]): DocumentGroup[] {
  const out = new Map<string, DocumentGroup>();
  for (const r of rows) {
    const key = r.typeId ? `t:${r.typeId}${r.customName ? `:${r.customName.toLowerCase()}` : ''}` : `f:${r.id}`;
    const g = out.get(key) ?? { key, typeId: r.typeId, typeName: r.typeName, customName: r.customName, number: r.number, files: [] };
    g.files.push(r);
    g.number ??= r.number;
    out.set(key, g);
  }
  return [...out.values()];
}

/** The key of the document a (type, typed name) pair belongs to. */
export const documentKey = (typeId: string, customName: string | null): string =>
  `t:${typeId}${customName ? `:${customName.toLowerCase()}` : ''}`;

/** What is still short for going live: every required kind needs its fewest images. */
export function missingDocuments(types: readonly DocType[], rows: readonly EmployeeDocument[]): string[] {
  const out: string[] = [];
  for (const t of types) {
    if (!t.required || !t.active || t.custom) continue;
    const have = rows.filter((r) => r.typeId === t.id).length;
    const need = Math.max(1, t.minImages);
    if (have < need) out.push(`${t.name}: ${have} of ${need} image${need === 1 ? '' : 's'} (step 2).`);
  }
  return out;
}

/** Null when the number is fine for this kind; otherwise what is wrong. */
export function numberProblem(t: Pick<DocType, 'hasNumber' | 'numberLabel' | 'numberPattern'>, number: string): string | null {
  if (!t.hasNumber) return 'This document does not take a number.';
  if (t.numberPattern && !new RegExp(t.numberPattern).test(number)) return `${t.numberLabel ?? 'The number'} does not look right.`;
  return null;
}
