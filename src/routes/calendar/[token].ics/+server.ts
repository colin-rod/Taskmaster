import { error } from '@sveltejs/kit';

import { findProfileByFeedToken, loadFeedEvents } from '$lib/server/calendar-feed';
import { buildCalendar } from '$lib/utils/ical';
import type { RequestHandler } from './$types';

// Public on purpose: calendar apps fetch this from their own servers without
// the profile_id cookie. The secret token in the URL is the credential (see
// supabase/migrations/20261218_calendar_feed.sql), and the tasks are scoped
// with the usual visibility rule in loadFeedEvents().
export const GET: RequestHandler = async ({ params, locals, url }) => {
  const profile = await findProfileByFeedToken(locals.supabase, params.token);
  // Unknown, reset and malformed tokens all look the same.
  if (!profile) error(404, 'Not found');

  let events;
  try {
    events = await loadFeedEvents(locals.supabase, profile.id, url.origin);
  } catch (err) {
    console.error('[calendar-feed]', err instanceof Error ? err.message : err);
    error(500, 'Calendar feed unavailable');
  }

  const name = profile.display_name ? `Taskmaster — ${profile.display_name}` : 'Taskmaster';
  const body = buildCalendar({
    name,
    description: 'Open tasks with a due date, from Taskmaster.',
    events,
  });

  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="taskmaster.ics"',
      // Always serve fresh data; calendar apps decide their own polling.
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
};
