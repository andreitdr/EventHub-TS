/**
 * Rate limits for sign-in style routes, per client IP. 10 per minute by default; the E2E stack raises it with
 * AUTH_RATE_LIMIT_PER_MINUTE because all its browsers share one IP. Read once, when the app starts.
 */
const perMinute = Math.max(1, Number(process.env.AUTH_RATE_LIMIT_PER_MINUTE) || 10);

/** Sign-in, sign-up, password change, passkey sign-in. */
export const AUTH_THROTTLE = { default: { limit: perMinute, ttl: 60_000 } };

/** Six-digit codes must not be guessable: half the sign-in limit, at least 5. */
export const CODE_THROTTLE = { default: { limit: Math.max(5, Math.floor(perMinute / 2)), ttl: 60_000 } };
