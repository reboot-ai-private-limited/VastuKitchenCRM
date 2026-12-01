import type { ProposalFileKind } from '@vastu/contracts';

export const MAX_PROPOSAL_DOC_BYTES = 25 * 1024 * 1024;

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'm4v', 'webm', '3gp']);
const DOC_EXTS = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf']);

export function extensionOf(filename: string): string | undefined {
  const clean = filename.trim();
  const dot = clean.lastIndexOf('.');
  if (dot <= 0 || dot === clean.length - 1) return undefined;
  const ext = clean.slice(dot + 1).toLowerCase();
  return ext.length <= 20 ? ext : undefined;
}

export function niceProposalFileName(filename: string, fallback = 'Proposal file'): string {
  const base = filename.trim().replace(/\.[^.]+$/, '').trim();
  return (base || fallback).slice(0, 120);
}

export function classifyProposalFileKind(input: {
  name: string;
  mimeType?: string | null;
}): ProposalFileKind {
  const mime = (input.mimeType ?? '').toLowerCase();
  const ext = extensionOf(input.name) ?? '';

  if (mime === 'application/pdf' || ext === 'pdf') return 'PDF';
  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'IMAGE';
  if (mime.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'VIDEO';
  if (
    mime.includes('word') ||
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    mime.includes('presentation') ||
    mime.includes('powerpoint') ||
    mime === 'text/plain' ||
    mime === 'text/csv' ||
    DOC_EXTS.has(ext)
  ) {
    return 'DOC';
  }
  return 'FILE';
}

export function validateProposalDocument(input: {
  name: string;
  size?: number | null;
}): string | null {
  if (!input.name.trim()) return 'File name is missing.';
  if (typeof input.size === 'number' && input.size > MAX_PROPOSAL_DOC_BYTES) {
    return `${input.name}: file is over 25 MB.`;
  }
  return null;
}

export function resourceTypeForProposalFile(
  kind: ProposalFileKind,
  uploadedResourceType?: string,
): 'image' | 'video' | 'raw' {
  if (kind === 'VIDEO') return 'video';
  if (uploadedResourceType === 'image' || uploadedResourceType === 'video' || uploadedResourceType === 'raw') {
    return uploadedResourceType;
  }
  return kind === 'IMAGE' ? 'image' : 'raw';
}
