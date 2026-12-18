import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

import { visibleTo } from '$lib/server/task-visibility';
import { toDateInputValue } from '$lib/utils/dates';
import type { FeedEvent } from '$lib/utils/ical';

// =============================================================================
// Calendar feed
//
// Each profile can have a secret token (profiles.calendar_feed_token) that
// unlocks /calendar/<token>.ics. The feed holds the open tasks with a due date
// that the profile can see — the same visibility rule as every other view.
// See supabase/migrations/20261218_calendar_feed.sql.
// =============================================================================

/** 32 random bytes, base64url: 43 URL-safe characters. */
export function generateFeedToken(): string {
  return randomBytes(32).toString('base64url');
}

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function isFeedToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value);
}

export interface FeedLinks {
  /** https URL to paste into any calendar app. */
  httpsUrl: string;
  /** webcal:// URL — opens the subscribe dialog in Apple Calendar / Outlook. */
  webcalUrl: string;
  /** Opens Google Calendar's "add calendar" screen with the feed filled in. */
  googleUrl: string;
}

export function feedLinks(origin: string, token: string): FeedLinks {
  const httpsUrl = `${origin.replace(/\/$/, '')}/calendar/${token}.ics`;
  const webcalUrl = httpsUrl.replace(/^https?:\/\//, 'webcal://');
  const googleUrl = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcalUrl)}`;
  return { httpsUrl, webcalUrl, googleUrl };
}

/** Open tasks older than this aren't published, to keep the feed small. */
const OVERDUE_WINDOW_DAYS = 365;
const MAX_EVENTS = 2000;

interface FeedTaskRow {
  id: string;
  title: string;
  notes: string | null;
  due_at: string;
  list_id: string | null;
  updated_at: string | null;
  list: { name: string } | { name: string }[] | null;
}

export function taskToFeedEvent(task: FeedTaskRow, origin: string): FeedEvent | null {
  const date = toDateInputValue(task.due_at);
  if (!date) return null;

  const list = Array.isArray(task.list) ? task.list[0] : task.list;
  const listName = list?.name ?? null;
  const base = origin.replace(/\/$/, '');
  const url = task.list_id ? `${base}/lists/${task.list_id}` : `${base}/inbox`;

  const description = [task.notes?.trim(), listName ? `List: ${listName}` : null, `Open in Taskmaster: ${url}`]
    .filter(Boolean)
    .join('\n\n');

  return {
    uid: `${task.id}@taskmaster`,
    date,
    summary: task.title,
    description,
    categories: listName ? [listName] : [],
    url,
    lastModified: task.updated_at,
  };
}

/** The profile a token belongs to, or null when the token is unknown. */
export async function findProfileByFeedToken(
  supabase: SupabaseClient,
  token: string
): Promise<{ id: string; display_name: string | null } | null> {
  if (!isFeedToken(token)) return null;
  const { data } = await supabase
    .from('profiles')
    .select('id, display_name')
    .eq('calendar_feed_token', token)
    .maybeSingle();
  return data ?? null;
}

/** Feed events for every open, dated task the profile can see. */
export async function loadFeedEvents(
  supabase: SupabaseClient,
  profileId: string,
  origin: string,
  now: Date = new Date()
): Promise<FeedEvent[]> {
  const since = new Date(now);
  since.setUTCDate(since.getUTCDate() - OVERDUE_WINDOW_DAYS);

  const { data, error } = await visibleTo(
    supabase
      .from('tasks')
      .select('id, title, notes, due_at, list_id, updated_at, list:task_lists(name)')
      .not('due_at', 'is', null)
      .gte('due_at', since.toISOString().slice(0, 10))
      .not('status', 'in', '(done,canceled)')
      .order('due_at', { ascending: true })
      .limit(MAX_EVENTS),
    profileId
  );

  if (error) throw new Error(`Calendar feed query failed: ${error.message}`);

  return ((data ?? []) as FeedTaskRow[])
    .map((task) => taskToFeedEvent(task, origin))
    .filter((e): e is FeedEvent => e !== null);
}
