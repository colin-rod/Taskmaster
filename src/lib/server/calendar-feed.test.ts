import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  feedLinks,
  findProfileByFeedToken,
  generateFeedToken,
  isFeedToken,
  loadFeedEvents,
  taskToFeedEvent,
} from './calendar-feed.js';

/** Records every builder call and resolves to `result`, like a PostgREST query. */
function fakeSupabase(result: { data: unknown; error: unknown }) {
  const calls: { table?: string; method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'not', 'gte', 'order', 'limit', 'or', 'eq']) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    };
  }
  builder.maybeSingle = () => Promise.resolve(result);
  builder.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  const client = {
    from: (table: string) => {
      calls.push({ table, method: 'from', args: [table] });
      return builder;
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const PROFILE = '11111111-2222-3333-4444-555555555555';

describe('feed tokens', () => {
  it('generates 43-character URL-safe tokens that pass validation', () => {
    const token = generateFeedToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isFeedToken(token)).toBe(true);
  });

  it('generates a different token each time', () => {
    expect(generateFeedToken()).not.toBe(generateFeedToken());
  });

  it('rejects anything that is not a token', () => {
    expect(isFeedToken('')).toBe(false);
    expect(isFeedToken('short')).toBe(false);
    expect(isFeedToken('a'.repeat(42) + '/')).toBe(false);
    expect(isFeedToken(null)).toBe(false);
  });
});

describe('feedLinks', () => {
  const links = feedLinks('https://taskmaster.example.com/', 'TOKEN');

  it('builds https and webcal URLs', () => {
    expect(links.httpsUrl).toBe('https://taskmaster.example.com/calendar/TOKEN.ics');
    expect(links.webcalUrl).toBe('webcal://taskmaster.example.com/calendar/TOKEN.ics');
  });

  it('builds a Google Calendar subscribe link', () => {
    expect(links.googleUrl).toBe(
      'https://calendar.google.com/calendar/render?cid=' +
        encodeURIComponent('webcal://taskmaster.example.com/calendar/TOKEN.ics')
    );
  });
});

describe('taskToFeedEvent', () => {
  const base = {
    id: 'task-1',
    title: 'Book dentist',
    notes: 'Ask about Saturday',
    due_at: '2026-12-20T00:00:00+00:00',
    list_id: 'list-1',
    updated_at: '2026-12-18T09:00:00+00:00',
    list: { name: 'Errands' },
  };

  it('maps a task in a list to an event on its due date', () => {
    const event = taskToFeedEvent(base, 'https://app.example.com');
    expect(event).toMatchObject({
      uid: 'task-1@taskmaster',
      date: '2026-12-20',
      summary: 'Book dentist',
      categories: ['Errands'],
      url: 'https://app.example.com/lists/list-1',
      lastModified: '2026-12-18T09:00:00+00:00',
    });
    expect(event?.description).toContain('Ask about Saturday');
    expect(event?.description).toContain('List: Errands');
  });

  it('links Inbox tasks to the Inbox and handles PostgREST array relations', () => {
    const event = taskToFeedEvent({ ...base, list_id: null, list: [], notes: null }, 'https://app.example.com');
    expect(event?.url).toBe('https://app.example.com/inbox');
    expect(event?.categories).toEqual([]);
    expect(event?.description).not.toContain('List:');
  });

  it('skips tasks whose due date cannot be parsed', () => {
    expect(taskToFeedEvent({ ...base, due_at: 'not a date' }, 'https://app.example.com')).toBeNull();
  });
});

describe('loadFeedEvents', () => {
  it('scopes the query to tasks the profile can see, open and dated only', async () => {
    const { client, calls } = fakeSupabase({ data: [], error: null });
    await loadFeedEvents(client, PROFILE, 'https://app.example.com', new Date('2026-12-18T00:00:00Z'));

    expect(calls[0]).toMatchObject({ method: 'from', args: ['tasks'] });
    expect(calls).toContainEqual({
      method: 'or',
      args: [`owner_id.eq.${PROFILE},assigned_to_user_id.eq.${PROFILE},is_shared.eq.true`],
    });
    expect(calls).toContainEqual({ method: 'not', args: ['due_at', 'is', null] });
    expect(calls).toContainEqual({ method: 'not', args: ['status', 'in', '(done,canceled)'] });
    expect(calls).toContainEqual({ method: 'gte', args: ['due_at', '2025-12-18'] });
  });

  it('maps rows to events', async () => {
    const { client } = fakeSupabase({
      data: [
        {
          id: 't1',
          title: 'Water plants',
          notes: null,
          due_at: '2026-12-19T00:00:00+00:00',
          list_id: null,
          updated_at: null,
          list: null,
        },
      ],
      error: null,
    });
    const events = await loadFeedEvents(client, PROFILE, 'https://app.example.com');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ uid: 't1@taskmaster', date: '2026-12-19', summary: 'Water plants' });
  });

  it('throws when the query fails', async () => {
    const { client } = fakeSupabase({ data: null, error: { message: 'boom' } });
    await expect(loadFeedEvents(client, PROFILE, 'https://app.example.com')).rejects.toThrow('boom');
  });
});

describe('findProfileByFeedToken', () => {
  it('does not query the database for a malformed token', async () => {
    const { client, calls } = fakeSupabase({ data: { id: PROFILE, display_name: 'X' }, error: null });
    expect(await findProfileByFeedToken(client, 'not-a-token')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('looks a valid token up by exact match', async () => {
    const token = generateFeedToken();
    const { client, calls } = fakeSupabase({ data: { id: PROFILE, display_name: 'X' }, error: null });
    expect(await findProfileByFeedToken(client, token)).toEqual({ id: PROFILE, display_name: 'X' });
    expect(calls).toContainEqual({ method: 'eq', args: ['calendar_feed_token', token] });
  });
});
