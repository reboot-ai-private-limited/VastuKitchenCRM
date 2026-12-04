import {
  ASSISTANT_FORM_KINDS,
  LEAD_PRODUCTS_OF_INTEREST,
  LEAD_SOURCES,
  PHONE_COUNTRIES,
  STOCK_UNITS,
  assistantFormKindSchema,
  formatDisplayPhone,
  joinPhone,
  splitPhone,
  type AssistantFormKind,
  type AssistantFormOptionDto,
  type AssistantFormOptionsMapDto,
  type AssistantFormRequestDto,
  type LeadProductOfInterest,
  type LeadSource,
  type PhoneDialCode,
  type Section,
} from '@vastu/contracts';
import { z } from 'zod';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import { can } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export const FORM_SECTION: Record<AssistantFormKind, Section> = {
  CREATE_LEAD: 'leads',
  CREATE_PROJECT: 'projects',
  RAISE_COMPLAINT: 'complaints',
  CREATE_TODO: 'todos',
  CREATE_CUSTOMER: 'customers',
  CREATE_STOCK_ITEM: 'stocks',
  CREATE_STAFF_DRAFT: 'employees',
};

export const FORM_META: Record<
  AssistantFormKind,
  { title: string; description: string }
> = {
  CREATE_LEAD: {
    title: 'Add lead',
    description: 'One lead per phone number. Review or fill in the fields below.',
  },
  CREATE_PROJECT: {
    title: 'New project',
    description: 'Create a project from a lead or an existing customer.',
  },
  RAISE_COMPLAINT: {
    title: 'Raise a complaint',
    description: 'Choose the project and describe the issue.',
  },
  CREATE_TODO: {
    title: 'Add project to-do',
    description: 'Create a task on a project and optionally set a due date or assignee.',
  },
  CREATE_CUSTOMER: {
    title: 'Add customer',
    description: 'Create or link a customer account by name and mobile number.',
  },
  CREATE_STOCK_ITEM: {
    title: 'Add stock item',
    description: 'Add an item to the stock ledger with its unit and alert threshold.',
  },
  CREATE_STAFF_DRAFT: {
    title: 'New staff onboarding draft',
    description: 'Start onboarding a staff member with their name and mobile number.',
  },
};

const SOURCE_ALIASES: Record<string, LeadSource> = {
  WEBSITE: 'WEBSITE',
  WEB: 'WEBSITE',
  FACEBOOK: 'FACEBOOK',
  FB: 'FACEBOOK',
  INSTAGRAM: 'INSTAGRAM',
  INSTA: 'INSTAGRAM',
  IG: 'INSTAGRAM',
  JUSTDIAL: 'JUSTDIAL',
  JD: 'JUSTDIAL',
  WALK_IN: 'WALK_IN',
  WALKIN: 'WALK_IN',
  'WALK-IN': 'WALK_IN',
  'WALK IN': 'WALK_IN',
  REFERRAL: 'REFERRAL',
  EXISTING_CUSTOMER: 'EXISTING_CUSTOMER',
  'EXISTING CUSTOMER': 'EXISTING_CUSTOMER',
  REPEAT: 'EXISTING_CUSTOMER',
  OTHER: 'OTHER',
};

function normalizePhonePrefill(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const { dial, local } = splitPhone(raw);
  const joined = joinPhone(dial, local);
  return joined || undefined;
}

function normalizeSourcePrefill(raw: unknown): LeadSource | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const key = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  return SOURCE_ALIASES[key] ?? (LEAD_SOURCES.includes(key as LeadSource) ? (key as LeadSource) : undefined);
}

function normalizeProductsPrefill(raw: unknown): LeadProductOfInterest[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = raw.filter(
    (item): item is LeadProductOfInterest =>
      typeof item === 'string' && LEAD_PRODUCTS_OF_INTEREST.includes(item as LeadProductOfInterest),
  );
  return valid.length ? [...new Set(valid)] : undefined;
}

