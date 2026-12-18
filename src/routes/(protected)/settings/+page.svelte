<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { calendarSettings } from '$lib/stores/calendarSettings.js';
  import { theme } from '$lib/stores/theme.js';
  import { Sun, Moon, Copy, Check, CalendarPlus } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { subscribeToPush, unsubscribeFromPush, getExistingSubscription, getPushPermissionState } from '$lib/push.js';

  import type { PageData, ActionData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  // Push notifications state
  let permissionState = $state<NotificationPermission>('default');
  let isSubscribed = $state(false);
  let loading = $state(false);
  let supported = $state(false);

  $effect(() => {
    supported = 'serviceWorker' in navigator && 'PushManager' in window;
    if (!supported) return;

    permissionState = getPushPermissionState();
    getExistingSubscription().then((sub) => {
      isSubscribed = !!sub;
    });
  });

  // Calendar feed
  let feedCopied = $state(false);

  async function copyFeedUrl() {
    if (!data.calendarFeed) return;
    try {
      await navigator.clipboard.writeText(data.calendarFeed.httpsUrl);
      feedCopied = true;
      toast.success('Calendar link copied');
      setTimeout(() => (feedCopied = false), 2000);
    } catch {
      toast.error('Could not copy. Select the link and copy it manually.');
    }
  }

  /** Form enhancer for the feed actions: optional confirm, then toast the result. */
  function feedAction(confirmText?: string): import('@sveltejs/kit').SubmitFunction {
    return ({ cancel }) => {
      if (confirmText && !window.confirm(confirmText)) {
        cancel();
        return;
      }
      return async ({ result, update }) => {
        await update({ reset: false });
        if (result.type === 'success' && typeof result.data?.feedMessage === 'string') {
          toast.success(result.data.feedMessage);
        } else if (result.type === 'failure' && typeof result.data?.feedError === 'string') {
          toast.error(result.data.feedError);
        }
      };
    };
  }

  // Profile editing state
  let editingName = $state(false);
  // svelte-ignore state_referenced_locally
  let nameValue = $state(data.profile?.display_name ?? '');
  // svelte-ignore state_referenced_locally
  let avatarPreviewUrl = $state<string | null>(data.profile?.avatar_url ?? null);

  function handleFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      avatarPreviewUrl = URL.createObjectURL(file);
    }
  }

  function getInitials(name: string | null): string {
    if (name) {
      return name
        .split(' ')
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);
    }
    return (data.profile?.email ?? '?')[0].toUpperCase();
  }

  async function toggleNotifications() {
    loading = true;
    try {
      if (isSubscribed) {
        const ok = await unsubscribeFromPush();
        if (ok) {
          isSubscribed = false;
          toast.success('Push notifications disabled');
        } else {
          toast.error('Failed to disable notifications');
        }
      } else {
        const ok = await subscribeToPush();
        if (ok) {
          isSubscribed = true;
          permissionState = getPushPermissionState();
          toast.success('Push notifications enabled');
        } else {
          permissionState = getPushPermissionState();
          if (permissionState === 'denied') {
            toast.error('Notification permission denied. Please enable in browser settings.');
          } else {
            toast.error('Failed to enable notifications');
          }
        }
      }
    } finally {
      loading = false;
    }
  }
</script>

