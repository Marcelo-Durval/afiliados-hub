<script lang="ts">
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, ehDono } from '$lib/state.svelte';
	import { dataHoraBR, quando, erroMsg, brl } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Thumb from '$lib/components/Thumb.svelte';

	let resumo = $state<any>(null);
	let wa = $state<any>(null);
	let proximos = $state<any[]>([]);
	let plataformas = $state<any[]>([]);
	let erro = $state('');

	onMount(async () => {
		try {
			[resumo, wa, plataformas] = await Promise.all([
				api('resumo?dias=7'),
				api('whatsapp/status'),
				api('plataformas')
			]);
			const r = await pb.collection('posts').getList(1, 6, {
				filter: "status = 'agendado'",
				sort: 'agendado_para',
				expand: 'oferta,grupo'
			});
			proximos = r.items;
		} catch (e) {
			erro = erroMsg(e);
		}
	});

	const shopee = $derived(plataformas.find((p) => p.id === 'shopee'));
</script>

<PageHeader title="Painel" subtitle="Resumo dos últimos 7 dias" />

{#if erro}<p class="mb-4 text-red">{erro}</p>{/if}

{#if shopee && !shopee.configurada}
	<a
		href={ehDono() ? '/configuracoes' : undefined}
		class="card mb-4 flex items-center gap-3 px-4 py-3"
		style="border-color: rgba(var(--yellow-rgb), .4)"
	>
		<span class="text-yellow"><Icon nome="alert" /></span>
		<span class="text-[13.5px] text-fg-muted">
			<b class="text-fg">Shopee ainda não configurada.</b>
			{ehDono()
				? 'Informe o App ID e o Secret da Open API em Configurações.'
				: 'Peça ao dono para informar as credenciais da Shopee.'}
		</span>
	</a>
{/if}
{#if wa && wa.status !== 'WORKING'}
	<a
		href="/whatsapp"
		class="card mb-4 flex items-center gap-3 px-4 py-3"
		style="border-color: rgba(var(--red-rgb), .35)"
	>
		<span class="text-red"><Icon nome="whatsapp" /></span>
		<span class="text-[13.5px] text-fg-muted">
			<b class="text-fg">WhatsApp desconectado.</b> Os posts agendados não saem até conectar.
		</span>
		<span class="ml-auto"><StatusBadge status={wa.status} /></span>
	</a>
{/if}

<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
	<StatCard
		label="Ofertas novas"
		value={resumo?.ofertas_novas ?? '—'}
		icon="ofertas"
		href="/ofertas"
		hint="aguardando curadoria"
	/>
	<StatCard
		label="Na fila"
		value={resumo?.agendados ?? '—'}
		icon="fila"
		tone="yellow"
		href="/fila"
		hint={resumo?.erros ? `${resumo.erros} com erro` : 'agendados'}
	/>
	<StatCard
		label="Enviados hoje"
		value={resumo?.enviados_hoje ?? '—'}
		icon="send"
		tone="teal"
		hint={`${resumo?.enviados_periodo ?? 0} em 7 dias`}
	/>
	<StatCard
		label="Cliques (7 dias)"
		value={resumo?.cliques_periodo ?? '—'}
		hint={resumo
			? `${resumo.vendas.qtd} venda(s) · ${brl(resumo.vendas.comissao)} de comissão`
			: ''}
		icon="clique"
		tone="blue"
		href="/relatorios"
	/>
</div>

<div class="mt-5 grid gap-4 lg:grid-cols-5">
	<section class="card lg:col-span-3">
		<div class="flex items-center justify-between border-b border-line-soft px-5 py-3.5">
			<h2 class="section-title">Próximos envios</h2>
			<a href="/fila" class="text-[12.5px] font-semibold">Ver programação →</a>
		</div>
		{#if !proximos.length}
			<EmptyState
				icon="fila"
				title="Nada agendado"
				text="Aprove ofertas e escolha os grupos para montar a programação."
			/>
		{:else}
			<ul class="divide-y divide-[var(--border-soft)]">
				{#each proximos as p (p.id)}
					<li class="flex items-center gap-3 px-5 py-3">
						{#if p.expand?.oferta?.imagem_url}
							<Thumb
								src={p.expand.oferta.imagem_url}
								class="h-10 w-10 shrink-0 rounded-lg object-cover"
							/>
						{/if}
						<div class="min-w-0 flex-1">
							<div class="truncate text-[13.5px] font-semibold">{p.expand?.oferta?.titulo}</div>
							<div class="truncate text-[12px] text-fg-dim">{p.expand?.grupo?.nome}</div>
						</div>
						<div class="text-right">
							<div class="mono text-[12.5px] font-semibold">{dataHoraBR(p.agendado_para)}</div>
							<div class="text-[11.5px] text-fg-dim">{quando(p.agendado_para)}</div>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="card lg:col-span-2">
		<div class="border-b border-line-soft px-5 py-3.5">
			<h2 class="section-title">Mais clicadas (7 dias)</h2>
		</div>
		{#if !resumo?.top_ofertas?.length}
			<EmptyState
				icon="clique"
				title="Sem cliques ainda"
				text="Os cliques nos links enviados aparecem aqui."
			/>
		{:else}
			<ul class="divide-y divide-[var(--border-soft)]">
				{#each resumo.top_ofertas.slice(0, 6) as o (o.id)}
					<li class="flex items-center gap-3 px-5 py-2.5">
						{#if o.imagem_url}<Thumb
								src={o.imagem_url}
								class="h-9 w-9 shrink-0 rounded-lg object-cover"
							/>{/if}
						<span class="min-w-0 flex-1 truncate text-[13px]">{o.titulo}</span>
						<span class="mono text-[13px] font-bold">{o.total}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<section class="card mt-4 px-5 py-4">
	<h2 class="section-title mb-3">Plataformas</h2>
	<div class="flex flex-wrap gap-2">
		{#each plataformas as p (p.id)}
			<span class="chip" style="cursor: default; {p.disponivel ? '' : 'opacity:.6'}">
				{p.nome}
				{#if !p.disponivel}<span class="text-[11px] text-fg-dim">· em breve</span>
				{:else if p.configurada}<span class="text-teal"><Icon nome="check" size={13} /></span>
				{:else}<span class="text-[11px] text-yellow">· configurar</span>{/if}
			</span>
		{/each}
	</div>
	{#if appState.config?.busca_ultima_msg}
		<p class="mt-3 text-[12.5px] text-fg-dim">
			Última busca automática: {dataHoraBR(appState.config.busca_ultima)} — {appState.config
				.busca_ultima_msg}
		</p>
	{/if}
</section>
