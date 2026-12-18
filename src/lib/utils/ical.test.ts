import { describe, it, expect } from 'vitest';
import { buildCalendar, escapeText, foldLine, formatDateTimeUtc, nextDay } from './ical.js';

const NOW = new Date('2026-12-18T14:30:05.123Z');

function unfold(ics: string): string[] {
  return ics.replace(/\r\n /g, '').split('\r\n');
}

describe('escapeText', () => {
  it('escapes backslashes, semicolons, commas and newlines', () => {
    expect(escapeText('a\\b;c,d\ne\r\nf')).toBe('a\\\\b\\;c\\,d\\ne\\nf');
  });
});

describe('foldLine', () => {
  it('leaves short lines alone', () => {
    expect(foldLine('SUMMARY:Buy milk')).toBe('SUMMARY:Buy milk');
  });

  it('folds long lines to at most 75 octets each', () => {
    const line = 'DESCRIPTION:' + 'x'.repeat(200);
    const folded = foldLine(line);
    const physical = folded.split('\r\n');
    expect(physical.length).toBeGreaterThan(1);
    for (const p of physical) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    for (const p of physical.slice(1)) expect(p.startsWith(' ')).toBe(true);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });

  it('never splits a multi-byte character', () => {
    const line = 'SUMMARY:' + 'ü'.repeat(60) + '🧺'.repeat(10);
    const folded = foldLine(line);
    for (const p of folded.split('\r\n')) {
      expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
      expect(p).not.toContain('\uFFFD');
    }
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });
});

describe('date helpers', () => {
  it('formats UTC date-times without separators or milliseconds', () => {
    expect(formatDateTimeUtc(NOW)).toBe('20261218T143005Z');
  });

  it('rolls over months and years for the exclusive end date', () => {
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });
});

describe('buildCalendar', () => {
  const ics = buildCalendar({
    name: 'Taskmaster — Colin',
    description: 'Open tasks',
    now: NOW,
    events: [
      {
        uid: 'abc@taskmaster',
        date: '2026-12-31',
        summary: 'Pay rent, finally; really',
        description: 'Line one\nLine two',
        categories: ['Home'],
        url: 'https://example.com/lists/1',
        lastModified: '2026-12-17T10:00:00+00:00',
      },
    ],
  });
  const lines = unfold(ics);

  it('uses CRLF line endings and ends with one', () => {
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('wraps everything in a VCALENDAR with the required properties', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('PRODID:-//Taskmaster//Calendar Feed//EN');
    expect(lines).toContain('X-WR-CALNAME:Taskmaster — Colin');
    expect(lines.at(-2)).toBe('END:VCALENDAR');
  });

  it('publishes a task as a transparent all-day event', () => {
    expect(lines).toContain('BEGIN:VEVENT');
    expect(lines).toContain('UID:abc@taskmaster');
    expect(lines).toContain('DTSTAMP:20261218T143005Z');
    expect(lines).toContain('DTSTART;VALUE=DATE:20261231');
    expect(lines).toContain('DTEND;VALUE=DATE:20270101');
    expect(lines).toContain('TRANSP:TRANSPARENT');
    expect(lines).not.toContain('BEGIN:VTODO');
  });

  it('escapes text fields', () => {
    expect(lines).toContain('SUMMARY:Pay rent\\, finally\\; really');
    expect(lines).toContain('DESCRIPTION:Line one\\nLine two');
    expect(lines).toContain('CATEGORIES:Home');
  });

  it('derives LAST-MODIFIED and an increasing SEQUENCE from the edit time', () => {
    expect(lines).toContain('LAST-MODIFIED:20261217T100000Z');
    const seq = Math.floor(Date.parse('2026-12-17T10:00:00Z') / 60000);
    expect(lines).toContain(`SEQUENCE:${seq}`);
  });

  it('produces a valid empty calendar with no tasks', () => {
    const empty = unfold(buildCalendar({ name: 'Taskmaster', events: [], now: NOW }));
    expect(empty).not.toContain('BEGIN:VEVENT');
    expect(empty).toContain('END:VCALENDAR');
  });
});