<div>
  <h1 class="text-page-title font-accent page-title-accent mb-8">Settings</h1>

  <div class="space-y-6">
    <!-- Edit Profile -->
    <div class="rounded-lg border p-4">
      <h2 class="text-sm font-medium mb-3">Edit Profile</h2>

      <!-- Avatar + photo upload -->
      <form
        method="POST"
        action="?/uploadAvatar"
        enctype="multipart/form-data"
        use:enhance
        class="flex items-center gap-4 mb-4"
      >
        <div
          class="flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white flex-shrink-0 overflow-hidden"
          style={!avatarPreviewUrl ? `background-color: ${data.profile?.avatar_color ?? '#3B82F6'}` : ''}
        >
          {#if avatarPreviewUrl}
            <img src={avatarPreviewUrl} alt="Profile" class="h-full w-full object-cover" />
          {:else}
            {getInitials(data.profile?.display_name ?? null)}
          {/if}
        </div>

        <div class="flex flex-col gap-2">
          <label class="cursor-pointer rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted w-fit">
            Choose photo
            <input
              type="file"
              name="avatar"
              accept="image/jpeg,image/png,image/webp,image/gif"
              class="sr-only"
              onchange={handleFileChange}
            />
          </label>
          <Button type="submit" size="sm" class="w-fit">Upload photo</Button>
          {#if form?.avatarError}
            <p class="text-xs text-destructive">{form.avatarError}</p>
          {/if}
          {#if form?.avatarSuccess}
            <p class="text-xs text-status-done">Photo updated</p>
          {/if}
        </div>
      </form>

      <!-- Display name editing -->
      {#if editingName}
        <form
          method="POST"
          action="?/updateProfile"
          use:enhance={() => {
            const savedName = nameValue;
            return async ({ result, update }) => {
              if (result.type === 'success') {
                editingName = false;
                nameValue = savedName;
              }
              await update({ reset: false });
            };
          }}
          class="flex items-center gap-2"
        >
          <input
            type="text"
            name="display_name"
            bind:value={nameValue}
            class="flex-1 rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            placeholder="Your name"
          />
          <Button type="submit">Save</Button>
          <Button
            variant="outline"
            onclick={() => {
              editingName = false;
              nameValue = data.profile?.display_name ?? '';
            }}
          >
            Cancel
          </Button>
        </form>
        {#if form?.updateError}
          <p class="text-xs text-destructive mt-1">{form.updateError}</p>
        {/if}
      {:else}
        <div class="flex items-center gap-2">
          <span class="text-sm">{nameValue || 'No name set'}</span>
          <button
            type="button"
            onclick={() => { editingName = true; }}
            class="text-xs text-foreground-secondary hover:text-foreground underline"
          >
            Edit
          </button>
        </div>
        {#if form?.updateSuccess}
          <p class="text-xs text-status-done mt-1">Name updated</p>
        {/if}
      {/if}
    </div>

    <!-- Switch Profile -->
    <div class="rounded-lg border p-4">
      <h2 class="text-sm font-medium mb-1">Switch Profile</h2>
      <p class="text-sm text-foreground-secondary mb-3">
        Sign in as a different person in your household.
      </p>
      <form method="POST" action="?/switchProfile">
        <Button type="submit" variant="outline">Switch Profile</Button>
      </form>
    </div>

    <!-- Appearance -->
    <div class="rounded-lg border p-4">
      <h2 class="text-sm font-medium mb-1">Appearance</h2>
      <p class="text-sm text-foreground-secondary mb-3">Choose light or dark theme.</p>
      <div class="segmented-control max-w-[220px]">
        <button
          type="button"
          class="segmented-control__btn {$theme === 'light' ? 'segmented-control__btn--active' : ''}"
          aria-pressed={$theme === 'light'}
          onclick={() => theme.set('light')}
        >
          <Sun class="w-3.5 h-3.5 inline mr-1" />Light
        </button>
        <button
          type="button"
          class="segmented-control__btn {$theme === 'dark' ? 'segmented-control__btn--active' : ''}"
          aria-pressed={$theme === 'dark'}
          onclick={() => theme.set('dark')}
        >
          <Moon class="w-3.5 h-3.5 inline mr-1" />Dark
        </button>
      </div>
    </div>

    <!-- Calendar -->
    <div class="rounded-lg border p-4">
      <h2 class="text-sm font-medium mb-1">Calendar</h2>
      <p class="text-sm text-foreground-secondary mb-3">
        Choose which hours appear by default in the calendar.
      </p>
      <div class="flex items-center gap-3">
        <div class="flex flex-col gap-1">
          <label class="text-xs text-foreground-secondary" for="wh-start">Start</label>
          <select
            id="wh-start"
            class="rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            value={$calendarSettings.workingHoursStart}
            onchange={(e) => calendarSettings.update((s) => ({ ...s, workingHoursStart: Number((e.currentTarget as HTMLSelectElement).value) }))}
          >
            {#each Array.from({ length: 16 }, (_, i) => i + 6) as h}
              <option value={h}>{h === 0 ? '12AM' : h < 12 ? `${h}AM` : h === 12 ? '12PM' : `${h - 12}PM`}</option>
            {/each}
          </select>
        </div>
        <span class="text-sm text-foreground-secondary mt-4">to</span>
        <div class="flex flex-col gap-1">
          <label class="text-xs text-foreground-secondary" for="wh-end">End</label>
          <select
            id="wh-end"
            class="rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            value={$calendarSettings.workingHoursEnd}
            onchange={(e) => calendarSettings.update((s) => ({ ...s, workingHoursEnd: Number((e.currentTarget as HTMLSelectElement).value) }))}
          >
            {#each Array.from({ length: 16 }, (_, i) => i + 8) as h}
              <option value={h}>{h < 12 ? `${h}AM` : h === 12 ? '12PM' : `${h - 12}PM`}</option>
            {/each}
          </select>
        </div>
      </div>
    </div>

    <!-- Calendar Feed -->
    <div class="rounded-lg border p-4">
      <h2 class="text-sm font-medium mb-1">Calendar Feed</h2>
      <p class="text-sm text-foreground-secondary mb-3">
        See your open tasks with a due date in Google Calendar, Apple Calendar, Outlook or any other
        calendar app. Tasks show up as all-day entries on their due date. The feed is read-only:
        complete and edit tasks here.
      </p>

      {#if data.calendarFeed}
        <div class="flex flex-wrap gap-2 mb-3">
          <Button href={data.calendarFeed.googleUrl} target="_blank" rel="noopener noreferrer">
            <CalendarPlus class="w-4 h-4" />Add to Google Calendar
          </Button>
          <Button href={data.calendarFeed.webcalUrl} variant="outline">
            <CalendarPlus class="w-4 h-4" />Apple Calendar / Outlook
          </Button>
        </div>

        <label class="text-xs text-foreground-secondary" for="calendar-feed-url">
          Or paste this link into your calendar app's "subscribe" / "from URL" option:
        </label>
        <div class="flex items-center gap-2 mt-1 mb-3">
          <input
            id="calendar-feed-url"
            type="text"
            readonly
            value={data.calendarFeed.httpsUrl}
            onfocus={(e) => (e.currentTarget as HTMLInputElement).select()}
            class="flex-1 min-w-0 rounded-md border bg-background px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <Button variant="outline" size="sm" onclick={copyFeedUrl} aria-label="Copy calendar link">
            {#if feedCopied}<Check class="w-4 h-4" />{:else}<Copy class="w-4 h-4" />{/if}
          </Button>
        </div>

        <p class="text-xs text-foreground-secondary mb-3">
          Google Calendar refreshes subscribed calendars on its own schedule, roughly once or twice a
          day, so changes can take up to a day to appear there. Apple Calendar and Outlook check more
          often. Anyone with this link can see your tasks, so reset it if it gets shared by mistake.
        </p>

        <div class="flex flex-wrap gap-2">
          <form
            method="POST"
            action="?/resetCalendarFeed"
            use:enhance={feedAction('Create a new link? Calendars subscribed to the current link will stop updating until you subscribe again with the new one.')}
          >
            <Button type="submit" variant="outline" size="sm">Reset link</Button>
          </form>
          <form
            method="POST"
            action="?/disableCalendarFeed"
            use:enhance={feedAction('Turn off the calendar feed? Calendars subscribed to it will stop updating.')}
          >
            <Button
              type="submit"
              variant="outline"
              size="sm"
              class="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              Turn off
            </Button>
          </form>
        </div>
      {:else}
        <form method="POST" action="?/enableCalendarFeed" use:enhance={feedAction()}>
          <Button type="submit"><CalendarPlus class="w-4 h-4" />Create calendar link</Button>
        </form>
      {/if}
    </div>

    <!-- Push Notifications -->
    <div class="rounded-lg border p-4">
      <h2 class="text-sm font-medium mb-1">Push Notifications</h2>
      {#if !supported}
        <p class="text-sm text-foreground-secondary">
          Your browser doesn't support push notifications. Try Chrome, Edge, or Safari on desktop.
        </p>
      {:else if permissionState === 'denied'}
        <p class="text-sm text-foreground-secondary">
          Notifications are blocked for this site. To turn them on, open your browser's site settings and allow notifications.
        </p>
      {:else}
        <p class="text-sm text-foreground-secondary mb-3">
          {isSubscribed
            ? 'You will receive push notifications for task reminders.'
            : 'Enable to receive push notifications for task reminders.'}
        </p>
        <Button
          variant={isSubscribed ? 'outline' : 'default'}
          class={isSubscribed ? 'border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive' : ''}
          disabled={loading}
          onclick={toggleNotifications}
        >
          {#if loading}
            {isSubscribed ? 'Disabling...' : 'Enabling...'}
          {:else}
            {isSubscribed ? 'Disable Notifications' : 'Enable Notifications'}
          {/if}
        </Button>
      {/if}
    </div>
  </div>
</div>
