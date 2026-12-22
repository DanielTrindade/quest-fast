import { isSessionDate } from '@quest-fast/shared';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** An ISO instant as the local value of an `<input type="datetime-local">`, to the minute. */
export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A local `datetime-local` value turned into a UTC ISO instant, or null when invalid. */
export function fromDateTimeLocalValue(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,3})?)?$/.exec(value);
  if (!match) return null;
  const [, datePart, hourText, minuteText] = match;
  if (!isSessionDate(datePart) || Number(hourText) > 23 || Number(minuteText) > 59) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** The IANA time zone the browser is in; the server does not know the viewer's local day. */
export function viewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
