/**
 * Folder rules. An uploaded asset may only be attached where its folder says it belongs, so a
 * member of project A cannot attach project B's photo or an arbitrary image by guessing an id.
 */
export function projectFolder(root: string, projectId: string): string {
  return `${root}/projects/${projectId}`;
}

/**
 * Where a project's DOCUMENTS are uploaded. A sibling of the photo folder, not inside it as far as
 * `isInFolder` is concerned (that only accepts direct children), so a photo id can never pass for
 * a document upload, nor the other way round.
 */
export function projectFilesFolder(root: string, projectId: string): string {
  return `${root}/projects/${projectId}/files`;
}

/** Where files attached to a project's to-dos are uploaded. */
export function projectTodoFilesFolder(root: string, projectId: string): string {
  return `${root}/projects/${projectId}/todos`;
}

/** Where a project's operations files live: production lists, site photos, voice notes. */
export function projectOpsFolder(root: string, projectId: string): string {
  return `${root}/projects/${projectId}/ops`;
}

/** Where a proposal's files live. */
export function proposalFolder(root: string, proposalId: string): string {
  return `${root}/proposals/${proposalId}`;
}

/** Where a lead's own documents are uploaded. */
export function leadDocsFolder(root: string, leadId: string): string {
  return `${root}/leads/${leadId}/docs`;
}

/** Where a lead's visit photos and videos live. */
export function leadVisitsFolder(root: string, leadId: string): string {
  return `${root}/leads/${leadId}/visits`;
}

/** Where a lead's design deliverables (images, videos, PDFs/drawings) live. */
export function leadDesignFolder(root: string, leadId: string): string {
  return `${root}/leads/${leadId}/design`;
}

/** Where a lead's saved AI concept pictures live. */
export function leadAiDesignFolder(root: string, leadId: string): string {
  return `${root}/leads/${leadId}/ai-designs`;
}

/** Where a lead's measurement or estimate files live. */
export function leadWorkFolder(
  root: string,
  leadId: string,
  kind: 'MEASUREMENT' | 'ESTIMATE',
): string {
  return `${root}/leads/${leadId}/${kind === 'MEASUREMENT' ? 'measurement' : 'estimate'}`;
}

/** True only for an id directly inside `folder` (no climbing out with `..`, no nested tricks). */
export function isInFolder(publicId: string, folder: string): boolean {
  if (!publicId.startsWith(`${folder}/`)) return false;
  const name = publicId.slice(folder.length + 1);
  return name.length > 0 && !name.includes('/') && !name.includes('..');
}

/** Where a person's HR documents (ID proofs, offer letter) are uploaded. */
export function hrDocumentsFolder(root: string, userId: string): string {
  return `${root}/hr/${userId}/documents`;
}

/** Where the proofs of a person's expense claims are uploaded. */
export function hrExpensesFolder(root: string, userId: string): string {
  return `${root}/hr/${userId}/expenses`;
}

/** Where Inventory product and variant pictures are uploaded. */
export function inventoryProductsFolder(root: string): string {
  return `${root}/inventory/products`;
}

/** Pictures of the board and hardware colours offered on cubicle quotations. */
export function quoteColoursFolder(root: string): string {
  return `${root}/quote-colours`;
}
