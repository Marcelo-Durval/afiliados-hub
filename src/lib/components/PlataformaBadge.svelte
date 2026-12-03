<script lang="ts">
	import { PLATAFORMAS } from '$lib/plataformas';

	/** Selo da loja (Shopee, Mercado Livre…). `curto` usa a sigla. */
	let { id = 'shopee', curto = false }: { id?: string; curto?: boolean } = $props();
	const p = $derived(PLATAFORMAS[id || 'shopee'] || PLATAFORMAS.shopee);
</script>

<span
	class="inline-flex shrink-0 items-center rounded px-1.5 py-px text-[10.5px] leading-4 font-bold whitespace-nowrap"
	style="background: {p.cor}; color: {p.tinta}"
	title={p.nome}
>
	{curto ? p.curto : p.nome}
</span>
