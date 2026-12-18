-- Calendar feed: subscribe to your tasks from Google Calendar, Apple Calendar,
-- Outlook or any other app that takes an iCalendar (.ics) URL.
--
-- Calendar apps fetch the feed from their own servers, so they can't send the
-- profile_id cookie the rest of the app relies on. Instead each profile gets a
-- random, unguessable token that is part of the feed URL
-- (/calendar/<token>.ics). The token is the credential: anyone with the link
-- sees the tasks that profile can see, so Settings lets the user reset it
-- (old link stops working) or turn the feed off (token cleared).
--
-- NULL means the feed is off. The token is generated server-side in
-- src/routes/(protected)/settings/+page.server.ts.

alter table public.profiles
  add column if not exists calendar_feed_token text;

-- One profile per token, and the feed endpoint looks profiles up by it.
create unique index if not exists idx_profiles_calendar_feed_token
  on public.profiles (calendar_feed_token)
  where calendar_feed_token is not null;
