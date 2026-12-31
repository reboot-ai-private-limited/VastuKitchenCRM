import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MATRIX, STAFF_ROLES, type StaffRole } from '@vastu/contracts';
import { staffMenu } from './staff-menu';

const hr = { leave: true, payslips: true, approvals: false };
const menu = (role: StaffRole, openLeads = 0, stock = false) =>
  staffMenu({ role, isLead: false, attendanceType: 'GPS', openLeads, hr, stock });
const titles = (role: StaffRole, openLeads = 0) =>
  menu(role, openLeads).more.flatMap((g) => g.items.map((i) => i.title));

test('every team has Today and Alerts, and at most 4 tabs', () => {
  for (const role of STAFF_ROLES) {
    const { tabs } = menu(role);
    assert.equal(tabs[0], 'home');
    assert.equal(tabs.at(-1), 'alerts');
    assert.ok(tabs.length <= 4, role);
  }
});

test('Sales: Leads and Projects up front, To-dos one tap away', () => {
  assert.deepEqual(menu('SALES').tabs, ['home', 'leads', 'projects', 'alerts']);
  assert.ok(titles('SALES').includes('To-dos'));
});

test('To-dos is in the bar for the teams that work from them', () => {
  for (const role of ['DESIGNER', 'OFFICE', 'PRODUCTION', 'FACTORY', 'DISPATCH', 'ACCOUNTS', 'INSTALLATION'] as const)
    assert.ok(menu(role).tabs.includes('todos'), role);
  assert.deepEqual(menu('TECHNICIAN').tabs, ['home', 'complaints', 'todos', 'alerts']);
});

test('a team that only views leads gets "My leads" while it is on one', () => {
  assert.ok(!menu('DISPATCH').tabs.includes('leads'));
  assert.ok(!titles('DISPATCH').some((t) => t.includes('eads')));
  assert.ok(titles('DISPATCH', 2).includes('My leads'));
});

test('Designers always have Leads in the bar and Projects under More', () => {
  assert.deepEqual(menu('DESIGNER', 3).tabs, ['home', 'todos', 'leads', 'alerts']);
  assert.deepEqual(menu('DESIGNER', 0).tabs, ['home', 'todos', 'leads', 'alerts']);
  assert.ok(titles('DESIGNER').includes('Projects'));
});

test('what is not in the bar is under More, and nothing is listed twice', () => {
  for (const role of STAFF_ROLES.filter((r) => r !== 'HR')) {
    const bar = menu(role, 1).tabs;
    const more = menu(role, 1).more.flatMap((g) => g.items.map((i) => i.key));
    assert.equal(new Set(more).size, more.length, role);
    for (const key of ['projects', 'todos', 'complaints']) {
      const sees = DEFAULT_MATRIX[role][key as 'projects'].level !== 'NONE';
      assert.equal(sees, bar.includes(key as 'projects') || more.includes(key), `${role} ${key}`);
    }
  }
});

test('the Admin switching a section off removes it everywhere', () => {
  const perms = structuredClone(DEFAULT_MATRIX.SALES);
  perms.todos = { level: 'NONE', scope: 'OWN' };
  perms.complaints = { level: 'NONE', scope: 'OWN' };
  const m = staffMenu({ role: 'SALES', isLead: false, attendanceType: null, perms, openLeads: 0, hr, stock: false });
  const all = [...m.tabs, ...m.more.flatMap((g) => g.items.map((i) => i.key))];
  assert.ok(!all.includes('todos') && !all.includes('complaints'));
});

test('Back office reaches Customers', () => {
  assert.ok(titles('OFFICE').includes('Customers'));
});

test('HR keeps its own bar', () => {
  assert.deepEqual(menu('HR').tabs, ['home', 'team', 'alerts']);
});

test('Factory and Dispatch reach the Warehouse from More, first', () => {
  for (const role of ['FACTORY', 'DISPATCH', 'OFFICE'] as const) {
    const m = staffMenu({ role, isLead: false, attendanceType: null, openLeads: 0, hr, stock: false, warehouse: true });
    assert.equal(m.more[0]?.items[0]?.title, 'Warehouse', role);
  }
  assert.ok(!titles('SALES').includes('Warehouse'));
});

test('the Factory lead and Dispatch get Gate pass under More; others do not', () => {
  const m = (role: StaffRole, gatePass: boolean) =>
    staffMenu({ role, isLead: false, attendanceType: null, openLeads: 0, hr, stock: false, gatePass })
      .more.flatMap((g) => g.items.map((i) => i.title));
  assert.ok(m('DISPATCH', true).includes('Gate pass'));
  assert.ok(m('FACTORY', true).includes('Gate pass'));
  assert.ok(!m('SALES', false).includes('Gate pass'));
});

test('Expenses is under HR only when claims are on or the person has some', () => {
  const at = (expenses: boolean) =>
    staffMenu({ role: 'SALES', isLead: false, attendanceType: null, openLeads: 0, hr, stock: false, expenses })
      .more.flatMap((g) => g.items.map((i) => i.title));
  assert.ok(at(true).includes('Expenses'));
  assert.ok(!at(false).includes('Expenses'));
});

test('Measurement keeps Leads visible regardless of count unless access is disabled', () => {
  for (const count of [0, 1]) {
    assert.deepEqual(menu('MEASUREMENT', count).tabs, ['home', 'todos', 'leads', 'alerts']);
  }
  const perms = structuredClone(DEFAULT_MATRIX.MEASUREMENT);
  perms.leads = { level: 'NONE', scope: 'OWN' };
  const result = staffMenu({
    role: 'MEASUREMENT', isLead: false, attendanceType: null, perms, openLeads: 1, hr, stock: false,
  });
  assert.ok(!result.tabs.includes('leads'));
  assert.ok(!result.more.some((group) => group.items.some((item) => item.key === 'leads')));
});
