import type { Request, Response } from 'express';
import { expect, it, vi } from 'vitest';
import { authenticate } from './authenticate.middleware.js';
import { optionalAuthenticate } from './optionalAuthenticate.middleware.js';
import { signAccessToken } from './jwt.util.js';

it('denies a valid staff token at cutoff, treats optional requests as anonymous and propagates lookup errors', async () => {
  const check = vi.fn().mockResolvedValue(false);
  const req = {
    headers: { authorization: 'Bearer ' + signAccessToken('staff', 'SALES') },
    app: { locals: { staffAccessAllowed: check } },
  } as unknown as Request;
  const next = vi.fn();
  authenticate(req, {} as Response, next);
  await Promise.resolve();
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  optionalAuthenticate(req, {} as Response, next);
  await Promise.resolve();
  expect(next).toHaveBeenLastCalledWith();
  expect(req.user).toBeUndefined();
  const error = new Error('lookup failed');
  check.mockRejectedValueOnce(error);
  authenticate(req, {} as Response, next);
  await Promise.resolve();
  expect(next).toHaveBeenLastCalledWith(error);
});

it('distinguishes tokens issued on opposite sides of a withdrawal in the same second', async () => {
  const restored = Date.parse('2026-11-20T06:00:00.500Z');
  const now = vi.spyOn(Date, 'now');
  try {
    const check = async (_id: string, issuedAt: number) => issuedAt >= restored;
    for (const offset of [-1, 1]) {
      now.mockReturnValue(restored + offset);
      const req = {
        headers: { authorization: 'Bearer ' + signAccessToken('staff', 'SALES') },
        app: { locals: { staffAccessAllowed: check } },
      } as unknown as Request;
      now.mockReturnValue(restored + 2);
      const next = vi.fn();
      authenticate(req, {} as Response, next);
      await Promise.resolve();
      if (offset < 0) expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
      else expect(req.user?.sub).toBe('staff');
    }
  } finally {
    now.mockRestore();
  }
});
