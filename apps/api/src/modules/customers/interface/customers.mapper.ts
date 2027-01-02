import type { CustomerDto } from '@vastu/contracts';
import type { CustomerView } from '../application/services/customerViews.js';

export const toCustomerDto = (v: CustomerView): CustomerDto => {
  const flags: CustomerDto['flags'] = [];
  if (!v.lead) flags.push('NO_LEAD');
  if (v.projects.length === 0) flags.push('NO_PROJECT');
  return {
    id: v.id,
    name: v.name,
    phone: v.phone,
    city: v.city, contactName: v.contactName,
    country: v.country,
    address: v.address,
    productTypes: v.lead?.productsOfInterest ?? [],
    leadId: v.lead?.id ?? null,
    leadStatus: v.lead?.status ?? null,
    owner: v.owner,
    projects: v.projects.map((p) => ({
      id: p.id,
      name: p.name,
      orderNumber: p.orderNumber ?? null,
      stage: p.stage,
      createdAt: p.createdAt.toISOString(),
    })),
    projectsCount: v.projects.length,
    activeProjects: v.projects.filter((p) => p.stage !== 'CLOSED').length,
    startedAgain: !!v.lead && v.lead.status !== 'WON' && v.lead.status !== 'LOST' && v.projects.length > 0,
    lastActivityAt: v.lastActivityAt.toISOString(),
    createdAt: v.createdAt.toISOString(),
    flags,
    valid: !!v.lead || v.projects.length > 0,
  };
};
