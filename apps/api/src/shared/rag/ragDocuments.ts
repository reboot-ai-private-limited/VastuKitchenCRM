import type { RagDocumentChangedEvent } from '@/shared/events/appEvents.js';

export function buildLeadRagDoc(input: {
  id: string;
  name: string;
  phone: string;
  altPhone?: string | null;
  city?: string | null;
  status: string;
  source?: string | null;
  productsOfInterest?: readonly string[];
  notes?: string | null;
  nextAction?: string | null;
  lostReason?: string | null;
  callNotes?: readonly string[];
  visitNotes?: readonly string[];
}): RagDocumentChangedEvent {
  const lines = [
    input.city ? `City: ${input.city}` : '',
    input.source ? `Source: ${input.source}` : '',
    input.productsOfInterest?.length ? `Products: ${input.productsOfInterest.join(', ')}` : '',
    input.notes ?? '',
    input.nextAction ? `Next follow-up: ${input.nextAction}` : '',
    input.lostReason ? `Lost reason: ${input.lostReason}` : '',
    ...(input.callNotes ?? []).filter(Boolean).map((n) => `Call note: ${n}`),
    ...(input.visitNotes ?? []).filter(Boolean).map((n) => `Visit note: ${n}`),
  ].filter(Boolean);

  return {
    sourceType: 'LEAD',
    entityId: input.id,
    leadId: input.id,
    visibility: 'STAFF_SCOPED',
    title: `Lead: ${input.name}`,
    header: `Lead: ${input.name} (${input.phone}${input.altPhone ? `, ${input.altPhone}` : ''}) | Status: ${input.status}`,
    body: lines.join('\n') || `${input.name} (${input.phone})`,
  };
}

export function buildProposalRagDoc(input: {
  id: string;
  leadId: string;
  number: string;
  title: string;
  kind?: 'BROCHURE' | 'FILES' | null;
  status: string;
  customerName?: string | null;
  customerPhone?: string | null;
  siteAddress?: string | null;
  quotedAmount?: number | null;
  total?: number | null;
  notes?: string | null;
  terms?: string | null;
  items?: ReadonlyArray<{ title: string; description?: string | null; quantity: number }>;
  fileNames?: readonly string[];
}): RagDocumentChangedEvent {
  const hasMoney =
    input.kind !== 'BROCHURE' || (input.quotedAmount ?? 0) > 0 || (input.total ?? 0) > 0;
  const itemLines = (input.items ?? []).map(
    (it) =>
      `- ${it.title} (qty ${it.quantity})${it.description ? `: ${it.description}` : ''}`,
  );
  const lines = [
    input.title,
    input.siteAddress ? `Site: ${input.siteAddress}` : '',
    input.quotedAmount != null ? `Quoted amount: ₹${input.quotedAmount}` : '',
    input.total != null && input.total > 0 ? `Total: ₹${input.total}` : '',
    ...itemLines,
    input.fileNames?.length ? `Attached files: ${input.fileNames.join(', ')}` : '',
    input.notes ?? '',
    input.terms ?? '',
  ].filter(Boolean);

  return {
    sourceType: 'PROPOSAL',
    entityId: input.id,
    leadId: input.leadId,
    visibility: 'STAFF_SCOPED',
    containsMoney: hasMoney,
    title: `Proposal ${input.number}`,
    header: `Proposal ${input.number} (${input.status}) | ${input.customerName ?? ''} ${input.customerPhone ?? ''}`.trim(),
    body: lines.join('\n') || `${input.number} ${input.title}`,
  };
}

export function buildProjectPostRagDoc(input: {
  id: string;
  projectId: string;
  projectName?: string | null;
  visibility: 'CLIENT' | 'TEAM';
  kind?: string | null;
  text?: string | null;
  imageCount?: number;
  approved?: boolean;
  comments?: readonly string[];
}): RagDocumentChangedEvent {
  const lines = [
    input.text ?? '',
    input.imageCount ? `Photos attached: ${input.imageCount}` : '',
    input.approved ? 'Design approved by customer.' : '',
    ...(input.comments ?? []).filter(Boolean).map((c) => `Comment: ${c}`),
  ].filter(Boolean);

  return {
    sourceType: 'PROJECT_POST',
    entityId: input.id,
    subId: input.id,
    projectId: input.projectId,
    visibility: input.visibility === 'CLIENT' ? 'CLIENT' : 'TEAM',
    title: input.projectName ? `${input.projectName} · Feed post` : 'Project post',
    header: `Project ${input.projectName ?? input.projectId} | ${input.visibility} ${input.kind ?? 'UPDATE'} post`,
    body: lines.join('\n') || `Posted ${input.imageCount ?? 0} photo(s).`,
  };
}

