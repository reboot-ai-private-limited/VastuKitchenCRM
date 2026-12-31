import { measurementProgress, type LeadActivityDto } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import type { LeadSource, LeadStatus } from '@vastu/contracts';
import {
  DEFAULT_FILTERS,
  canAddWork,
  filtersToSearch,
  formatPhone,
  leadPermissions,
  leadRowActions,
  parseFilters,
  telUrl,
  whatsappUrl,
} from './leads';

const params = (q: string) => new URLSearchParams(q);

describe('lead filters in the URL', () => {
  it('round-trips', () => {
    const f = {
      ...DEFAULT_FILTERS,
      search: 'sharma',
      status: ['VISIT', 'CONTACTED'] as LeadStatus[],
      source: ['JUSTDIAL', 'WEBSITE'] as LeadSource[],
      product: ['MODULAR_KITCHEN', 'WARDROBE'],
      assignedTo: 'me',
      stuck: true,
      page: 3,
      view: 'board' as const,
    };
    expect(parseFilters(params(filtersToSearch(f)))).toEqual(f);
  });
  it('keeps only known statuses and sources', () => {
    expect(parseFilters(params('status=VISIT,NOPE&source=JUSTDIAL,x')).status).toEqual(['VISIT']);
    expect(parseFilters(params('source=JUSTDIAL,x')).source).toEqual(['JUSTDIAL']);
  });
  it('omits defaults', () => {
    expect(filtersToSearch(DEFAULT_FILTERS)).toBe('');
  });
  it('ignores junk', () => {
    expect(parseFilters(params('status=NOPE&source=x&page=-4&stuck=yes'))).toEqual(DEFAULT_FILTERS);
  });
});

describe('phone helpers', () => {
  it('builds links from 10 digits', () => {
    expect(whatsappUrl('9876543210')).toBe('https://wa.me/919876543210');
    expect(telUrl('9876543210')).toBe('tel:+919876543210');
    expect(formatPhone('9876543210')).toBe('98765 43210');
  });
});

describe('lead permissions', () => {
  it('office can add but not act', () => {
    const p = leadPermissions('OFFICE');
    expect(p.add).toBe(true);
    expect(p.changeStatus).toBe(false);
    expect(p.edit).toBe(false);
  });
  it('only Admin and Sales leaders assign', () => {
    expect(leadPermissions('ADMIN').assign).toBe(true);
    expect(leadPermissions('SALES', true).assign).toBe(true);
    expect(leadPermissions('SALES', false).assign).toBe(false);
    expect(leadPermissions('OFFICE', true).assign).toBe(false);
    expect(leadPermissions('DESIGNER', true).assign).toBe(false);
  });
});

describe('the row actions', () => {
  it('Admin: status, assign, proposal; Sales: status, proposal; Sales leader adds assign; Office: none', () => {
    expect(leadRowActions(leadPermissions('ADMIN'), 'NEW')).toEqual([
      'status',
      'assign',
      'proposal',
    ]);
    expect(leadRowActions(leadPermissions('SALES'), 'NEW')).toEqual(['status', 'proposal']);
    expect(leadRowActions(leadPermissions('SALES', true), 'NEW')).toEqual(['status', 'assign', 'proposal']);
    expect(leadRowActions(leadPermissions('OFFICE'), 'NEW')).toEqual([]);
  });

  it('a won lead cannot change status any more', () => {
    expect(leadRowActions(leadPermissions('ADMIN'), 'WON')).toEqual(['assign', 'proposal']);
  });
});

it('keeps measurement editing independent from other lead work', () => {
  expect(canAddWork('TECHNICIAN', 'MEASUREMENT')).toBe(true);
  expect(canAddWork('DESIGNER', 'MEASUREMENT')).toBe(false);
  expect(canAddWork('DESIGNER', 'ESTIMATE')).toBe(false);
  expect(canAddWork('DESIGNER', 'DESIGN')).toBe(true);
  expect(canAddWork('MEASUREMENT', 'ESTIMATE')).toBe(false);
  expect(canAddWork('MEASUREMENT', 'DESIGN')).toBe(false);
  expect(leadPermissions('MEASUREMENT', true)).toMatchObject({
    changeStatus: false, edit: false, sendProposal: false, viewVisits: false,
  });
});

it('tracks measurement through later stages without assuming drafts are complete', () => {
  const lead = { status: 'DESIGN_DONE' as const, measurementAt: null, statusChangedAt: '2026-12-30' };
  const by = { id: 'm', name: 'Asha' };
  const event: LeadActivityDto = { id: 'a', by, at: '2026-12-28', type: 'WORK_ADDED', data: { kind: 'MEASUREMENT', final: false } };
  expect(measurementProgress(lead, [event]).label).toBe('Pending');
  const visit: LeadActivityDto = { ...event, type: 'VISIT', data: { purpose: 'MEASUREMENT' } };
  expect(measurementProgress(lead, [visit])).toEqual({ label: 'Completed', at: visit.at, by: 'Asha' });
  expect(measurementProgress(lead, [{ ...event, data: { ...event.data, final: true } }]).label).toBe('Completed');
  expect(measurementProgress(lead, [{ ...event, type: 'STATUS_CHANGED', data: { to: 'MEASUREMENT_SCHEDULED' } }, visit]).label).toBe('Scheduled');
});