function normalizeDialPrefill(raw: unknown): PhoneDialCode | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const upper = raw.trim().toUpperCase();
  if (upper === '+975' || upper === 'BT' || upper === 'BHUTAN') return '+975';
  if (upper === '+977' || upper === 'NP' || upper === 'NEPAL') return '+977';
  if (upper === '+91' || upper === 'IN' || upper === 'INDIA') return '+91';
  const hit = PHONE_COUNTRIES.find((c) => c.dial === upper || c.code === upper);
  return hit?.dial;
}

function cleanInitialValues(
  kind: AssistantFormKind,
  raw: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!raw) return {};
  const out: Record<string, unknown> = {};
  const str = (key: string) =>
    typeof raw[key] === 'string' && raw[key].trim() ? raw[key].trim() : undefined;

  switch (kind) {
    case 'CREATE_LEAD': {
      const name = str('name');
      const phone = normalizePhonePrefill(raw['phone']);
      const phoneDial = normalizeDialPrefill(raw['phoneDial']);
      const altPhone = normalizePhonePrefill(raw['altPhone']);
      const email = str('email');
      const city = str('city');
      const notes = str('notes');
      const source = normalizeSourcePrefill(raw['source']);
      const products = normalizeProductsPrefill(raw['productsOfInterest']);
      if (name) out['name'] = name;
      if (phone) out['phone'] = phone;
      if (phoneDial) out['phoneDial'] = phoneDial;
      if (altPhone) out['altPhone'] = altPhone;
      if (email) out['email'] = email;
      if (city) out['city'] = city;
      if (notes) out['notes'] = notes;
      if (source) out['source'] = source;
      if (products) out['productsOfInterest'] = products;
      return out;
    }
    case 'CREATE_PROJECT': {
      const name = str('name');
      const leadId = str('leadId');
      const customerId = str('customerId');
      const siteAddress = str('siteAddress');
      const value = raw['value'];
      if (name) out['name'] = name;
      if (leadId) out['leadId'] = leadId;
      else if (customerId) out['customerId'] = customerId;
      if (siteAddress) out['siteAddress'] = siteAddress;
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        out['value'] = Math.round(value);
      }
      return out;
    }
    case 'RAISE_COMPLAINT': {
      const projectId = str('projectId');
      const description = str('description');
      if (projectId) out['projectId'] = projectId;
      if (description) out['description'] = description;
      return out;
    }
    case 'CREATE_TODO': {
      const projectId = str('projectId');
      const title = str('title');
      const notes = str('notes');
      const dueOn = str('dueOn');
      const listName = str('listName');
      if (projectId) out['projectId'] = projectId;
      if (title) out['title'] = title;
      if (notes) out['notes'] = notes;
      if (dueOn && /^\d{4}-\d{2}-\d{2}$/.test(dueOn)) out['dueOn'] = dueOn;
      if (listName) out['listName'] = listName;
      if (Array.isArray(raw['assigneeIds'])) {
        const ids = raw['assigneeIds'].filter((x): x is string => typeof x === 'string' && x.length > 0);
        if (ids.length) out['assigneeIds'] = ids;
      }
      return out;
    }
    case 'CREATE_CUSTOMER': {
      const name = str('name');
      const phone = normalizePhonePrefill(raw['phone']);
      const phoneDial = normalizeDialPrefill(raw['phoneDial']);
      const city = str('city');
      if (name) out['name'] = name;
      if (phone) out['phone'] = phone;
      if (phoneDial) out['phoneDial'] = phoneDial;
      if (city) out['city'] = city;
      return out;
    }
    case 'CREATE_STOCK_ITEM': {
      const name = str('name');
      const category = str('category');
      const unit = str('unit');
      if (name) out['name'] = name;
      if (category) out['category'] = category;
      if (unit && STOCK_UNITS.includes(unit as (typeof STOCK_UNITS)[number])) {
        out['unit'] = unit;
      }
      if (typeof raw['minLevel'] === 'number' && Number.isFinite(raw['minLevel']) && raw['minLevel'] >= 0) {
        out['minLevel'] = raw['minLevel'];
      }
      if (
        typeof raw['openingQuantity'] === 'number' &&
        Number.isFinite(raw['openingQuantity']) &&
        raw['openingQuantity'] >= 0
      ) {
        out['openingQuantity'] = raw['openingQuantity'];
      }
      return out;
    }
    case 'CREATE_STAFF_DRAFT': {
      const name = str('name');
      const phone = normalizePhonePrefill(raw['phone']);
      const phoneDial = normalizeDialPrefill(raw['phoneDial']);
      if (name) out['name'] = name;
      if (phone) out['phone'] = phone;
      if (phoneDial) out['phoneDial'] = phoneDial;
      return out;
    }
  }
}

