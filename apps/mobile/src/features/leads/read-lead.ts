import { leadSchema, measurementLeadSchema } from '@vastu/contracts';

// Parse on read so persisted responses from older app versions are checked too.
function parseLead(raw: unknown) {
  const full = leadSchema.safeParse(raw);
  if (full.success) return full.data;
  if (!raw || typeof raw !== 'object') return null;
  const contact = measurementLeadSchema.safeParse({
    ...raw,
    status: 'status' in raw && raw.status === 'WON' ? 'WON' : undefined,
  });
  return contact.success ? contact.data : null;
}

export function readLead(raw: unknown) {
  const lead = parseLead(raw);
  if (!lead?.id) throw new Error('Could not read this lead. Please reload.');
  return lead;
}

export function readLeadPages(pages: unknown[]) {
  const items = [];
  const seen = new Set<string>();
  let incomplete = false;
  for (const page of pages) {
    if (!page || typeof page !== 'object' || !('items' in page) || !Array.isArray(page.items)) {
      incomplete = true;
      continue;
    }
    for (const raw of page.items) {
      const lead = parseLead(raw);
      if (!lead?.id) {
        incomplete = true;
        continue;
      }
      if (seen.has(lead.id)) continue;
      seen.add(lead.id);
      items.push(lead);
    }
  }
  return { items, incomplete };
}
