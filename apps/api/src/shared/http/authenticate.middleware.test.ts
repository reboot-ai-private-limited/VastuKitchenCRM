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
