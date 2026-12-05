<script lang="ts">
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import type { Snippet } from 'svelte';

	/** Ícone "?" que abre a explicação — no lugar de parágrafos fixos na tela. */
	let { texto = '', children }: { texto?: string; children?: Snippet } = $props();
	let aberto = $state(false);
	let el: HTMLSpanElement;
</script>

<svelte:window
	onclick={(e) => aberto && !el?.contains(e.target as Node) && (aberto = false)}
	onkeydown={(e) => e.key === 'Escape' && (aberto = false)}
/>

<span class="relative inline-flex align-middle" bind:this={el}>
	<button
		type="button"
		class="inline-flex h-5 w-5 items-center justify-center rounded-full text-fg-dim hover:text-fg"
		aria-label="Ajuda"
		aria-expanded={aberto}
		onclick={(e) => {
			e.preventDefault();
			aberto = !aberto;
		}}
	>
		<Icon nome="ajuda" size={15} />
	</button>
	{#if aberto}
		<span
			role="tooltip"
			class="card absolute top-6 left-1/2 z-50 block w-72 max-w-[80vw] -translate-x-1/2 p-3 text-left text-[12.5px] leading-relaxed font-normal text-fg-muted shadow-xl"
			style="background: var(--surface)"
		>
			{#if children}{@render children()}{:else}{texto}{/if}
		</span>
	{/if}
</span>
