<script lang="ts">
	import { brl } from '$lib/format';

	/** Preço "de/por" com o selo de desconto — igual em todas as telas. */
	let {
		preco,
		precoDe = 0,
		desconto = 0,
		grande = false
	}: { preco: number; precoDe?: number; desconto?: number; grande?: boolean } = $props();
</script>

<div class="flex flex-wrap items-baseline gap-x-1.5">
	{#if precoDe > preco}<span class="text-[12px] text-fg-dim line-through">{brl(precoDe)}</span>{/if}
	<span class="num font-bold {grande ? 'text-[16px]' : 'text-[15px]'}">{brl(preco)}</span>
	{#if desconto}<span class="selo selo-desconto">-{Math.round(desconto)}%</span>{/if}
</div>
