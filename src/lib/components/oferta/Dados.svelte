<script lang="ts">
	import { brl } from '$lib/format';
	import { nomePlataforma } from '$lib/plataformas';
	import { tem, variasLojas } from '$lib/state.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/**
	 * Dados de uma oferta (loja, vendas, nota, frete, comissão, loja oficial, queda de preço).
	 * Mostra só o que a loja informa — pergunta pelo recurso, não pelo nome da loja.
	 * `extras`: segunda linha (comissão, oficial, queda). `fonte`: nome da fonte de onde veio.
	 */
	let { o, extras = true, fonte = '' }: { o: any; extras?: boolean; fonte?: string } = $props();

	const num = (v: any) => v !== null && v !== undefined && v !== '';
	const partes = $derived(
		[
			o.loja || nomePlataforma(o.plataforma),
			tem(o.plataforma, 'vendas') && num(o.vendas)
				? `${Number(o.vendas).toLocaleString('pt-BR')} vendidos`
				: '',
			tem(o.plataforma, 'avaliacao') && Number(o.avaliacao) > 0
				? `★ ${Number(o.avaliacao).toFixed(1)}`
				: '',
			tem(o.plataforma, 'frete') && o.frete_gratis ? 'frete grátis' : ''
		].filter(Boolean)
	);
	const comissao = $derived(tem(o.plataforma, 'comissao') && num(o.comissao_taxa));
</script>

<div class="flex min-w-0 items-center gap-1.5 text-[11.5px] text-fg-dim">
	{#if variasLojas()}<PlataformaBadge id={o.plataforma} curto />{/if}
	{#if fonte}<span
			class="inline-flex max-w-[50%] min-w-0 shrink-0 items-center gap-1 text-blue"
			title="Veio da fonte {fonte}"
		>
			<Icon nome="fonte" size={12} /><span class="truncate">{fonte}</span>
		</span>{/if}
	<span class="truncate">{partes.join(' · ')}</span>
</div>
{#if extras && (comissao || o.loja_oficial || o.queda_pct > 0)}
	<div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
		{#if comissao}<span class="text-accent">
				comissão {o.comissao_taxa}%{#if o.comissao_valor}{` · ${brl(o.comissao_valor)}`}{/if}
			</span>{/if}
		{#if o.loja_oficial}<span class="inline-flex items-center gap-1 font-semibold text-blue">
				<Icon nome="oficial" size={12} /> Loja oficial
			</span>{/if}
		{#if o.queda_pct > 0}<span
				class="inline-flex items-center gap-1 font-semibold text-teal-text"
				title={o.preco_anterior ? `Antes ${brl(o.preco_anterior)}` : ''}
			>
				<Icon nome="queda" size={12} /> caiu {String(o.queda_pct).replace('.', ',')}%
			</span>{/if}
	</div>
{/if}
