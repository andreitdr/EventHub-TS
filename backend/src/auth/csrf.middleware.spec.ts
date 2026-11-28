import type { NextFunction, Request, Response } from 'express';
import { csrfMiddleware } from './csrf.middleware.js';

function run(req: Partial<Request>) {
  const res = { cookie: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn() as NextFunction;
  csrfMiddleware({ appOrigin: 'http://localhost:8080', secure: false })(req as Request, res as unknown as Response, next);
  return { res, next };
}

describe('csrfMiddleware', () => {
  it('issues a token cookie and lets safe methods through', () => {
    const { res, next } = run({ method: 'GET', cookies: {}, headers: {} });
    expect(res.cookie).toHaveBeenCalledWith('XSRF-TOKEN', expect.any(String), expect.objectContaining({ sameSite: 'strict', httpOnly: false }));
    expect(next).toHaveBeenCalled();
  });

  it('accepts a matching header', () => {
    const { next } = run({ method: 'POST', cookies: { 'XSRF-TOKEN': 'abc' }, headers: { 'x-xsrf-token': 'abc' } });
    expect(next).toHaveBeenCalled();
  });

  it.each([
    ['missing header', { 'XSRF-TOKEN': 'abc' }, {}],
    ['wrong header', { 'XSRF-TOKEN': 'abc' }, { 'x-xsrf-token': 'abd' }],
    ['foreign origin', { 'XSRF-TOKEN': 'abc' }, { 'x-xsrf-token': 'abc', origin: 'https://evil.example' }],
  ])('refuses a POST with %s', (_, cookies, headers) => {
    const { res, next } = run({ method: 'POST', cookies, headers });
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
