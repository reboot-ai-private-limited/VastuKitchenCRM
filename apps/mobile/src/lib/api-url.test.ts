import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { apiHostOf, normalizeApiUrl } from './api-url';

describe('normalizeApiUrl', () => {
  it('trims and drops trailing slashes', () => {
    assert.equal(normalizeApiUrl(' https://api.x.com/api/ ', false), 'https://api.x.com/api');
  });
  it('refuses a missing value', () => {
    assert.throws(() => normalizeApiUrl(undefined, true), /must be set/);
  });
  it('allows http only in dev', () => {
    assert.equal(normalizeApiUrl('http://localhost:4000/api', true), 'http://localhost:4000/api');
    assert.throws(() => normalizeApiUrl('http://localhost:4000/api', false), /https/);
  });
});

describe('apiHostOf', () => {
  it('shows just the host', () => {
    assert.equal(apiHostOf('https://api.vaastukitchen.com/api'), 'api.vaastukitchen.com');
  });
});
