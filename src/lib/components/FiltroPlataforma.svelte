<script lang="ts">
	import { appState } from '$lib/state.svelte';
	import { PLATAFORMAS } from '$lib/plataformas';

	/** Chips "Todas · Shopee · Mercado Livre" — só aparecem com 2+ lojas ligadas. */
	let { valor = $bindable('') }: { valor?: string } = $props();
	const lojas = $derived(appState.plataformas.filter((p) => p.configurada));
</script>

{#if lojas.length > 1}
	<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Loja">
		<button class="chip {valor === '' ? 'on' : ''}" onclick={() => (valor = '')}>
			Todas as lojas
		</button>
		{#each lojas as l (l.id)}
			<button class="chip {valor === l.id ? 'on' : ''}" onclick={() => (valor = l.id)}>
				<span
					class="inline-block h-2 w-2 rounded-full"
					style="background: {PLATAFORMAS[l.id]?.cor || 'currentColor'}"
				></span>
				{l.nome}
			</button>
		{/each}
	</div>
{/if}
