import { beforeEach, describe, expect, it, vi } from 'vitest';

const { env, setVapidDetails, from } = vi.hoisted(() => ({
  env: { CRON_SECRET: 'secret' } as Record<string, string | undefined>,
  setVapidDetails: vi.fn(),
  from: vi.fn(),
}));

vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('web-push', () => ({ default: { setVapidDetails, sendNotification: vi.fn() } }));
vi.mock('$lib/server/supabase-admin.js', () => ({ getSupabaseAdmin: () => ({ from }) }));

import { GET } from './+server';

/** Chainable query stub: every filter returns itself, awaiting gives `result`. */
function query(result: unknown) {
  const q: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  };
  for (const m of ['select', 'limit', 'lte', 'not', 'neq']) q[m] = () => q;
  return q;
}

const call = (auth = 'Bearer secret') =>
  GET({
    request: new Request('http://localhost/api/cron/notifications', {
      headers: { authorization: auth },
    }),
  } as Parameters<typeof GET>[0]) as Promise<Response>;

describe('GET /api/cron/notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    env.CRON_SECRET = 'secret';
    from.mockImplementation(() => query({ data: [], error: null }));
  });

  it('rejects a wrong secret without touching the database', async () => {
    expect((await call('Bearer nope')).status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects "Bearer undefined" when CRON_SECRET is not set', async () => {
    env.CRON_SECRET = undefined;
    expect((await call('Bearer undefined')).status).toBe(401);
  });

  it('queries the database even when no reminders are due', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0 });
    expect(from).toHaveBeenCalledTimes(5);
    expect(setVapidDetails).not.toHaveBeenCalled();
  });

  it.each(['profiles', 'tasks'])('returns 500 when reading %s fails', async (broken) => {
    from.mockImplementation((table: string) =>
      query(
        table === broken
          ? { data: null, error: { message: 'TypeError: fetch failed' } }
          : { data: [], error: null }
      )
    );
    expect((await call()).status).toBe(500);
  });
});
