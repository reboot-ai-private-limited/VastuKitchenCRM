import { describe, expect, it } from 'vitest';
import { scopeFor } from './scope.js';

describe('scopeFor', () => {
  it('gives Admin everything and plain staff only their own', () => {
    expect(scopeFor({ role: 'ADMIN' }, 'leads')).toBe('all');
    expect(scopeFor({ role: 'SALES' }, 'leads')).toBe('assigned');
  });
  it('lets a Sales leader see every lead and proposal, but not every project', () => {
    const leader = { role: 'SALES' as const, isLead: true };
    expect(scopeFor(leader, 'leads')).toBe('all');
    expect(scopeFor(leader, 'proposals')).toBe('all');
    expect(scopeFor(leader, 'projects')).toBe('assigned');
  });
  it('lets the Design head see every project', () => {
    expect(scopeFor({ role: 'DESIGNER', isLead: true }, 'projects')).toBe('all');
    expect(scopeFor({ role: 'DESIGNER' }, 'projects')).toBe('assigned');
  });
});
