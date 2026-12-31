import { z } from 'zod';
import { paginatedSchema } from './pagination.js';
import { phoneSchema } from './identity.js';
import { productTypeKeySchema } from './productTypes.js';

/* ── vocabularies ─────────────────────────────────────────────────────────── */

export const LEAD_SOURCES = [
  'WEBSITE',
  'FACEBOOK',
  'INSTAGRAM',
  'JUSTDIAL',
  'WALK_IN',
  'REFERRAL',
  'EXISTING_CUSTOMER',
  'OTHER',
] as const;
export const leadSourceSchema = z.enum(LEAD_SOURCES);
export type LeadSource = z.infer<typeof leadSourceSchema>;

export const LEAD_PRODUCTS_OF_INTEREST = [
  'MODULAR_KITCHEN',
  'WARDROBE',
  'TV_UNIT',
  'STORAGE_CROCKERY',
  'VANITY_BATHROOM',
  'FULL_HOME_INTERIOR',
  'APPLIANCES_HARDWARE',
  'OTHER',
] as const;
/** A product type key. The live list is editable in Settings, so the API checks keys against it. */
export const leadProductOfInterestSchema = productTypeKeySchema;
export type LeadProductOfInterest = string;

export const LEAD_STATUSES = [
  'NEW',
  'CONTACTED',
  'INVALID_DATA',
  'BROCHURE_SENT',
  'VISIT',
  'MEASUREMENT_SCHEDULED',
  'MEASUREMENT_DONE',
  'DESIGN_IN_PROGRESS',
  'DESIGN_DONE',
  // Shown as "Estimate scheduled / done" (the names predate the design / estimate split).
  'DESIGN_ESTIMATE_SCHEDULED',
  'DESIGN_ESTIMATE_DONE',
  'PROPOSAL_SENT',
  'FOLLOW_UP',
  'WON',
  'LOST',
] as const;
export const leadStatusSchema = z.enum(LEAD_STATUSES);
export type LeadStatus = z.infer<typeof leadStatusSchema>;

/** Statuses a lead is finished in; these are never "stuck". */
export const CLOSED_LEAD_STATUSES: readonly LeadStatus[] = ['WON', 'LOST', 'INVALID_DATA'];

/** Statuses visible to the Designer team (from measurement done onwards). */
export const DESIGN_VISIBLE_LEAD_STATUSES: readonly LeadStatus[] = [
  'MEASUREMENT_DONE',
  'DESIGN_IN_PROGRESS',
  'DESIGN_DONE',
  'DESIGN_ESTIMATE_SCHEDULED',
  'DESIGN_ESTIMATE_DONE',
  'PROPOSAL_SENT',
  'FOLLOW_UP',
  'WON',
];

export const CALL_OUTCOMES = [
  'INTERESTED',
  'CALL_BACK',
  'NOT_INTERESTED',
  'NO_ANSWER',
  'WRONG_NUMBER',
] as const;
export const callOutcomeSchema = z.enum(CALL_OUTCOMES);
export type CallOutcome = z.infer<typeof callOutcomeSchema>;

/** What someone on a lead's team does there. */
export const LEAD_TEAM_PARTS = ['MEASUREMENT', 'DESIGN', 'ESTIMATE', 'OTHER'] as const;
export const leadTeamPartSchema = z.enum(LEAD_TEAM_PARTS);
export type LeadTeamPart = z.infer<typeof leadTeamPartSchema>;

/** The role whose people do each part (OTHER: anyone on staff). */
export const PART_ROLE: Record<
  Exclude<LeadTeamPart, 'OTHER'>,
  'MEASUREMENT' | 'DESIGNER' | 'ESTIMATION'
> = {
  MEASUREMENT: 'MEASUREMENT',
  DESIGN: 'DESIGNER',
  ESTIMATE: 'ESTIMATION',
};

/** Work uploaded on a lead: each kind is a list of entries, newest first. */
export const LEAD_WORK_KINDS = ['MEASUREMENT', 'DESIGN', 'ESTIMATE'] as const;
export const leadWorkKindSchema = z.enum(LEAD_WORK_KINDS);
export type LeadWorkKind = z.infer<typeof leadWorkKindSchema>;

