import { describe, expect, it } from 'vitest';
import type { SignInDeviceDto } from '@vastu/contracts';
import { describeDevice } from './sign-ins';

const base: SignInDeviceDto = {
  id: '1',
  phone: null,
  client: 'mobile',
  method: null,
  platform: null,
  osVersion: null,
  deviceName: null,
  browser: null,
  appVersion: null,
  firstSeenAt: '',
  lastSeenAt: '',
  signInCount: 0,
};

describe('describeDevice', () => {
  it('names the handset, or says it is unknown', () => {
    expect(
      describeDevice({ ...base, deviceName: 'Pixel 8', platform: 'Android', osVersion: '16', appVersion: '1.2' }),
    ).toBe('Pixel 8 · Android 16 · app 1.2');
    expect(describeDevice(base)).toBe('App (unknown device)');
  });

  it('names the browser for the web', () => {
    expect(describeDevice({ ...base, client: 'web', browser: 'Chrome', platform: 'Windows' })).toBe(
      'Chrome on Windows',
    );
    expect(describeDevice({ ...base, client: 'web' })).toBe('Web (unknown browser)');
  });
});
