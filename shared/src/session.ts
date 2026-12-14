import { isSessionDate } from './world.ts';

const ISO_INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/;

/** Parses an ISO 8601 instant with an explicit offset, at whole-second precision. */
export function parseIsoInstant(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const match = ISO_INSTANT.exec(text);
  if (!match) return null;
  const [, date, hourText, minuteText, secondText = '00', , zone, , offsetHourText, offsetMinuteText] = match;
  if (!isSessionDate(date)) return null;
  if (Number(hourText) > 23 || Number(minuteText) > 59 || Number(secondText) > 59) return null;
  if (zone !== 'Z') {
    const offsetHour = Number(offsetHourText);
    const offsetMinute = Number(offsetMinuteText);
    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return null;
  }
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000) * 1000;
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

export type ParsedNextSession = { value: string | null } | { error: string };

export function parseNextSessionAt(raw: unknown): ParsedNextSession {
  if (raw === null) return { value: null };
  const ms = parseIsoInstant(raw);
  if (ms === null) return { error: 'Informe uma data e hora válidas.' };
  return { value: new Date(ms).toISOString() };
}

function partsInTimeZone(instant: string | number | Date, timeZone: string, options: Intl.DateTimeFormatOptions): Record<string, string> {
  const date = instant instanceof Date ? instant : new Date(instant);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, ...options }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

/** `AAAA-MM-DD` of the instant in the chosen time zone. */
export function localDateInTimeZone(instant: string | number | Date, timeZone: string): string {
  const parts = partsInTimeZone(instant, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** `HH:mm` of the instant in the chosen time zone. */
export function formatTimeInTimeZone(instant: string | number | Date, timeZone: string): string {
  const parts = partsInTimeZone(instant, timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${parts.hour}:${parts.minute}`;
}

/** `DD/MM/AAAA HH:mm` of the instant in the chosen time zone. */
export function formatDateTimeInTimeZone(instant: string | number | Date, timeZone: string): string {
  const parts = partsInTimeZone(instant, timeZone, {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}
