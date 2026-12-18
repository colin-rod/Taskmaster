import { redirect, fail } from '@sveltejs/kit';
import { getSupabaseAdmin } from '$lib/server/supabase-admin.js';
import { feedLinks, generateFeedToken } from '$lib/server/calendar-feed.js';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const { data } = await locals.supabase
    .from('profiles')
    .select('calendar_feed_token')
    .eq('id', locals.profileId)
    .maybeSingle();

  const token = data?.calendar_feed_token ?? null;
  return { calendarFeed: token ? feedLinks(url.origin, token) : null };
};

/** Give the profile a fresh feed token, replacing (and invalidating) any old one. */
async function setFeedToken(profileId: string | null, token: string | null) {
  // Form actions don't run the protected layout's redirect, so check here.
  if (!profileId) return { message: 'No profile selected' };
  const { error } = await getSupabaseAdmin()
    .from('profiles')
    .update({ calendar_feed_token: token, updated_at: new Date().toISOString() })
    .eq('id', profileId);
  return error;
}

export const actions: Actions = {
  enableCalendarFeed: async ({ locals }) => {
    const error = await setFeedToken(locals.profileId, generateFeedToken());
    if (error) return fail(500, { feedError: 'Could not create the calendar link' });
    return { feedMessage: 'Calendar link created' };
  },

  resetCalendarFeed: async ({ locals }) => {
    const error = await setFeedToken(locals.profileId, generateFeedToken());
    if (error) return fail(500, { feedError: 'Could not reset the calendar link' });
    return { feedMessage: 'New link created. The old link no longer works.' };
  },

  disableCalendarFeed: async ({ locals }) => {
    const error = await setFeedToken(locals.profileId, null);
    if (error) return fail(500, { feedError: 'Could not turn off the calendar link' });
    return { feedMessage: 'Calendar link turned off' };
  },

  switchProfile: async ({ cookies }) => {
    cookies.delete('profile_id', { path: '/' });
    redirect(303, '/pick-profile');
  },

  updateProfile: async ({ request, locals }) => {
    const formData = await request.formData();
    const displayName = formData.get('display_name')?.toString().trim();

    if (!displayName) {
      return fail(400, { updateError: 'Display name cannot be empty' });
    }

    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: displayName, updated_at: new Date().toISOString() })
      .eq('id', locals.profileId);

    if (error) {
      return fail(500, { updateError: 'Failed to update profile' });
    }

    return { updateSuccess: true };
  },

  uploadAvatar: async ({ request, locals }) => {
    const formData = await request.formData();
    const file = formData.get('avatar') as File | null;

    if (!file || file.size === 0) {
      return fail(400, { avatarError: 'No file provided' });
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
      return fail(400, { avatarError: 'File must be JPEG, PNG, WebP, or GIF' });
    }

    const MAX_BYTES = 5 * 1024 * 1024;
    if (file.size > MAX_BYTES) {
      return fail(400, { avatarError: 'File must be under 5MB' });
    }

    const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
    const filename = `${locals.profileId}.${ext}`;
    const arrayBuffer = await file.arrayBuffer();

    const supabase = getSupabaseAdmin();

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filename, arrayBuffer, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadError) {
      return fail(500, { avatarError: 'Failed to upload image' });
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from('avatars').getPublicUrl(filename);

    // Append cache-bust timestamp so browsers fetch the new image after re-upload
    const avatarUrl = `${publicUrl}?t=${Date.now()}`;

    const { error: dbError } = await supabase
      .from('profiles')
      .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
      .eq('id', locals.profileId);

    if (dbError) {
      return fail(500, { avatarError: 'Image uploaded but profile update failed' });
    }

    return { avatarSuccess: true };
  },
};
