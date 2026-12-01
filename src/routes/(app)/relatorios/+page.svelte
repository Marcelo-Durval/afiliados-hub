<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '$lib/pocketbase';
	import { toast } from '$lib/services/toast';
	import { erroMsg, baixarCsv } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import BarChart from '$lib/components/ui/BarChart.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Thumb from '$lib/components/Thumb.svelte';

	let dias = $state(30);
	let r = $state<any>(null);

	async function carregar() {
		try {
			r = await api(`resumo?dias=${dias}`);
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	onMount(carregar);

	// série diária completa (dias sem clique = 0)
	const serie = $derived.by(() => {
		if (!r) return { cats: [] as string[], eixo: [] as string[], vals: [] as number[] };
		const mapa = new Map<string, number>(r.cliques_por_dia.map((d: any) => [d.dia, d.total]));
		const cats: string[] = [];
		const eixo: string[] = [];
		const vals: number[] = [];
		for (let i = dias - 1; i >= 0; i--) {
			const d = new Date(Date.now() - i * 86400000);
			const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
			cats.push(
				d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })
			);
			eixo.push(
				`${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
			);
			vals.push(mapa.get(chave) ?? 0);
		}
		return { cats, eixo, vals };
	});

	function exportar() {
		baixarCsv(`grupos-${dias}d.csv`, [
			['Grupo', 'Posts enviados', 'Cliques', 'Cliques por post'],
			...r.por_grupo.map((g: any) => [
				g.nome,
				g.posts,
				g.cliques,
				g.posts ? (g.cliques / g.posts).toFixed(1).replace('.', ',') : '0'
			])
		]);
	}
</script>

<PageHeader title="Relatórios" subtitle="Cliques nos links enviados (robôs de prévia não contam)">
	{#snippet actions()}
		<div class="flex gap-1.5">
			{#each [7, 30, 90] as d (d)}
				<button
					class="chip {dias === d ? 'on' : ''}"
					onclick={() => {
						dias = d;
						carregar();
					}}
				>
					{d} dias
				</button>
			{/each}
		</div>
	{/snippet}
</PageHeader>

{#if r}
	<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<StatCard label="Cliques" value={r.cliques_periodo} icon="clique" tone="blue" />
		<StatCard label="Posts enviados" value={r.enviados_periodo} icon="send" tone="teal" />
		<StatCard
			label="Cliques por post"
			value={r.enviados_periodo
				? (r.cliques_periodo / r.enviados_periodo).toFixed(1).replace('.', ',')
				: '—'}
			icon="chevron"
		/>
		<StatCard
			label="Compras fechadas"
			value="em breve"
			icon="sacola"
			tone="yellow"
			hint="relatório de conversões da Shopee"
		/>
	</div>

	<section class="card card-pad mt-4">
		<h2 class="section-title mb-3">Cliques por dia</h2>
		{#if r.cliques_periodo}
			<BarChart
				categorias={serie.cats}
				rotulosEixo={serie.eixo}
				series={[{ nome: 'Cliques', cor: 'var(--viz-1)', valores: serie.vals }]}
				titulo="Cliques por dia"
			/>
			<details class="mt-2">
				<summary class="cursor-pointer text-[12px] text-fg-dim">Ver como tabela</summary>
				<table class="mt-2 table text-[12.5px]">
					<thead><tr><th>Dia</th><th class="text-right">Cliques</th></tr></thead>
					<tbody>
						{#each serie.cats as c, i (c)}<tr>
								<td>{c}</td><td class="mono text-right">{serie.vals[i]}</td>
							</tr>{/each}
					</tbody>
				</table>
			</details>
		{:else}
			<EmptyState icon="clique" title="Sem cliques no período" />
		{/if}
	</section>

	<div class="mt-4 grid gap-4 lg:grid-cols-2">
		<section class="card">
			<div class="flex items-center border-b border-line-soft px-5 py-3.5">
				<h2 class="section-title">Por grupo</h2>
				{#if r.por_grupo.length}<button class="btn btn-ghost btn-sm ml-auto" onclick={exportar}>
						CSV
					</button>{/if}
			</div>
			{#if !r.por_grupo.length}
				<EmptyState icon="whatsapp" title="Nenhum grupo ativo" />
			{:else}
				<div class="overflow-x-auto">
					<table class="table text-[13px]">
						<thead>
							<tr>
								<th>Grupo</th><th class="text-right">Posts</th><th class="text-right">
									Cliques
								</th><th class="text-right">Por post</th>
							</tr>
						</thead>
						<tbody>
							{#each r.por_grupo as g (g.id)}
								<tr>
									<td class="max-w-[200px] truncate">{g.nome}</td>
									<td class="mono text-right">{g.posts}</td>
									<td class="mono text-right">{g.cliques}</td>
									<td class="mono text-right">
										{g.posts ? (g.cliques / g.posts).toFixed(1).replace('.', ',') : '—'}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>
		<section class="card">
			<div class="border-b border-line-soft px-5 py-3.5">
				<h2 class="section-title">Ofertas mais clicadas</h2>
			</div>
			{#if !r.top_ofertas.length}
				<EmptyState icon="ofertas" title="Sem cliques ainda" />
			{:else}
				<ul class="divide-y divide-[var(--border-soft)]">
					{#each r.top_ofertas as o, i (o.id)}
						<li class="flex items-center gap-3 px-5 py-2.5">
							<span class="mono w-5 text-[12px] text-fg-dim">{i + 1}</span>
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

	<p class="mt-4 flex items-start gap-2 text-[12.5px] text-fg-dim">
		<Icon nome="info" size={14} class="mt-0.5 shrink-0" />
		Cada grupo recebe um link de afiliado com identificação própria (subId), então as vendas da Shopee
		já ficam separadas por grupo no painel de afiliados — e vão aparecer aqui quando o relatório de conversões
		for ligado.
	</p>
{/if}
