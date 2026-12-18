// =============================================================================
// iCalendar (RFC 5545) feed builder
//
// Tasks are published as all-day VEVENTs on their due date, not as VTODOs:
// Google Calendar, Outlook and Apple Calendar all ignore VTODO in subscribed
// calendars, so events are the only thing that shows up everywhere. Events are
// TRANSP:TRANSPARENT so a task never marks the day as busy.
//
// Pure and dependency-free so it can be unit tested; the route that serves it
// is src/routes/calendar/[token].ics/+server.ts.
// =============================================================================

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;

export interface FeedEvent {
  /** Stable id; the same task must always get the same UID so edits update in place. */
  uid: string;
  /** Calendar date as YYYY-MM-DD. */
  date: string;
  summary: string;
  description?: string | null;
  categories?: string[];
  url?: string | null;
  /** ISO timestamp of the last change, for LAST-MODIFIED / SEQUENCE. */
  lastModified?: string | null;
}

export interface FeedCalendar {
  name: string;
  description?: string;
  events: FeedEvent[];
  /** "Now" for DTSTAMP. Injected so output is deterministic in tests. */
  now?: Date;
}

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Fold a content line to at most 75 octets per line (RFC 5545 §3.1).
 * Splits on code points so a multi-byte character is never cut in half.
 */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line;

  const parts: string[] = [];
  let current = '';
  let currentOctets = 0;
  // Continuation lines start with a space, which counts toward the 75.
  let limit = MAX_LINE_OCTETS;

  for (const char of line) {
    const octets = encoder.encode(char).length;
    if (currentOctets + octets > limit) {
      parts.push(current);
      current = '';
      currentOctets = 0;
      limit = MAX_LINE_OCTETS - 1;
    }
    current += char;
    currentOctets += octets;
  }
  parts.push(current);

  return parts.join(CRLF + ' ');
}

/** YYYY-MM-DD → YYYYMMDD (DATE value). */
export function formatDate(key: string): string {
  return key.replace(/-/g, '');
}

/** Date → YYYYMMDDTHHMMSSZ (UTC DATE-TIME value). */
export function formatDateTimeUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** The calendar day after a YYYY-MM-DD key (all-day DTEND is exclusive). */
export function nextDay(key: string): string {
  const d = new Date(`${key}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function eventLines(event: FeedEvent, dtstamp: string): string[] {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${escapeText(event.uid)}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART;VALUE=DATE:${formatDate(event.date)}`,
    `DTEND;VALUE=DATE:${formatDate(nextDay(event.date))}`,
    `SUMMARY:${escapeText(event.summary)}`,
  ];

  if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);

  const categories = (event.categories ?? []).filter((c) => c.trim());
  if (categories.length > 0) lines.push(`CATEGORIES:${categories.map(escapeText).join(',')}`);

  if (event.url) lines.push(`URL:${event.url}`);

  if (event.lastModified) {
    const modified = new Date(event.lastModified);
    if (!Number.isNaN(modified.getTime())) {
      lines.push(`LAST-MODIFIED:${formatDateTimeUtc(modified)}`);
      // Some clients only re-read an event when SEQUENCE goes up. Minutes since
      // the epoch increase with each edit without storing a counter, and stay
      // well inside a 32-bit integer for strict parsers.
      lines.push(`SEQUENCE:${Math.floor(modified.getTime() / 60000)}`);
    }
  }

  lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  return lines;
}

/** Serialise a whole calendar, CRLF line endings and folded lines included. */
export function buildCalendar(calendar: FeedCalendar): string {
  const dtstamp = formatDateTimeUtc(calendar.now ?? new Date());

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Taskmaster//Calendar Feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `NAME:${escapeText(calendar.name)}`,
    `X-WR-CALNAME:${escapeText(calendar.name)}`,
  ];

  if (calendar.description) {
    lines.push(`DESCRIPTION:${escapeText(calendar.description)}`);
    lines.push(`X-WR-CALDESC:${escapeText(calendar.description)}`);
  }

  // Hints for how often to re-fetch (RFC 7986 and the Apple/Outlook extension).
  // Google ignores both and refreshes on its own schedule (roughly 12-24h).
  lines.push('REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H');

  for (const event of calendar.events) lines.push(...eventLines(event, dtstamp));

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}
