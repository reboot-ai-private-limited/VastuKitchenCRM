import { describe, expect, it } from 'vitest';
import { mediaKindOf, needsReason } from './operations';

describe('operations helpers', () => {
  it('asks for a reason only when a set date moves', () => {
    expect(needsReason(null, '2026-12-05')).toBe(false);
    expect(needsReason('2026-12-05', '2026-12-05')).toBe(false);
    expect(needsReason('2026-12-05', '2026-12-08')).toBe(true);
  });
  it('maps picked files to media kinds', () => {
    const f = (type: string) => new File(['x'], 'x', { type });
    expect(mediaKindOf(f('image/jpeg'))).toBe('IMAGE');
    expect(mediaKindOf(f('video/mp4'))).toBe('VIDEO');
    expect(mediaKindOf(f('audio/webm'))).toBe('AUDIO');
    expect(mediaKindOf(f('application/pdf'))).toBe('FILE');
  });
});
