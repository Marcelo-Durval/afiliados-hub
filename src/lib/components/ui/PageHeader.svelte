<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		subtitle = '',
		voltar,
		actions
	}: { title: string; subtitle?: string; voltar?: string; actions?: Snippet } = $props();
</script>

<div class="mb-5 flex flex-wrap items-end justify-between gap-3">
	<div class="min-w-0">
		{#if voltar}
			<a
				href={voltar}
				class="mb-1 inline-block text-[12px] font-semibold text-fg-dim hover:text-fg"
			>
				← Voltar
			</a>
		{/if}
		<h1 class="heading truncate text-[24px] leading-tight font-bold sm:text-[26px]">{title}</h1>
		{#if subtitle}<p class="mt-1 text-[13.5px] text-fg-muted">{subtitle}</p>{/if}
	</div>
	{#if actions}<div class="flex flex-wrap items-center gap-2">{@render actions()}</div>{/if}
</div>
