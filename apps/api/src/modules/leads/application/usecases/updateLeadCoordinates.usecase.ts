import type { LeadCoordinates } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { Actor, LeadAccess } from '../services/leadAccess.js';

export class UpdateLeadCoordinatesUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly leads: LeadRepositoryPort,
  ) {}

  async execute(actor: Actor, id: string, coordinates: LeadCoordinates): Promise<void> {
    if (actor.role !== 'MEASUREMENT' && actor.role !== 'DESIGNER') throw AppError.forbidden();
    const lead = await this.access.load(id, actor);
    if (lead.status === 'WON') throw AppError.conflict('Won leads are locked.');
    if (!(await this.leads.update(id, { coordinates }))) throw AppError.notFound('Lead not found.');
  }
}
