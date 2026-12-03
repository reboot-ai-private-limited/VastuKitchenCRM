import type { EmployeeDocumentDto, HrDocTypeDto } from '@vastu/contracts';

export interface ImageStatus {
  have: number;
  /** Fewest wanted (at least 1 when required). */
  need: number;
  max: number;
  state: 'done' | 'short' | 'empty';
  /** "1 of 2 images", "2 images", "none yet". */
  text: string;
  canAdd: boolean;
}

/** How a document stands against what its kind asks for. */
export function imageStatus(
  type: Pick<HrDocTypeDto, 'minImages' | 'maxImages' | 'required'>,
  doc: Pick<EmployeeDocumentDto, 'files'> | null | undefined,
): ImageStatus {
  const have = doc?.files.length ?? 0;
  const need = type.required ? Math.max(1, type.minImages) : type.minImages;
  const plural = (n: number) => `${n} image${n === 1 ? '' : 's'}`;
  const state = have === 0 ? 'empty' : have < need ? 'short' : 'done';
  const text =
    have === 0 ? 'none yet' : need > 0 && have < need ? `${have} of ${need} images` : plural(have);
  return { have, need, max: type.maxImages, state, text, canAdd: have < type.maxImages };
}

/** "Up to 2 images", "1 image", "2 images (front and back)"-style hint for a kind. */
export function limitsText(t: Pick<HrDocTypeDto, 'minImages' | 'maxImages'>): string {
  const n = (x: number) => `${x} image${x === 1 ? '' : 's'}`;
  if (t.minImages === t.maxImages) return n(t.maxImages);
  return t.minImages === 0 ? `up to ${n(t.maxImages)}` : `${t.minImages} to ${n(t.maxImages)}`;
}

/** The document of a kind in a person's list; "Other" documents are matched by their typed name. */
export const documentFor = (
  docs: readonly EmployeeDocumentDto[],
  typeId: string,
  customName?: string,
): EmployeeDocumentDto | undefined =>
  docs.find(
    (d) =>
      d.typeId === typeId &&
      (customName === undefined || (d.customName ?? '').toLowerCase() === customName.toLowerCase()),
  );
