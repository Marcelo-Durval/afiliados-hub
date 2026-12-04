<script lang="ts">
	import { brl } from '$lib/format';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import SeloLoja from './SeloLoja.svelte';
	import { urlDaLoja } from '$lib/vitrineAlerta.svelte';

	let {
		o,
		melhor = false,
		onabrir
	}: { o: any; melhor?: boolean; onabrir: (o: any) => void } = $props();

	const temDe = $derived(o.preco_de > o.preco);
	const pct = $derived(temDe ? Math.round(o.desconto || (1 - o.preco / o.preco_de) * 100) : 0);
	const vendasTxt = $derived(
		o.vendas >= 1000 ? `${(o.vendas / 1000).toFixed(o.vendas >= 10000 ? 0 : 1)} mil` : o.vendas
	);
</script>

<article
	class="produto group card flex flex-col overflow-hidden text-fg transition {melhor
		? 'melhor'
		: ''}"
>
	<button
		class="relative block w-full text-left"
		onclick={() => onabrir(o)}
		aria-label="Ver detalhes de {o.titulo}"
	>
		<Thumb src={o.imagem} class="aspect-square w-full bg-white object-contain" />
		<div class="absolute top-2 left-2 flex flex-col items-start gap-1">
			{#if pct > 0}<span class="badge-desc">-{pct}%</span>{/if}
			{#if melhor}<span class="badge-melhor">Melhor preço</span>{/if}
		</div>
		<SeloLoja loja={o.plataforma} class="absolute top-2 right-2 shadow-sm" />
	</button>
	<div class="flex flex-1 flex-col p-3">
		<button class="text-left" onclick={() => onabrir(o)}>
			<h3 class="line-clamp-2 min-h-[2.6em] text-[13px] leading-[1.3] font-medium">{o.titulo}</h3>
		</button>
		<div class="mt-2">
			{#if temDe}<div class="text-[11.5px] text-fg-dim line-through">{brl(o.preco_de)}</div>{/if}
			<div class="num text-[19px] leading-tight font-extrabold tracking-tight">{brl(o.preco)}</div>
		</div>
		<div class="mt-1 flex min-h-[18px] flex-wrap items-center gap-x-2 text-[11.5px] text-fg-dim">
			{#if o.avaliacao}<span class="inline-flex items-center gap-0.5">
					<Icon nome="star" size={11} />
					{Number(o.avaliacao).toFixed(1)}
				</span>{/if}
			{#if o.vendas}<span>{vendasTxt} vendidos</span>{/if}
			{#if o.frete_gratis}<span class="font-semibold text-teal-text">Frete grátis</span>{/if}
			{#if o.loja_oficial}<span class="font-semibold">Loja oficial</span>{/if}
		</div>
		<div class="mt-auto flex gap-1.5 pt-3">
			<button class="btn btn-ghost btn-sm flex-1" onclick={() => onabrir(o)}>Detalhes</button>
			<a href={urlDaLoja(o)} target="_blank" rel="noopener sponsored" class="btn btn-sm flex-1">
				Ver na loja
			</a>
		</div>
	</div>
</article>

<style>
	.produto:hover {
		border-color: rgba(var(--accent-rgb), 0.45);
		box-shadow: 0 10px 30px -18px rgba(var(--text-rgb), 0.45);
		transform: translateY(-1px);
	}
	.produto.melhor {
		border-color: rgba(var(--teal-rgb), 0.55);
	}
	.badge-desc {
		border-radius: 6px;
		background: var(--red);
		color: #fff;
		font-size: 11.5px;
		font-weight: 800;
		padding: 2px 7px;
	}
	.badge-melhor {
		border-radius: 6px;
		background: var(--teal);
		color: #fff;
		font-size: 10.5px;
		font-weight: 700;
		padding: 2px 7px;
	}
	@media (prefers-reduced-motion: reduce) {
		.produto:hover {
			transform: none;
		}
	}
</style>
