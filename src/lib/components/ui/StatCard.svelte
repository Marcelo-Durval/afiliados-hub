<script lang="ts">
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	let {
		label,
		value,
		hint = '',
		icon = 'activity',
		tone = 'accent',
		href
	}: {
		label: string;
		value: string | number;
		hint?: string;
		icon?: string;
		tone?: 'accent' | 'teal' | 'blue' | 'yellow' | 'red';
		href?: string;
	} = $props();
</script>

<svelte:element
	this={href ? 'a' : 'div'}
	{href}
	class="card flex min-w-0 items-center gap-3.5 px-[18px] py-4 {href
		? 'transition hover:border-[rgba(var(--accent-rgb),.4)]'
		: ''}"
	style="color: var(--text)"
>
	<div
		class="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]"
		style="background: var(--{tone}-soft); color: var(--{tone})"
	>
		<Icon nome={icon} size={19} />
	</div>
	<div class="min-w-0 flex-1">
		<div class="label-caps truncate">{label}</div>
		<div class="mono mt-1.5 truncate text-[22px] leading-none font-bold">{value}</div>
		{#if hint}<div class="mt-1.5 truncate text-[11.5px] text-fg-dim">{hint}</div>{/if}
	</div>
</svelte:element>
