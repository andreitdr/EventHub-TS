export const SESSION_COOKIE = 'eh_session';
export const XSRF_COOKIE = 'XSRF-TOKEN';
export const XSRF_HEADER = 'x-xsrf-token';

/** A session ends after this long without a request. */
export const SESSION_IDLE_MS = 30 * 60 * 1000;
/** ...and always after this long. */
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
/** Time allowed between the password and the second factor. */
export const MFA_PENDING_MS = 5 * 60 * 1000;
/** last_seen_at is refreshed at most this often, to avoid a write per request. */
export const SESSION_TOUCH_MS = 60 * 1000;