export const VISIT_PURPOSES = ['MEASUREMENT', 'SITE', 'FOLLOW_UP', 'OTHER'] as const;
export const visitPurposeSchema = z.enum(VISIT_PURPOSES);
export type VisitPurpose = z.infer<typeof visitPurposeSchema>;

export const LEAD_ACTIVITY_TYPES = [
  'CREATED',
  'ASSIGNED',
  'STATUS_CHANGED',
  'CALL',
  'VISIT',
  'DESIGN_COMPLETED',
  'WORK_ADDED',
  'TEAM_CHANGED',
  'PROPOSAL_SENT',
  'PROPOSAL_SEEN',
  'PROJECT_CREATED',
  'PROJECT_CLOSED',
] as const;
export const leadActivityTypeSchema = z.enum(LEAD_ACTIVITY_TYPES);
export type LeadActivityType = z.infer<typeof leadActivityTypeSchema>;

export const LEAD_PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const leadPrioritySchema = z.enum(LEAD_PRIORITIES);
export type LeadPriority = z.infer<typeof leadPrioritySchema>;

/** A country's two-letter code from the Countries list (Settings). */
export const countryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Choose a country');
export const DEFAULT_COUNTRY = 'IN';

/* ── lead ─────────────────────────────────────────────────────────────────── */

const optionalText = z.string().trim().min(1).max(500);
const productsOfInterestField = z
  .array(leadProductOfInterestSchema)
  .transform((arr) => [...new Set(arr)]);

/** Extra numbers on a lead besides `phone` and `altPhone`, e.g. a partner or a site engineer. */
export const MAX_OTHER_PHONES = 20;
export const leadPhoneSchema = z.object({
  label: z.string().trim().min(1, 'Say whose number this is').max(40),
  phone: phoneSchema,
});
export type LeadPhoneDto = z.infer<typeof leadPhoneSchema>;

export const leadCoordinatesSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
}).strict().refine(({ latitude, longitude }) => latitude !== 0 || longitude !== 0, 'Invalid GPS location');
export type LeadCoordinates = z.infer<typeof leadCoordinatesSchema>;

export const leadSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  altPhone: z.string().nullable(),
  otherPhones: z.array(z.object({ label: z.string(), phone: z.string() })).default([]),
  email: z.string().nullable(),
  city: z.string().nullable(),
  notes: z.string().nullable(),
  /** Null until someone sets it. */
  priority: leadPrioritySchema.nullable().default(null),
  coordinates: leadCoordinatesSchema.nullable().optional(),
  address: z.string().nullable().default(null),
  /** The one person to deal with, when that is not the lead by name. */
  contactName: z.string().nullable().default(null),
  country: z.string().default(DEFAULT_COUNTRY),
  productsOfInterest: z.array(leadProductOfInterestSchema).default([]),
  source: leadSourceSchema,
  status: leadStatusSchema,
  statusChangedAt: z.string(),
  /** Not Won/Lost and unchanged for longer than the configured number of days. */
  isStuck: z.boolean(),
  assignedTo: z.object({ id: z.string(), name: z.string() }).nullable(),
  lostReason: z.string().nullable(),
  /** Set when the lead is won: the CUSTOMER account created for them. */
  customerId: z.string().nullable(),
  /** Start of the latest answered call. */
  lastContactedAt: z.string().nullable().default(null),
  nextFollowUpAt: z.string().nullable().default(null),
  nextAction: z.string().nullable().default(null),
  /** The Estimation team on this lead (★ `lead` gets the alerts). */
  estimators: z
    .array(z.object({ id: z.string(), name: z.string(), lead: z.boolean() }))
    .default([]),
  /** Everyone working on the lead besides the owner and estimators, and what they do. */
  team: z
    .array(
      z.object({ id: z.string(), name: z.string(), role: z.string(), part: leadTeamPartSchema }),
    )
    .default([]),
  /** Departments whose team lead is switched off in Settings from assigning their people. */
  teamLeadsCannotAssign: z.array(z.string()).default([]),
  measurementAt: z.string().nullable().default(null),
  estimateAt: z.string().nullable().default(null),
  /** Marking it won now would open projects, so the person is asked which. */
  winOpensProjects: z.boolean().optional(),
  createdAt: z.string(),
});
export type LeadDto = z.infer<typeof leadSchema>;