export function buildDocActivityRagDoc(input: {
  id: string;
  projectId: string;
  projectName?: string | null;
  folderName?: string | null;
  name: string;
  originalName?: string | null;
  kind: 'IMAGE' | 'FILE';
  format?: string | null;
  visibility: 'CLIENT' | 'TEAM';
}): RagDocumentChangedEvent {
  const ext = input.format ? `.${input.format}` : input.kind.toLowerCase();
  const folderPart = input.folderName ? ` in folder "${input.folderName}"` : '';
  const projLabel = input.projectName ?? input.projectId;
  return {
    sourceType: 'DOC_ACTIVITY',
    entityId: input.id,
    subId: input.id,
    projectId: input.projectId,
    visibility: input.visibility === 'CLIENT' ? 'CLIENT' : 'TEAM',
    title: `Doc: ${input.name}`,
    header: `Project ${projLabel} | ${input.visibility} document`,
    body: `Document "${input.name}" (${ext})${
      input.originalName && input.originalName !== input.name
        ? ` [original: ${input.originalName}]`
        : ''
    } shared${folderPart} on project ${projLabel} (${input.visibility}).`,
  };
}

export function buildTodoRagDoc(input: {
  id: string;
  projectId: string;
  projectName?: string | null;
  title: string;
  notes?: string | null;
  dueOn?: string | null;
  completed?: boolean;
  comments?: readonly string[];
}): RagDocumentChangedEvent {
  const status = input.completed ? 'DONE' : 'OPEN';
  const lines = [
    input.title,
    input.dueOn ? `Due on: ${input.dueOn}` : '',
    input.notes ?? '',
    ...(input.comments ?? []).filter(Boolean).map((c) => `Comment: ${c}`),
  ].filter(Boolean);

  return {
    sourceType: 'TODO',
    entityId: input.id,
    subId: input.id,
    projectId: input.projectId,
    visibility: 'TEAM',
    title: `To-do: ${input.title}`,
    header: `Project ${input.projectName ?? input.projectId} | To-do (${status})`,
    body: lines.join('\n'),
  };
}

export function buildComplaintRagDoc(input: {
  id: string;
  projectId: string;
  projectName?: string | null;
  status: string;
  description: string;
  resolutionNote?: string | null;
  comments?: readonly string[];
}): RagDocumentChangedEvent {
  const lines = [
    input.description,
    input.resolutionNote ? `Resolution: ${input.resolutionNote}` : '',
    ...(input.comments ?? []).filter(Boolean).map((c) => `Comment: ${c}`),
  ].filter(Boolean);

  return {
    sourceType: 'COMPLAINT',
    entityId: input.id,
    projectId: input.projectId,
    visibility: 'STAFF_SCOPED',
    title: `${input.projectName ? `${input.projectName} · ` : ''}Complaint (${input.status})`,
    header: `Project ${input.projectName ?? input.projectId} | Complaint ${input.status}`,
    body: lines.join('\n'),
  };
}

export function buildWhatsappRagDoc(input: {
  messageId: string;
  conversationId: string;
  direction: 'INBOUND' | 'OUTBOUND';
  type: string;
  text?: string | null;
  status?: string | null;
  customerLabel?: string | null;
  templateName?: string | null;
  mediaFilename?: string | null;
}): RagDocumentChangedEvent | null {
  if (input.status === 'failed') return null;

  const cleanText = input.text?.trim() ?? '';
  let body = cleanText;
  if (input.type !== 'text' && input.type !== 'template') {
    const mediaTag = `[${input.type.toUpperCase()}${input.mediaFilename ? `: ${input.mediaFilename}` : ''}]`;
    body = cleanText
      ? `${input.direction} WhatsApp ${mediaTag}: ${cleanText}`
      : input.mediaFilename
        ? `${input.direction} WhatsApp ${mediaTag}`
        : '';
  } else if (!body && input.templateName) {
    body = `Template: ${input.templateName}`;
  }

  if (!body) return null;

  const label = input.customerLabel?.trim() || input.conversationId;
  return {
    sourceType: 'WHATSAPP',
    entityId: input.messageId,
    conversationId: input.conversationId,
    subId: input.messageId,
    visibility: 'STAFF_SCOPED',
    title: `WhatsApp (${label})`,
    header: `WhatsApp ${input.direction} (${label})`,
    body,
  };
}
