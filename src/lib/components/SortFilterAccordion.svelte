<script lang="ts">
	import type { SortFilterState } from '$lib/stores/sort-filter.svelte.js';
	import type { Snippet } from 'svelte';
	import {
		SORT_LABELS,
		PRIORITY_LABELS,
		DUE_FILTERS,
		PRIORITY_ACTIVE_CLASSES,
		DUE_ACTIVE_CLASSES
	} from '$lib/utils/sort-filter.js';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { ChevronDown, SlidersHorizontal, X } from '@lucide/svelte';
	import { slide } from 'svelte/transition';

	let { filters, extraControls }: { filters: SortFilterState; extraControls?: Snippet } = $props();

	let manualOpen = $state(false);
	let isOpen = $derived(filters.hasActiveFilters || manualOpen);

	let sortOpen = $state(false);

	function handleToggle() {
		if (filters.hasActiveFilters) {
			// When filters active, toggling clears them and collapses
			if (isOpen && manualOpen) {
				manualOpen = false;
			} else {
				manualOpen = !manualOpen;
			}
		} else {
			manualOpen = !manualOpen;
		}
	}
</script>

<div class="mb-4">
	<!-- Trigger bar. The extra controls are buttons themselves, so they sit beside
	     the toggle rather than inside it — a <button> nested in a <button> is
	     invalid HTML, which the browser repairs and breaks hydration. -->
	<div
		class="flex w-full items-center gap-2 rounded-md border border-border text-sm text-foreground-secondary hover:border-foreground hover:text-foreground transition-colors"
	>
		<button
			type="button"
			class="flex flex-1 min-w-0 items-center gap-2 self-stretch px-3 py-2 cursor-pointer"
			onclick={handleToggle}
			aria-expanded={isOpen}
		>
			<SlidersHorizontal class="w-3.5 h-3.5" />
			<span class="font-medium">Sort & Filter</span>
			{#if filters.activeFilterCount > 0}
				<span class="inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-semibold w-4.5 h-4.5 leading-none">
					{filters.activeFilterCount}
				</span>
			{/if}
		</button>
		{#if extraControls}
			<div class="flex items-center gap-2 py-1">
				{@render extraControls()}
			</div>
		{/if}
		<button
			type="button"
			class="flex items-center self-stretch pl-2 pr-3 cursor-pointer"
			onclick={handleToggle}
			tabindex="-1"
			aria-hidden="true"
		>
			<ChevronDown class="w-3.5 h-3.5 transition-transform duration-200 {isOpen ? 'rotate-180' : ''}" />
		</button>
	</div>

	<!-- Expandable content -->
	{#if isOpen}
		<div transition:slide={{ duration: 200 }} class="mt-2">
			<div class="flex flex-wrap items-center gap-3">
				<!-- Sort -->
				<Popover.Root bind:open={sortOpen}>
					<Popover.Trigger>
						{#snippet child({ props })}
							<button {...props}
								class="text-xs px-2 py-2 min-h-11 rounded-md border border-border text-foreground-secondary hover:border-foreground hover:text-foreground transition-colors cursor-pointer flex items-center gap-1"
								aria-label="Sort tasks"
							>
								Sort: {SORT_LABELS[filters.sortKey]}
								<ChevronDown class="w-3 h-3" />
							</button>
						{/snippet}
					</Popover.Trigger>
					<Popover.Content class="w-52 p-1" align="start">
						{#each filters.sortKeys as key}
							{@const label = SORT_LABELS[key]}
							<button
								type="button"
								class="flex items-center gap-2 w-full px-2 py-1.5 text-sm rounded hover:bg-surface-subtle transition-colors
									{filters.sortKey === key ? 'bg-surface-subtle font-medium' : ''}"
								onclick={() => { filters.sortKey = key; sortOpen = false; }}
							>
								<span class="w-3.5 h-3.5 flex items-center justify-center text-primary text-xs">
									{#if filters.sortKey === key}✓{/if}
								</span>
								{label}
							</button>
						{/each}
					</Popover.Content>
				</Popover.Root>

				<!-- Priority filter pills -->
				<div class="flex items-center gap-1">
					{#each PRIORITY_LABELS as label, i}
						{@const val = i + 1}
						<button
							onclick={() => filters.filterPriority = filters.filterPriority === val ? null : val}
							class="text-xs px-2 py-2 min-h-11 rounded-md border transition-colors {filters.filterPriority === val
								? PRIORITY_ACTIVE_CLASSES[i]
								: 'border-border text-foreground-secondary hover:border-foreground hover:text-foreground'}"
						>
							{label}
						</button>
					{/each}
				</div>

				<!-- Due date filter pills -->
				<div class="flex items-center gap-1">
					{#each DUE_FILTERS as f}
						<button
							onclick={() => filters.filterDue = filters.filterDue === f.value ? null : f.value}
							class="text-xs px-2 py-2 min-h-11 rounded-md border transition-colors {filters.filterDue === f.value
								? DUE_ACTIVE_CLASSES[f.value ?? '']
								: 'border-border text-foreground-secondary hover:border-foreground hover:text-foreground'}"
						>
							{f.label}
						</button>
					{/each}
				</div>

				{#if filters.hasActiveFilters}
					<button
						onclick={() => filters.clearFilters()}
						class="p-1 rounded text-foreground-muted hover:text-foreground transition-colors cursor-pointer"
						aria-label="Clear filters"
					>
						<X class="w-3.5 h-3.5" />
					</button>
				{/if}
			</div>
		</div>
	{/if}
</div>
