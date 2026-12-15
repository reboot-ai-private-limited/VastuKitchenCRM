import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTERS,
  filtersToSearch,
  formatPhone,
  leadPermissions,
  leadRowActions,
  mayAssignLead,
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
      status: 'VISIT' as const,
      source: 'JUSTDIAL' as const,
      product: 'MODULAR_KITCHEN' as const,
      assignedTo: 'me',
      stuck: true,
      page: 3,
      view: 'board' as const,
    };
    expect(parseFilters(params(filtersToSearch(f)))).toEqual(f);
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
  it('admin and sales assign; office and others do not', () => {
    expect(leadPermissions('ADMIN').assign).toBe(true);
    expect(leadPermissions('SALES').assign).toBe(true);
    expect(leadPermissions('OFFICE').assign).toBe(false);
  });

  it('the pool is for Admin and Sales leaders only', () => {
    expect(leadPermissions('ADMIN').pool).toBe(true);
    expect(leadPermissions('SALES', true).pool).toBe(true);
    expect(leadPermissions('SALES', false).pool).toBe(false);
    expect(leadPermissions('DESIGNER', true).pool).toBe(false);
  });

  it('a sales person assigns their own lead, a leader any on the team, Admin any', () => {
    const mine = { assignedTo: { id: 'u1' } };
    const theirs = { assignedTo: { id: 'u2' } };
    expect(mayAssignLead('SALES', false, 'u1', mine)).toBe(true);
    expect(mayAssignLead('SALES', false, 'u1', theirs)).toBe(false);
    expect(mayAssignLead('SALES', true, 'u1', theirs)).toBe(true);
    expect(mayAssignLead('ADMIN', false, 'a', theirs)).toBe(true);
    expect(mayAssignLead('OFFICE', true, 'o', mine)).toBe(false);
  });
});

describe('the row actions', () => {
  it('Admin and Sales: status, assign, proposal; Office: none', () => {
    expect(leadRowActions(leadPermissions('ADMIN'), 'NEW')).toEqual([
      'status',
      'assign',
      'proposal',
    ]);
    expect(leadRowActions(leadPermissions('SALES'), 'NEW')).toEqual(['status', 'assign', 'proposal']);
    expect(leadRowActions(leadPermissions('SALES'), 'NEW', false)).toEqual(['status', 'proposal']);
    expect(leadRowActions(leadPermissions('OFFICE'), 'NEW')).toEqual([]);
  });

  it('a won lead cannot change status any more', () => {
    expect(leadRowActions(leadPermissions('ADMIN'), 'WON')).toEqual(['assign', 'proposal']);
  });
});