/** Puts estimators on a lead (Admin, Sales leader, Estimation head). `leadId` defaults to the first. */
export const setEstimatorsBodySchema = z.object({
  userIds: z.array(z.string().min(1)).max(10),
  leadId: z.string().min(1).nullable().optional(),
});
export type SetEstimatorsBodyDto = z.infer<typeof setEstimatorsBodySchema>;

export const leadIdParamsSchema = z.object({ id: z.string().min(1) });

/** Puts someone on the lead's team (for ESTIMATE: an estimator). */
export const addLeadMemberBodySchema = z.object({
  userId: z.string().min(1),
  part: leadTeamPartSchema,
});
export type AddLeadMemberBodyDto = z.infer<typeof addLeadMemberBodySchema>;
export const leadMemberParamsSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
});
export const teamCandidatesQuerySchema = z.object({ part: leadTeamPartSchema });
export const leadTeamCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
});
export type LeadTeamCandidateDto = z.infer<typeof leadTeamCandidateSchema>;

export const createLeadBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: phoneSchema,
  altPhone: phoneSchema.optional(),
  email: z.string().trim().email().optional(),
  city: optionalText.optional(),
  notes: z.string().trim().min(1).max(2000).optional(),
  productsOfInterest: productsOfInterestField.optional(),
  source: leadSourceSchema,
  priority: leadPrioritySchema.optional(),
  address: optionalText.optional(),
  contactName: z.string().trim().min(1).max(120).optional(),
  country: countryCodeSchema.optional(),
});
export type CreateLeadBodyDto = z.infer<typeof createLeadBodySchema>;

/** Send `null` to clear an optional field; omit a key to leave it alone. */
export const updateLeadBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    phone: phoneSchema,
    altPhone: phoneSchema.nullable(),
    otherPhones: z.array(leadPhoneSchema).max(MAX_OTHER_PHONES),
    email: z.string().trim().email().nullable(),
    city: optionalText.nullable(),
    notes: z.string().trim().min(1).max(2000).nullable(),
    productsOfInterest: productsOfInterestField,
    source: leadSourceSchema,
    priority: leadPrioritySchema.nullable(),
    address: optionalText.nullable(),
    contactName: z.string().trim().min(1).max(120).nullable(),
    country: countryCodeSchema,
    nextFollowUpAt: z.coerce.date().nullable(),
    nextAction: z.string().trim().min(1).max(200).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateLeadBodyDto = z.infer<typeof updateLeadBodySchema>;

export const assignLeadBodySchema = z.object({
  /** A SALES user's id, or `null` to unassign. */
  userId: z.string().min(1).nullable(),
});
export type AssignLeadBodyDto = z.infer<typeof assignLeadBodySchema>;

/** Several leads to one sales person at once (Admin, Sales leader). */
export const bulkAssignLeadsBodySchema = z.object({
  leadIds: z.array(z.string().min(1)).min(1).max(100),
  userId: z.string().min(1),
});
export type BulkAssignLeadsBodyDto = z.infer<typeof bulkAssignLeadsBodySchema>;
export const bulkAssignLeadsResultSchema = z.object({
  assigned: z.number().int(),
  /** Already taken by someone, or not found. */
  skipped: z.number().int(),
});
export type BulkAssignLeadsResultDto = z.infer<typeof bulkAssignLeadsResultSchema>;
export const assignOptionsSchema = z.object({
  salespeople: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Does this person deal with unassigned leads (the filter, the red dot)? */
  seesUnassigned: z.boolean(),
});
export type AssignOptionsDto = z.infer<typeof assignOptionsSchema>;

export const salesBriefSchema = z
  .object({
    requirements: z.string().trim().max(1500).optional(),
    commitments: z.string().trim().max(1000).optional(),
    deliveryDate: z.string().date().optional(),
  })
  .strict();
export type SalesBriefDto = z.infer<typeof salesBriefSchema>;

