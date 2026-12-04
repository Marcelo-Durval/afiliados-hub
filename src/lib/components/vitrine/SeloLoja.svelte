<script lang="ts">
	import { NOME_LOJA } from '$lib/vitrineAlerta.svelte';

	let { loja, class: cls = '' }: { loja: string; class?: string } = $props();
</script>

<span class="selo-loja {loja} {cls}">{NOME_LOJA[loja] || loja}</span>

<style>
	.selo-loja {
		display: inline-flex;
		align-items: center;
		border-radius: 999px;
		padding: 2px 8px;
		font-size: 10.5px;
		font-weight: 700;
		letter-spacing: 0.01em;
		line-height: 1.5;
		white-space: nowrap;
		background: var(--surface-4);
		color: var(--text-muted);
	}
	.selo-loja.shopee {
		background: #ee4d2d;
		color: #fff;
	}
	.selo-loja.mercadolivre {
		background: #ffe600;
		color: #2d3277;
	}
</style>
