import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homeTabForRole, primaryTabsForRole } from './roles';

test('a known role keeps its own tabs', () => {
  assert.deepEqual(primaryTabsForRole('MEASUREMENT'), ['home', 'leads', 'projects', 'alerts']);
  assert.equal(homeTabForRole('HR').title, 'Board');
});

test('a role this build has never heard of gets basic tabs instead of crashing', () => {
  assert.deepEqual(primaryTabsForRole('SOME_NEW_ROLE'), ['home', 'alerts']);
  assert.deepEqual(homeTabForRole('SOME_NEW_ROLE'), { title: 'Home', icon: 'home' });
});
