import { describe, expect, it } from 'vitest';
import { deliveryState } from './project-deliveries';

describe('deliveryState', () => {
  it('says where a delivery stands', () => {
    expect(deliveryState({ status: 'DONE', availability: 'READY' }).label).toBe('Delivered');
    expect(deliveryState({ status: 'CANCELLED', availability: 'WAITING' }).label).toBe('Cancelled');
    expect(deliveryState({ status: 'READY', availability: 'READY' }).label).toBe('Ready to send');
    expect(deliveryState({ status: 'READY', availability: 'PARTIAL' }).label).toBe('Part ready');
    expect(deliveryState({ status: 'READY', availability: 'WAITING' }).label).toBe('Waiting for stock');
  });
});
