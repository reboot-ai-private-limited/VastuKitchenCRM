import type { ChangeLeadStatusBodyDto, LeadStatus } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadPatch } from '../../domain/lead.entity.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { DirectoryUser, UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { LeadTeamUseCase } from './team.usecase.js';
import type { Actor, LeadAccess } from '../services/leadAccess.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

/**
 * Any status can move to any other. Every change is logged and resets `statusChangedAt`.
 * Won: finds-or-creates the CUSTOMER account, stores it on the lead, and announces `lead.won`. The
 * first win makes the project. Later wins make another only when the lead was deliberately started
 * again for a new project (`newProjectRequested`), so moving a Won lead away and back never makes a
 * second project by accident.
 */
/** What a designer / an estimator may set (anyone else: any status). */
const OWN_STATUSES: Partial<Record<Actor['role'], readonly LeadStatus[]>> = {
  DESIGNER: [
    'MEASUREMENT_SCHEDULED',
    'MEASUREMENT_DONE',
    'DESIGN_IN_PROGRESS',
    'DESIGN_DONE',
    // Where there is no Estimation team, the designers estimate too.
    'DESIGN_ESTIMATE_SCHEDULED',
    'DESIGN_ESTIMATE_DONE',
  ],
  ESTIMATION: ['DESIGN_DONE', 'DESIGN_ESTIMATE_SCHEDULED', 'DESIGN_ESTIMATE_DONE'],
  MEASUREMENT: ['MEASUREMENT_SCHEDULED', 'MEASUREMENT_DONE'],
};

const differs = (next: Date | undefined, current: Date | null): boolean =>
  next !== undefined && next.getTime() !== current?.getTime();