export const changeLeadStatusBodySchema = z
  .object({
    status: leadStatusSchema,
    note: z.string().trim().min(1).max(1000).optional(),
    lostReason: z.string().trim().min(1).max(500).optional(),
    /** Required for FOLLOW_UP: when to follow up (the reminder comes at 9 am that day). */
    followUpAt: z.coerce.date().optional(),
    nextAction: z.string().trim().min(1).max(200).optional(),
    /** Required for MEASUREMENT_SCHEDULED and DESIGN_ESTIMATE_SCHEDULED. */
    scheduledAt: z.coerce.date().optional(),
    /** MEASUREMENT_SCHEDULED: who measures (put on the lead's team). */
    measurerId: z.string().min(1).optional(),
    /**
     * WON only: the projects to open, one per project type, with their names. Empty: none (only the
     * customer is added). Left out: one project, of the type the lead's interests point at.
     */
    projects: z
      .array(
        z.object({
          projectTypeId: z.string().min(1).max(40),
          name: z.string().trim().min(1, 'Name the project').max(160),
          siteAddress: z.string().trim().min(1).max(500).optional(),
          salesBrief: salesBriefSchema.optional(),
        }),
      )
      .max(10)
      .refine(
        (list) => new Set(list.map((p) => p.projectTypeId)).size === list.length,
        'One project per type',
      )
      .optional(),
  })
  .refine((v) => v.status !== 'LOST' || v.lostReason !== undefined, {
    message: 'Give a reason when marking a lead as lost',
    path: ['lostReason'],
  })
  .refine((v) => v.status !== 'FOLLOW_UP' || v.followUpAt !== undefined, {
    message: 'Choose the follow-up date',
    path: ['followUpAt'],
  })
  .refine(
    (v) =>
      (v.status !== 'MEASUREMENT_SCHEDULED' && v.status !== 'DESIGN_ESTIMATE_SCHEDULED') ||
      v.scheduledAt !== undefined,
    { message: 'Choose the date', path: ['scheduledAt'] },
  );
export type ChangeLeadStatusBodyDto = z.infer<typeof changeLeadStatusBodySchema>;

const csvEnum = <T extends z.ZodTypeAny>(item: T) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(item).min(1))
    .optional();

export const listLeadsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).optional(),
  /** One status or several, comma separated. */
  status: csvEnum(leadStatusSchema),
  source: csvEnum(leadSourceSchema),
  product: csvEnum(leadProductOfInterestSchema),
  priority: csvEnum(leadPrioritySchema),
  /** `me`, `unassigned`, or a user id. Sales users are always limited to their own leads. */
  assignedTo: z.string().min(1).optional(),
  stuck: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  excludeLost: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /** Open leads by follow-up date (business timezone): before today, today, or the next 7 days. */
  followUp: z.enum(['OVERDUE', 'TODAY', 'WEEK']).optional(),
  /** Open leads whose follow-up is due today (business timezone) or overdue, oldest first. */
  followUpDue: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type ListLeadsQueryDto = z.infer<typeof listLeadsQuerySchema>;
export const leadPageSchema = paginatedSchema(leadSchema);
/** Only contact and measurement fields. Won is the sole stage needed for the edit lock. */
export const measurementLeadSchema = leadSchema.pick({
  id: true, name: true, contactName: true, phone: true, altPhone: true,
  otherPhones: true, coordinates: true, address: true, city: true, country: true, measurementAt: true,
}).extend({ status: z.literal('WON').optional() });
export const measurementLeadPageSchema = paginatedSchema(measurementLeadSchema);

/* ── calls ────────────────────────────────────────────────────────────────── */

export const MAX_CALL_SECONDS = 4 * 60 * 60;

export const recordCallBodySchema = z.object({
  /** When the call began, from the phone's call log. */
  startedAt: z.coerce.date(),
  durationSec: z.number().int().min(0).max(MAX_CALL_SECONDS),
  answered: z.boolean(),
  outcome: callOutcomeSchema.optional(),
  note: z.string().trim().min(1).max(1000).optional(),
});
export type RecordCallBodyDto = z.infer<typeof recordCallBodySchema>;

export const callSchema = z.object({
  id: z.string(),
  leadId: z.string(),
  user: z.object({ id: z.string(), name: z.string() }),
  startedAt: z.string(),
  durationSec: z.number(),
  answered: z.boolean(),
  outcome: callOutcomeSchema.nullable(),
  note: z.string().nullable(),
});
export type CallDto = z.infer<typeof callSchema>;