function mergeUniqueOptions(
  primary: AssistantFormOptionDto[],
  secondary: AssistantFormOptionDto[],
): AssistantFormOptionDto[] {
  const seen = new Set<string>();
  const out: AssistantFormOptionDto[] = [];
  for (const item of [...primary, ...secondary]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export interface FormToolsDeps {
  leads: LeadsPublicContract;
  customers: CustomersPublicContract;
  projects: ProjectsPublicContract;
  identity: IdentityPublicContract;
}

export function registerFormTools(registry: ToolRegistry, deps: FormToolsDeps): void {
  registry.register({
    name: 'agent_open_form',
    description:
      'Open an interactive creation form directly inside the chat UI so the user can fill in and submit all fields to add a Lead, Project, Complaint, To-do, Customer, Stock item, or Staff onboarding draft. Pass any field values the user already mentioned in initialValues, and pass search if they named a person or project to pre-select.',
    section: null,
    requiredLevel: 'EDIT',
    riskTier: 'READ',
    actorGuard: (_actor, opts) => opts?.channel !== 'whatsapp',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [...ASSISTANT_FORM_KINDS],
          description: 'Which creation form to display.',
        },
        search: {
          type: 'string',
          description:
            'Optional name/phone/project search hint mentioned by the user to pre-populate project/lead/customer dropdowns.',
        },
        initialValues: {
          type: 'object',
          description:
            'Optional pre-filled field values extracted from the user prompt (never invent values the user did not mention).',
          properties: {
            name: { type: 'string' },
            phone: { type: 'string' },
            phoneDial: {
              type: 'string',
              enum: ['+91', '+975', '+977'],
              description:
                'Country dial code (+91 India, +975 Bhutan, +977 Nepal) if the user mentioned a country.',
            },
            altPhone: { type: 'string' },
            email: { type: 'string' },
            city: { type: 'string' },
            notes: { type: 'string' },
            source: { type: 'string', enum: [...LEAD_SOURCES] },
            productsOfInterest: {
              type: 'array',
              items: { type: 'string', enum: [...LEAD_PRODUCTS_OF_INTEREST] },
            },
            leadId: { type: 'string' },
            customerId: { type: 'string' },
            siteAddress: { type: 'string' },
            value: { type: 'number' },
            projectId: { type: 'string' },
            description: { type: 'string' },
            title: { type: 'string' },
            dueOn: { type: 'string', description: 'YYYY-MM-DD' },
            listName: { type: 'string' },
            assigneeIds: { type: 'array', items: { type: 'string' } },
            unit: { type: 'string', enum: [...STOCK_UNITS] },
            category: { type: 'string' },
            minLevel: { type: 'number' },
            openingQuantity: { type: 'number' },
          },
          additionalProperties: true,
        },
      },
      required: ['kind'],
      additionalProperties: false,
    },
    schema: z
      .object({
        kind: assistantFormKindSchema,
        search: z.string().trim().min(1).max(120).optional(),
        initialValues: z.record(z.string(), z.unknown()).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const section = FORM_SECTION[args.kind];
      if (!can(ctx.actor.role, section, 'EDIT')) {
        throw AppError.forbidden(`You do not have permission to create records in ${section}.`);
      }

      const initialValues = cleanInitialValues(args.kind, args.initialValues);
      const options: AssistantFormOptionsMapDto = {};

      if (args.kind === 'CREATE_PROJECT') {
        const [matchedLeads, recentLeads, matchedCustomers, recentCustomers] = await Promise.all([
          args.search
            ? deps.leads.searchLeads(ctx.actor, { page: 1, pageSize: 15, search: args.search })
            : Promise.resolve({ items: [] }),
          deps.leads.searchLeads(ctx.actor, { page: 1, pageSize: 25 }),
          args.search
            ? deps.customers.listCustomers(ctx.actor, { page: 1, pageSize: 15, search: args.search })
            : Promise.resolve({ items: [] }),
          deps.customers.listCustomers(ctx.actor, { page: 1, pageSize: 25 }),
        ]);

        options.leads = mergeUniqueOptions(
          matchedLeads.items.map((l) => ({
            id: l.id,
            label: l.name,
            sublabel: formatDisplayPhone(l.phone),
          })),
          recentLeads.items.map((l) => ({
            id: l.id,
            label: l.name,
            sublabel: formatDisplayPhone(l.phone),
          })),
        );
        options.customers = mergeUniqueOptions(
          matchedCustomers.items.map((c) => ({
            id: c.id,
            label: c.name,
            sublabel: formatDisplayPhone(c.phone),
          })),
          recentCustomers.items.map((c) => ({
            id: c.id,
            label: c.name,
            sublabel: formatDisplayPhone(c.phone),
          })),
        );

        if (!initialValues['leadId'] && !initialValues['customerId'] && args.search) {
          if (matchedLeads.items.length === 1) {
            const only = matchedLeads.items[0]!;
            initialValues['leadId'] = only.id;
            if (!initialValues['name']) initialValues['name'] = `${only.name}’s project`;
          } else if (matchedLeads.items.length === 0 && matchedCustomers.items.length === 1) {
            const only = matchedCustomers.items[0]!;
            initialValues['customerId'] = only.id;
            if (!initialValues['name']) initialValues['name'] = `${only.name}’s project`;
          }
        }
      } else if (args.kind === 'RAISE_COMPLAINT' || args.kind === 'CREATE_TODO') {
        const [matchedProjects, recentProjects] = await Promise.all([
          args.search
            ? deps.projects.listProjects(ctx.actor, { page: 1, pageSize: 15, search: args.search })
            : Promise.resolve({ items: [] }),
          deps.projects.listProjects(ctx.actor, { page: 1, pageSize: 40 }),
        ]);

        options.projects = mergeUniqueOptions(
          matchedProjects.items.map((p) => ({
            id: p.id,
            label: p.name,
            sublabel: p.customer.name,
          })),
          recentProjects.items.map((p) => ({
            id: p.id,
            label: p.name,
            sublabel: p.customer.name,
          })),
        );

        if (!initialValues['projectId']) {
          if (matchedProjects.items.length === 1) {
            initialValues['projectId'] = matchedProjects.items[0]!.id;
          } else if (!args.search && options.projects.length === 1) {
            initialValues['projectId'] = options.projects[0]!.id;
          }
        }

        if (args.kind === 'CREATE_TODO') {
          const staffPage = await deps.identity.listStaffUsers(ctx.actor, {
            page: 1,
            pageSize: 50,
            active: true,
          });
          options.staff = staffPage.items.map((u) => ({
            id: u.id,
            label: u.name,
            ...(u.designation ? { sublabel: u.designation } : {}),
          }));
        }
      }

      const meta = FORM_META[args.kind];
      const hasOptions = Object.keys(options).length > 0;
      const formRequest: AssistantFormRequestDto = {
        id: `form_${ctx.runId}_${ctx.step}_${ctx.callIndex}`,
        kind: args.kind,
        title: meta.title,
        description: meta.description,
        status: 'OPEN',
        initialValues,
        ...(hasOptions ? { options } : {}),
      };

      return {
        summary: `Opened "${meta.title}" form`,
        data: {
          formOpened: true,
          kind: args.kind,
          title: meta.title,
          prefilledFields: Object.keys(initialValues),
        },
        formRequest,
      };
    },
  });
}
