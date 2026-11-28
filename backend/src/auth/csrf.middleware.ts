import type { NextFunction, Request, Response } from 'express';
import { randomToken, safeEqual } from '../common/crypto.js';
import type { ErrorBody } from '../common/http-error.filter.js';
import { XSRF_COOKIE, XSRF_HEADER } from './auth.constants.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection, two layers on top of SameSite=Strict cookies:
 *  1. Double-submit token: a readable XSRF-TOKEN cookie that Angular's HttpClient echoes in X-XSRF-TOKEN.
 *  2. Origin check: a browser request with an Origin header must come from the app's own origin.
 */
export function csrfMiddleware(opts: { appOrigin: string; secure: boolean }) {
  return (req: Request, res: Response, next: NextFunction) => {
    let cookie = (req.cookies as Record<string, string> | undefined)?.[XSRF_COOKIE];
    if (!cookie) {
      cookie = randomToken(24);
      res.cookie(XSRF_COOKIE, cookie, { sameSite: 'strict', secure: opts.secure, path: '/', httpOnly: false });
    }
    if (SAFE.has(req.method)) return next();

    const origin = req.headers.origin;
    const header = req.headers[XSRF_HEADER];
    const originOk = !origin || origin === opts.appOrigin;
    const tokenOk = typeof header === 'string' && safeEqual(header, cookie);
    if (originOk && tokenOk) return next();

    const body: ErrorBody = {
      statusCode: 403,
      error: 'Forbidden',
      message: 'Your session security token is missing or out of date. Reload the page and try again.',
      details: [],
    };
    res.status(403).json(body);
  };
}