export const callStatsQuerySchema = z.object({
  /** Inclusive start / exclusive end of the window; defaults to today (server time). */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export type CallStatsQueryDto = z.infer<typeof callStatsQuerySchema>;

export const callStatSchema = z.object({
  user: z.object({ id: z.string(), name: z.string() }),
  calls: z.number().int(),
  answered: z.number().int(),
  talkSeconds: z.number().int(),
});
export type CallStatDto = z.infer<typeof callStatSchema>;

/* ── visits ───────────────────────────────────────────────────────────────── */

export const VISIT_MEDIA_KINDS = ['IMAGE', 'VIDEO'] as const;
export const visitMediaKindSchema = z.enum(VISIT_MEDIA_KINDS);
export type VisitMediaKind = z.infer<typeof visitMediaKindSchema>;

export const MAX_MEDIA_PER_VISIT = 20;

export const visitMediaInputSchema = z.object({
  kind: visitMediaKindSchema,
  publicId: z.string().min(1).max(300),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  bytes: z.number().int().positive().optional(),
  durationSec: z.number().nonnegative().optional(),
});
export type VisitMediaInputDto = z.infer<typeof visitMediaInputSchema>;

export const visitMediaSchema = z.object({
  kind: visitMediaKindSchema,
  publicId: z.string(),
  url: z.string(),
  thumbUrl: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationSec: z.number().nullable(),
});
export type VisitMediaDto = z.infer<typeof visitMediaSchema>;

export const recordVisitBodySchema = z.object({
  /** Defaults to now. */
  at: z.coerce.date().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  note: z.string().trim().min(1).max(1000).optional(),
  photoUrl: z.string().url().optional(),
  /** A photo uploaded with the ticket from `POST /api/leads/:id/visits/photo-upload/sign`. Wins over `photoUrl`. */
  photoPublicId: z.string().min(1).max(300).optional(),
  /** Photos and videos uploaded via `POST /api/leads/:id/visits/media-upload/sign`. */
  media: z.array(visitMediaInputSchema).max(50).optional(),
  /** A MEASUREMENT visit moves the lead to Measurement done. */
  purpose: visitPurposeSchema.optional(),
  /** GPS accuracy in metres, when the location came from the phone. */
  accuracyM: z.number().nonnegative().max(100_000).optional(),
});
export type RecordVisitBodyDto = z.infer<typeof recordVisitBodySchema>;

export const visitSchema = z.object({
  id: z.string(),
  leadId: z.string(),
  user: z.object({ id: z.string(), name: z.string() }),
  at: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  note: z.string().nullable(),
  photoUrl: z.string().nullable(),
  media: z.array(visitMediaSchema).default([]),
  purpose: visitPurposeSchema.nullable().default(null),
  accuracyM: z.number().nullable().default(null),
});
export type VisitDto = z.infer<typeof visitSchema>;

/* ── design deliverables ─────────────────────────────────────────────────── */

export const DESIGN_MEDIA_KINDS = ['IMAGE', 'VIDEO', 'FILE'] as const;
export const designMediaKindSchema = z.enum(DESIGN_MEDIA_KINDS);
export type DesignMediaKind = z.infer<typeof designMediaKindSchema>;

export const designMediaInputSchema = z.object({
  kind: designMediaKindSchema,
  publicId: z.string().min(1).max(300),
  fileName: z.string().trim().min(1).max(200).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  bytes: z.number().int().positive().optional(),
  durationSec: z.number().nonnegative().optional(),
  resourceType: z.enum(['image', 'video', 'raw']).optional(),
  format: z.string().max(20).optional(),
});
export type DesignMediaInputDto = z.infer<typeof designMediaInputSchema>;

export const designMediaSchema = z.object({
  kind: designMediaKindSchema,
  publicId: z.string(),
  fileName: z.string().nullable(),
  url: z.string(),
  thumbUrl: z.string().nullable(),
  downloadUrl: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationSec: z.number().nullable(),
});
export type DesignMediaDto = z.infer<typeof designMediaSchema>;

const workEditSchema = z.object({ id: z.string().min(1), previousNote: z.string().nullable() });

export const completeLeadDesignBodySchema = z.object({
  editEntry: workEditSchema.optional(),
  // Older mobile clients use this field for measurements.
  editMeasurement: workEditSchema.optional(),
  note: z.string().trim().min(1).max(2000).optional(),
  media: z.array(designMediaInputSchema).max(50).optional(),
  /**
   * The finished one: moves the lead to Measurement done / Design done / Estimate done. Only the
   * department's lead or an Admin. Older apps leave it out on the design route, which counts as final.
   */
  final: z.boolean().optional(),
});
export type CompleteLeadDesignBodyDto = z.infer<typeof completeLeadDesignBodySchema>;

export const leadDesignSchema = z.object({
  id: z.string(),
  leadId: z.string(),
  kind: leadWorkKindSchema.default('DESIGN'),
  deletedAt: z.string().optional(),
  deletedBy: z.string().optional(),
  final: z.boolean().default(true),
  user: z.object({ id: z.string(), name: z.string() }),
  at: z.string(),
  note: z.string().nullable(),
  media: z.array(designMediaSchema).default([]),
});
export type LeadDesignDto = z.infer<typeof leadDesignSchema>;
export const leadWorkParamsSchema = z.object({ id: z.string().min(1), kind: leadWorkKindSchema });

/* ── timeline ─────────────────────────────────────────────────────────────── */

export const leadActivitySchema = z.object({
  id: z.string(),
  type: leadActivityTypeSchema,
  at: z.string(),
  by: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** Type-specific details, e.g. `{ from, to, note }` for a status change. */
  data: z.record(z.unknown()),
});
export type LeadActivityDto = z.infer<typeof leadActivitySchema>;

/* ── import ───────────────────────────────────────────────────────────────── */

export const MAX_IMPORT_ROWS = 500;

/** Rows are validated one by one on the server, so a single bad row never fails the whole file. */
export const importLeadsBodySchema = z.object({
  /** Used for rows that have no `source` of their own. */
  defaultSource: leadSourceSchema.default('OTHER'),
  rows: z
    .array(
      z.object({
        name: z.string(),
        phone: z.string(),
        altPhone: z.string().optional(),
        email: z.string().optional(),
        city: z.string().optional(),
        notes: z.string().optional(),
        source: z.string().optional(),
        address: z.string().optional(),
        contactName: z.string().optional(),
        /** A country's code or name. */
        country: z.string().optional(),
      }),
    )
    .min(1)
    .max(MAX_IMPORT_ROWS),
});
export type ImportLeadsBodyDto = z.infer<typeof importLeadsBodySchema>;

export const importResultSchema = z.object({
  created: z.number().int(),
  /** Phone numbers that already exist as leads (or repeat inside the file). Nothing is overwritten. */
  duplicates: z.array(
    z.object({ row: z.number().int(), phone: z.string(), existingLeadId: z.string().nullable() }),
  ),
  invalid: z.array(z.object({ row: z.number().int(), errors: z.array(z.string()) })),
});
export type ImportResultDto = z.infer<typeof importResultSchema>;

/** Timeline is newest first. A later sales stage alone does not prove a measurement happened. */
export function measurementProgress(
  lead: Pick<LeadDto, 'measurementAt' | 'status' | 'statusChangedAt'>,
  history: readonly LeadActivityDto[],
) {
  const event = history.find(({ type, data }) =>
    (type === 'VISIT' && data['purpose'] === 'MEASUREMENT') ||
    (type === 'WORK_ADDED' && data['kind'] === 'MEASUREMENT' && data['final'] === true) ||
    (type === 'STATUS_CHANGED' && ['MEASUREMENT_DONE', 'MEASUREMENT_SCHEDULED'].includes(String(data['to']))),
  );
  if (event && event.data['to'] !== 'MEASUREMENT_SCHEDULED')
    return { label: 'Completed', at: event.at, by: event.by?.name ?? null };
  if (lead.status === 'MEASUREMENT_DONE')
    return { label: 'Completed', at: lead.statusChangedAt, by: null };
  if (lead.measurementAt || lead.status === 'MEASUREMENT_SCHEDULED' || event)
    return { label: 'Scheduled', at: lead.measurementAt, by: null };
  return { label: 'Pending', at: null, by: null };
}
