/** Dates are stored in UTC and shown in the browser's time zone and language. */
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : '—';
}

/** "12 Dec 2026, 18:00 – 20:00", or both full dates when it spans days. */
export function formatRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const sameDay = s.toDateString() === e.toDateString();
  return sameDay ? `${dateTime.format(s)} – ${timeOnly.format(e)}` : `${dateTime.format(s)} – ${dateTime.format(e)}`;
}

export function formatDate(iso: string): string {
  return dateOnly.format(new Date(iso));
}

export function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

const ACTION_LABELS: Record<string, string> = {
  OWNER: 'You organize this event',
  STARTED: 'Registration is closed',
  FULL: 'This event is full',
  REGISTERED: 'You are registered',
};

export function registrationLabel(block: string | null): string {
  return block ? (ACTION_LABELS[block] ?? '') : '';
}
