import {
  createLeadBodySchema,
  DEFAULT_COUNTRY,
  PHONE_COUNTRIES,
  leadSourceSchema,
  type ImportLeadsBodyDto,
  type ImportResultDto,
} from '@vastu/contracts';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { Actor } from '../services/leadAccess.js';
import { leadNumbers } from '../services/leadNumbers.js';

/** "Nepal", "np" → `NP`; anything else is left for the schema to refuse. */
const countryCodeOf = (text: string): string =>
  PHONE_COUNTRIES.find((c) => c.name.toLowerCase() === text.trim().toLowerCase())?.code ?? text;

const importRowSchema = createLeadBodySchema.refine(
  (row) => row.country === undefined || PHONE_COUNTRIES.some((c) => c.code === row.country),
  { message: 'Not on the countries list', path: ['country'] },
);

/**
 * Bulk add from rows the web app parsed out of a CSV. Each row is validated on its own with the
 * SAME schema as the single-add form, so one bad row never fails the file. Existing phone numbers
 * (and repeats inside the file) are reported as duplicates and never overwritten.
 * Imported leads are unassigned until the Admin assigns them.
 */
export class ImportLeadsUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(actor: Actor, input: ImportLeadsBodyDto): Promise<ImportResultDto> {
    const result: ImportResultDto = { created: 0, duplicates: [], invalid: [] };

    // 1. Validate every row; keep the valid ones with their 1-based row number.
    const valid: Array<{ row: number; data: ReturnType<typeof createLeadBodySchema.parse> }> = [];
    input.rows.forEach((raw, index) => {
      const row = index + 1;
      const sourceCandidate = raw.source
        ?.trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '_');
      const source = leadSourceSchema.safeParse(sourceCandidate).success
        ? sourceCandidate
        : input.defaultSource;
      const parsed = importRowSchema.safeParse({
        name: raw.name,
        phone: raw.phone,
        source,
        ...(raw.altPhone?.trim() ? { altPhone: raw.altPhone } : {}),
        ...(raw.email?.trim() ? { email: raw.email } : {}),
        ...(raw.city?.trim() ? { city: raw.city } : {}),
        ...(raw.notes?.trim() ? { notes: raw.notes } : {}),
        ...(raw.address?.trim() ? { address: raw.address } : {}),
        ...(raw.contactName?.trim() ? { contactName: raw.contactName } : {}),
        ...(raw.country?.trim() ? { country: countryCodeOf(raw.country) } : {}),
      });
      if (parsed.success) valid.push({ row, data: parsed.data });
      else {
        result.invalid.push({
          row,
          errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`),
        });
      }
    });

    // 2. Drop rows with a number that another lead already has, and repeats within the file (first
    // one wins). Primary and alternate numbers both count.
    const numbersOf = (d: (typeof valid)[number]['data']) =>
      d.altPhone && d.altPhone !== d.phone ? [d.phone, d.altPhone] : [d.phone];
    const existing = new Map<string, string>();
    for (const lead of await this.leads.findByPhones(valid.flatMap((v) => numbersOf(v.data)))) {
      for (const n of leadNumbers(lead)) existing.set(n, lead.id);
    }
    const seen = new Set<string>();
    const toCreate: typeof valid = [];
    for (const item of valid) {
      const numbers = numbersOf(item.data);
      const taken = numbers.find((n) => existing.has(n));
      const repeated = numbers.find((n) => seen.has(n));
      if (taken) {
        result.duplicates.push({
          row: item.row,
          phone: taken,
          existingLeadId: existing.get(taken) ?? null,
        });
      } else if (repeated) {
        result.duplicates.push({ row: item.row, phone: repeated, existingLeadId: null });
      } else {
        for (const n of numbers) seen.add(n);
        toCreate.push(item);
      }
    }

    // 3. Create.
    const now = this.now();
    for (const { row, data } of toCreate) {
      try {
        const lead = await this.leads.create({
          name: data.name,
          phone: data.phone,
          altPhone: data.altPhone ?? null,
          email: data.email ?? null,
          city: data.city ?? null,
          notes: data.notes ?? null,
          address: data.address ?? null,
          contactName: data.contactName ?? null,
          country: data.country ?? DEFAULT_COUNTRY,
          source: data.source,
          status: 'NEW',
          statusChangedAt: now,
          assignedToId: null,
          lostReason: null,
          customerId: null,
          createdById: actor.id,
        });
        await this.activities.add({
          leadId: lead.id,
          type: 'CREATED',
          byUserId: actor.id,
          at: now,
          data: { source: lead.source, import: true },
        });
        result.created++;
      } catch (err) {
        // Lost a race with someone adding the same phone meanwhile: report it, keep going.
        if ((err as { code?: string }).code === 'CONFLICT') {
          result.duplicates.push({ row, phone: data.phone, existingLeadId: null });
        } else throw err;
      }
    }

    result.duplicates.sort((a, b) => a.row - b.row);
    return result;
  }
}