export class ChangeLeadStatusUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly views: LeadViewBuilder,
    private readonly now: () => Date = () => new Date(),
    /** Puts the measurer on the team when measurement is booked. */
    private readonly team?: LeadTeamUseCase,
  ) {}

  async execute(actor: Actor, id: string, input: ChangeLeadStatusBodyDto): Promise<LeadView> {
    const lead = await this.access.load(id, actor);
    // Each team moves only its own part of the pipeline, forwards or back (a step can be redone).
    const own = OWN_STATUSES[actor.role];
    if (own && !own.includes(input.status)) {
      throw AppError.forbidden(
        actor.role === 'DESIGNER'
          ? 'Designers update measurement and design stages only.'
          : actor.role === 'MEASUREMENT'
            ? 'The measurement team updates the measurement stages only.'
            : 'Estimators update the estimate stages only.',
      );
    }
    if (input.status === 'DESIGN_DONE' && actor.role === 'DESIGNER' && !actor.isLead) {
      throw AppError.forbidden('Only the design team lead marks a design done.');
    }
    // A won lead has a customer account and a project behind it. Only Admin may move it back;
    // the project is NOT deleted when they do.
    if (lead.status === 'WON' && actor.role !== 'ADMIN') {
      throw AppError.forbidden('This lead is won. Ask an admin if its status needs to change.');
    }
    // The same status again is how a date is moved or an update logged. Never for Won: that could
    // make a second project.
    const same = lead.status === input.status;
    const moved =
      (input.status === 'FOLLOW_UP' && differs(input.followUpAt, lead.nextFollowUpAt)) ||
      (input.status === 'MEASUREMENT_SCHEDULED' && differs(input.scheduledAt, lead.measurementAt)) ||
      (input.status === 'DESIGN_ESTIMATE_SCHEDULED' && differs(input.scheduledAt, lead.estimateAt));
    const somethingNew =
      moved ||
      !!input.note ||
      !!input.measurerId ||
      (input.status === 'LOST' && input.lostReason !== lead.lostReason) ||
      (input.status === 'FOLLOW_UP' && !!input.nextAction && input.nextAction !== lead.nextAction);
    if (same && (input.status === 'WON' || !somethingNew)) {
      throw AppError.badRequest(
        input.status === 'WON'
          ? 'This lead is already won.'
          : `This lead is already ${input.status}. Add a note or a new date.`,
      );
    }

    const now = this.now();
    const patch: LeadPatch = {
      status: input.status,
      statusChangedAt: now,
      lostReason: input.status === 'LOST' ? (input.lostReason ?? null) : null,
    };
    if (input.status === 'FOLLOW_UP' && input.followUpAt) {
      patch.nextFollowUpAt = input.followUpAt;
      if (input.nextAction) patch.nextAction = input.nextAction;
    }
    // A follow-up is over once the lead moves on, so it stops showing as overdue and reminding.
    if (input.status !== 'FOLLOW_UP' && !same && lead.nextFollowUpAt) {
      patch.nextFollowUpAt = null;
      patch.nextAction = null;
    }
    if (input.status === 'MEASUREMENT_SCHEDULED') patch.measurementAt = input.scheduledAt ?? null;
    if (input.status === 'DESIGN_ESTIMATE_SCHEDULED') patch.estimateAt = input.scheduledAt ?? null;

    // Who measures: any active staff member; they join the team.
    let measurer: DirectoryUser | undefined;
    if (input.status === 'MEASUREMENT_SCHEDULED' && input.measurerId) {
      [measurer] = await this.directory.find([input.measurerId]);
      if (!measurer || measurer.active === false || measurer.role === 'CUSTOMER')
        throw AppError.badRequest('Choose who will measure.', [
          { path: ['measurerId'], message: 'Not an active staff member' },
        ]);
      // Naming someone else here puts them on the team, so the team lead's switch covers it too.
      const newcomer =
        measurer.id !== actor.id && !lead.members.some((m) => m.userId === input.measurerId);
      if (newcomer && actor.isLead && !(await this.access.mayStaffOwnTeam(actor)))
        throw AppError.forbidden('Ask the Sales leader or an Admin to add who measures.');
    }

    let announce = false;
    let again = false;
    if (input.status === 'WON' && lead.customerId === null) {
      const customer = await this.directory.ensureCustomer({ name: lead.name, phone: lead.phone });
      patch.customerId = customer.id;
      announce = true;
    } else if (input.status === 'WON' && lead.newProjectRequested) {
      announce = true;
      again = true;
    }
    // Won consumes the request: the next project needs a new "start again".
    if (input.status === 'WON') patch.newProjectRequested = false;

    const updated = await this.leads.update(id, patch);
    if (!updated) throw AppError.notFound('Lead not found.');

    await this.activities.add({
      leadId: id,
      type: 'STATUS_CHANGED',
      byUserId: actor.id,
      at: now,
      data: {
        from: lead.status,
        to: input.status,
        ...(input.note ? { note: input.note } : {}),
        ...(input.lostReason && input.status === 'LOST' ? { lostReason: input.lostReason } : {}),
        ...(patch.nextFollowUpAt ? { followUpAt: patch.nextFollowUpAt.toISOString() } : {}),
        ...(input.scheduledAt && input.status !== 'FOLLOW_UP'
          ? { scheduledAt: input.scheduledAt.toISOString() }
          : {}),
        ...(measurer ? { measurer: measurer.name } : {}),
        ...(same && moved ? { rescheduled: true } : {}),
      },
    });

    let current = updated;
    if (measurer && this.team) {
      current = (
        await this.team.put(
          actor,
          updated,
          measurer,
          measurer.role === 'MEASUREMENT' ? 'MEASUREMENT' : 'OTHER',
        )
      ).lead;
    }

    if (input.status === 'MEASUREMENT_DONE' && !same) {
      this.events.leadMeasurementDone?.({
        leadId: updated.id,
        leadName: updated.name,
        byUserId: actor.id,
      });
    } else if (input.status === 'DESIGN_ESTIMATE_DONE' && !same) {
      this.events.leadEstimateDone?.({
        leadId: updated.id,
        leadName: updated.name,
        assignedToId: updated.assignedToId,
        byUserId: actor.id,
      });
    }

    if (input.status === 'WON' || lead.status === 'WON') {
      this.events.leadWonChanged?.({ leadId: updated.id, won: input.status === 'WON', at: now });
    }

    if (announce && updated.customerId) {
      this.events.leadWon({
        leadId: updated.id,
        customerId: updated.customerId,
        name: updated.name,
        phone: updated.phone,
        byUserId: actor.id,
        interests: [...updated.productsOfInterest],
        at: now,
        ...(input.projects ? { projects: input.projects } : {}),
        ...(again ? { again: true } : {}),
      });
    }

    const [view] = await this.views.build([current]);
    return view!;
  }
}
