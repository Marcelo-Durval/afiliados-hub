<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '$lib/pocketbase';
	import { podeEditar, noPlano, ehDono, appState, variasLojas, tem } from '$lib/state.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';
	import { nomePlataforma } from '$lib/plataformas';
	import { pb } from '$lib/pocketbase';
	import { toast } from '$lib/services/toast';
	import { erroMsg, baixarCsv, brl, dataHoraBR } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import BarChart from '$lib/components/ui/BarChart.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import Carregando from '$lib/components/ui/Carregando.svelte';
	import Paginacao from '$lib/components/ui/Paginacao.svelte';

	let dias = $state(30);
	// 'hoje' | 'ontem' = dia do calendário; '' = últimos `dias` dias
	let periodo = $state<'' | 'hoje' | 'ontem'>('');
	const consulta = $derived(periodo ? `periodo=${periodo}` : `dias=${dias}`);
	const PERIODOS: [string, number, string][] = [
		['hoje', 1, 'Hoje'],
		['ontem', 1, 'Ontem'],
		['', 7, '7 dias'],
		['', 30, '30 dias'],
		['', 90, '90 dias']
	];

	// status de cada venda, como a Shopee informa
	function situacao(v: any): { rotulo: string; classe: string; titulo: string } {
		const st = String(v.status || '').toUpperCase();
		if (v.cancelada)
			return {
				rotulo: 'Cancelada',
				classe: 'bg-red-soft text-red',
				titulo: 'Cancelada ou devolvida — não conta na comissão'
			};
		if (st === 'COMPLETED')
			return {
				rotulo: 'Confirmada',
				classe: 'bg-teal-soft text-teal-text',
				titulo: 'Pedido concluído na Shopee'
			};
		if (st === 'UNPAID')
			return {
				rotulo: 'Aguardando pagamento',
				classe: 'bg-yellow-soft text-yellow',
				titulo: 'O comprador ainda não pagou (ex.: Pix ou boleto)'
			};
		return {
			rotulo: 'Pendente',
			classe: 'bg-yellow-soft text-yellow',
			titulo: 'Compra feita, ainda não concluída — pode ser cancelada ou devolvida'
		};
	}
	let filtroVendas = $state<'' | 'pendente' | 'confirmada' | 'cancelada'>('');
	let paginaVendas = $state(1);
	const POR_PAGINA_VENDAS = 20;
	let r = $state<any>(null);
	let sincronizando = $state(false);
	let desemp = $state<any>(null);
	const vendasFiltradas = $derived(
		(r?.lista_vendas || []).filter((v: any) => {
			if (!filtroVendas) return true;
			const rot = situacao(v).rotulo;
			if (filtroVendas === 'cancelada') return rot === 'Cancelada';
			if (filtroVendas === 'confirmada') return rot === 'Confirmada';
			return rot === 'Pendente' || rot === 'Aguardando pagamento';
		})
	);

	let carregando = $state(true);
	let seq = 0;
	async function carregar() {
		const meu = ++seq;
		carregando = true;
		try {
			const res = await Promise.all([api(`resumo?${consulta}`), api(`desempenho?${consulta}`)]);
			if (meu !== seq) return; // trocou o período no meio
			[r, desemp] = res;
		} catch (e) {
			if (meu === seq) toast(erroMsg(e), 'error');
		} finally {
			if (meu === seq) carregando = false;
		}
	}
	onMount(carregar);

	async function aplicarHorarios() {
		const hs = desemp.horarios_sugeridos;
		if (
			!confirm(
				`Usar ${hs.join(', ')} como horários de pico?\n\n` +
					`Atenção: com horários de pico cada canal recebe só ${hs.length} post(s) por dia, ` +
					`um em cada horário. O que passar disso vai para os dias seguintes.\n` +
					`Para voltar ao normal (janela + intervalo), apague os horários em Configurações → Envio.`
			)
		)
			return;
		try {
			const cfg = await pb.collection('configuracoes').getFirstListItem('');
			appState.config = await pb
				.collection('configuracoes')
				.update(cfg.id, { envio_horarios: desemp.horarios_sugeridos.join(', ') });
			toast('Horários de pico aplicados a todos os canais (sem horário próprio).', 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function atualizarVendas() {
		sincronizando = true;
		try {
			const s = await api('vendas/sincronizar', { dias: Math.max(dias, 30) });
			toast(`Vendas: ${s.mensagem}.`, 'success');
			await carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			sincronizando = false;
		}
	}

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

	const pct = (a: number, b: number) =>
		b ? ((a / b) * 100).toFixed(1).replace('.', ',') + '%' : '—';

	function exportar() {
		baixarCsv(`canais-${periodo || dias + 'd'}.csv`, [
			[
				'Canal/grupo',
				'Posts enviados',
				'Cliques',
				'Vendas',
				'Comissão (R$)',
				'Conversão (vendas/cliques)'
			],
			...r.por_grupo.map((g: any) => [
				g.nome,
				g.posts,
				g.cliques,
				g.vendas,
				g.comissao.toFixed(2).replace('.', ','),
				pct(g.vendas, g.cliques)
			])
		]);
	}
</script>

<PageHeader
	title="Relatórios"
	subtitle={variasLojas()
		? 'Cliques nos links enviados (todas as lojas) e compras fechadas pela Shopee'
		: 'Cliques nos links enviados e compras fechadas pela Shopee'}
>
	{#snippet actions()}
		<div class="flex flex-wrap items-center gap-1.5">
			{#each PERIODOS as [p, d, rotulo] (rotulo)}
				<button
					class="chip {periodo === p && (p || dias === d) ? 'on' : ''}"
					onclick={() => {
						periodo = p as '' | 'hoje' | 'ontem';
						dias = d;
						carregar();
					}}
				>
					{rotulo}
				</button>
			{/each}
			{#if podeEditar() && noPlano('vendas')}
				<button class="btn btn-ghost btn-sm" disabled={sincronizando} onclick={atualizarVendas}>
					<Icon nome="refresh" size={13} />
					{sincronizando ? 'Atualizando…' : 'Atualizar vendas'}
				</button>
			{/if}
		</div>
	{/snippet}
</PageHeader>

{#if !r && carregando}
	<Carregando linhas={6} />
{/if}
{#if r && carregando}<div class="mb-3"><Carregando texto="Atualizando o período…" /></div>{/if}
{#if r}
	<div class="grid gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4 {carregando ? 'opacity-50' : ''}">
		<StatCard
			label="Cliques"
			value={r.cliques_periodo}
			icon="clique"
			tone="blue"
			hint={`${r.enviados_periodo} posts enviados`}
		/>
		<StatCard
			label="Compras fechadas"
			value={r.vendas.qtd}
			icon="sacola"
			tone="teal"
			hint={`${r.vendas.pendentes} pendente(s)`}
		/>
		<StatCard
			label="Comissão"
			value={brl(r.vendas.comissao)}
			icon="percent"
			tone="accent"
			hint={`${brl(r.vendas.comissao_confirmada)} confirmada`}
		/>
		<StatCard
			label="Vendido"
			value={brl(r.vendas.valor)}
			icon="loja"
			tone="yellow"
			hint="valor dos produtos"
		/>
	</div>
	{#if r.vendas.comissao > 0 || r.vendas.canceladas}
		{@const tot = r.vendas.comissao + r.vendas.comissao_cancelada || 1}
		<div class="card mt-3 px-4 py-3">
			<div class="flex h-2 overflow-hidden rounded-full bg-surface-5" aria-hidden="true">
				<span class="bg-teal" style="width: {(r.vendas.comissao_confirmada / tot) * 100}%"></span>
				<span class="bg-yellow" style="width: {(r.vendas.comissao_pendente / tot) * 100}%"></span>
				<span class="bg-red opacity-60" style="width: {(r.vendas.comissao_cancelada / tot) * 100}%"
				></span>
			</div>
			<div class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]">
				<span class="inline-flex items-center gap-1.5">
					<span class="h-2 w-2 rounded-full bg-teal"></span>
					Confirmada: <strong class="num">{brl(r.vendas.comissao_confirmada)}</strong>
					<span class="text-fg-dim">({r.vendas.confirmadas})</span>
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span class="h-2 w-2 rounded-full bg-yellow"></span>
					Pendente: <strong class="num">{brl(r.vendas.comissao_pendente)}</strong>
					<span class="text-fg-dim">({r.vendas.pendentes})</span>
				</span>
				{#if r.vendas.canceladas}<span class="inline-flex items-center gap-1.5 text-fg-dim">
						<span class="h-2 w-2 rounded-full bg-red opacity-60"></span>
						Cancelada: <span class="num line-through">{brl(r.vendas.comissao_cancelada)}</span>
						({r.vendas.canceladas})
					</span>{/if}
			</div>
		</div>
	{/if}
	<p class="mt-2 text-[12px] text-fg-dim">
		{#if r.vendas_ultima}Vendas atualizadas em {dataHoraBR(r.vendas_ultima)} ({r.vendas_ultima_msg}).
			Atualizam sozinhas a cada 2 horas.{:else}As vendas ainda não foram buscadas — clique em
			“Atualizar vendas”. Depois atualizam sozinhas a cada 2 horas.{/if}
		Conversão: {pct(r.vendas.qtd, r.cliques_periodo)} dos cliques. As compras aparecem aqui assim que
		feitas (a Shopee informa na hora pela API; o painel dela pode demorar algumas horas). Até o pedido
		ser concluído a comissão é <strong>pendente</strong> e ainda pode cair por cancelamento ou devolução.
		Canceladas ficam fora dos totais.
	</p>

	{#if variasLojas()}
		<section class="card mt-4 min-w-0">
			<div class="border-b border-line-soft px-5 py-3.5">
				<h2 class="section-title">Por loja</h2>
			</div>
			<div class="overflow-x-auto">
				<table class="table text-[13px]">
					<thead>
						<tr>
							<th>Loja</th>
							<th class="text-right">Posts</th>
							<th class="text-right">Cliques</th>
							<th class="text-right">Compras</th>
							<th class="text-right">Comissão</th>
						</tr>
					</thead>
					<tbody>
						{#each appState.plataformas.filter((p) => p.configurada) as l (l.id)}
							{@const st = r.por_plataforma?.find((x: any) => x.plataforma === l.id)}
							<tr>
								<td>
									<span class="inline-flex items-center gap-2">
										<PlataformaBadge id={l.id} curto />{nomePlataforma(l.id)}
									</span>
								</td>
								<td class="num text-right">{st?.posts || 0}</td>
								<td class="num text-right">{st?.cliques || 0}</td>
								{#if tem(l.id, 'conversoes')}
									<td class="num text-right">{r.vendas.qtd}</td>
									<td class="num text-right">{brl(r.vendas.comissao)}</td>
								{:else}
									<td colspan="2" class="text-right text-[12px] text-fg-dim">
										no painel de afiliados {nomePlataforma(l.id) === 'Mercado Livre' ? 'do' : 'da'}
										{nomePlataforma(l.id)}
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}

	<section class="card card-pad mt-4" class:hidden={!!periodo}>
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
								<td>{c}</td><td class="num text-right">{serie.vals[i]}</td>
							</tr>{/each}
					</tbody>
				</table>
			</details>
		{:else}
			<EmptyState icon="clique" title="Sem cliques no período" />
		{/if}
	</section>

	<section class="card mt-4">
		<div class="flex items-center border-b border-line-soft px-5 py-3.5">
			<h2 class="section-title">Por canal / grupo</h2>
			{#if r.por_grupo.length}<button class="btn btn-ghost btn-sm ml-auto" onclick={exportar}>
					CSV
				</button>{/if}
		</div>
		{#if !r.por_grupo.length}
			<EmptyState icon="whatsapp" title="Nenhum canal ativo" />
		{:else}
			<div class="overflow-x-auto">
				<table class="table text-[13px]">
					<thead>
						<tr>
							<th>Canal/grupo</th><th class="hidden text-right sm:table-cell">Posts</th><th
								class="text-right"
							>
								Cliques
							</th><th class="text-right">Vendas</th><th class="text-right">Comissão</th><th
								class="hidden text-right sm:table-cell"
							>
								Conversão
							</th>
						</tr>
					</thead>
					<tbody>
						{#each r.por_grupo as g (g.id)}
							<tr>
								<td class="max-w-[140px] truncate sm:max-w-[220px] {g.ativo ? '' : 'text-fg-dim'}">
									{g.nome}{#if !g.ativo}<span class="ml-1 text-[11px]">(desativado)</span>{/if}
								</td>
								<td class="num hidden text-right sm:table-cell">{g.posts}</td>
								<td class="num text-right">{g.cliques}</td>
								<td class="num text-right">{g.vendas}</td>
								<td class="num text-right">{brl(g.comissao)}</td>
								<td class="num hidden text-right sm:table-cell">{pct(g.vendas, g.cliques)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>

	{#if r.lista_vendas?.length}
		<section class="card mt-4 min-w-0">
			<div
				class="flex flex-col gap-2 border-b border-line-soft px-4 py-3 sm:flex-row sm:items-center sm:px-5"
			>
				<h2 class="section-title flex-1">Vendas do período</h2>
				<div
					class="-mx-4 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0 [&>*]:shrink-0"
				>
					{#each [['', 'Todas'], ['pendente', 'Pendentes'], ['confirmada', 'Confirmadas'], ['cancelada', 'Canceladas']] as [v, l] (v)}
						<button
							class="chip {filtroVendas === v ? 'on' : ''}"
							onclick={() => {
								filtroVendas = v as typeof filtroVendas;
								paginaVendas = 1;
							}}
						>
							{l}
						</button>
					{/each}
				</div>
			</div>
			{#if !vendasFiltradas.length}
				<EmptyState icon="sacola" title="Nenhuma venda com esse status no período" />
			{:else}
				<ul class="divide-y divide-[var(--border-soft)]">
					{#each vendasFiltradas.slice((paginaVendas - 1) * POR_PAGINA_VENDAS, paginaVendas * POR_PAGINA_VENDAS) as v (v.id)}
						{@const s = situacao(v)}
						<li class="flex items-center gap-3 px-4 py-2.5 sm:px-5">
							<div class="min-w-0 flex-1">
								<div class="truncate text-[13px] {v.cancelada ? 'text-fg-dim line-through' : ''}">
									{v.qtd > 1 ? `${v.qtd}× ` : ''}{v.item_nome}
								</div>
								<div class="truncate text-[11.5px] text-fg-dim">
									{dataHoraBR(v.data_compra)}{v.canal ? ` · ${v.canal}` : ''}{v.pedido_id
										? ` · pedido ${v.pedido_id}`
										: ''}
								</div>
							</div>
							<span
								class="hidden shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold sm:inline {s.classe}"
								title={s.titulo}
							>
								{s.rotulo}
							</span>
							<div class="w-24 shrink-0 text-right">
								<div
									class="num text-[13px] font-semibold {v.cancelada
										? 'text-fg-dim line-through'
										: ''}"
								>
									{brl(v.comissao)}
								</div>
								<div class="num text-[11px] text-fg-dim">
									<span class="sm:hidden {s.classe} rounded px-1 font-semibold" title={s.titulo}>
										{s.rotulo}
									</span><span class="hidden sm:inline">de {brl(v.valor)}</span>
								</div>
							</div>
						</li>
					{/each}
				</ul>
				<div class="px-4 pb-3 sm:px-5">
					<Paginacao
						pagina={paginaVendas}
						total={vendasFiltradas.length}
						porPagina={POR_PAGINA_VENDAS}
						onmudar={(p) => (paginaVendas = p)}
					/>
				</div>
			{/if}
		</section>
	{/if}

	<div class="mt-4 grid gap-4 lg:grid-cols-2">
		<section class="card min-w-0">
			<div class="border-b border-line-soft px-5 py-3.5">
				<h2 class="section-title">Produtos que mais renderam</h2>
			</div>
			{#if !r.top_vendas.length}
				<EmptyState icon="sacola" title="Nenhuma venda no período" />
			{:else}
				<ul class="divide-y divide-[var(--border-soft)]">
					{#each r.top_vendas as v, i (v.nome + i)}
						<li class="flex items-center gap-3 px-5 py-2.5">
							<span class="num w-5 text-[12px] text-fg-dim">{i + 1}</span>
							<Thumb src={v.imagem_url} class="h-9 w-9 shrink-0 rounded-lg object-cover" />
							<span class="min-w-0 flex-1 truncate text-[13px]">{v.nome}</span>
							<span class="num text-right text-[12.5px] text-fg-dim">{v.vendas} venda(s)</span>
							<span class="num w-24 text-right text-[13px] font-semibold">{brl(v.comissao)}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
		<section class="card min-w-0">
			<div class="border-b border-line-soft px-5 py-3.5">
				<h2 class="section-title">Ofertas mais clicadas</h2>
			</div>
			{#if !r.top_ofertas.length}
				<EmptyState icon="ofertas" title="Sem cliques ainda" />
			{:else}
				<ul class="divide-y divide-[var(--border-soft)]">
					{#each r.top_ofertas as o, i (o.id)}
						<li class="flex items-center gap-3 px-5 py-2.5">
							<span class="num w-5 text-[12px] text-fg-dim">{i + 1}</span>
							<Thumb src={o.imagem_url} class="h-9 w-9 shrink-0 rounded-lg object-cover" />
							{#if variasLojas()}<PlataformaBadge id={o.plataforma} curto />{/if}
							<span class="min-w-0 flex-1 truncate text-[13px]">{o.titulo}</span>
							<span class="num text-[13px] font-semibold">{o.total}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>

	{#if desemp}
		<div class="mt-4 grid gap-4 lg:grid-cols-2">
			<section class="card card-pad min-w-0">
				<h2 class="section-title mb-1">Melhores horários</h2>
				<p class="mb-3 text-[12.5px] text-fg-dim">
					{#if desemp.horarios_sugeridos.length}Mais cliques às <b class="text-fg">
							{desemp.horarios_sugeridos.join(', ')}
						</b>.{:else}Ainda sem cliques suficientes para sugerir horários.{/if}
				</p>
				<BarChart
					categorias={desemp.por_hora.map((h: any) => `${h.hora}h`)}
					rotulosEixo={desemp.por_hora.map((h: any) => (h.hora % 3 === 0 ? `${h.hora}h` : ''))}
					series={[
						{
							nome: 'Cliques',
							cor: 'var(--viz-1)',
							valores: desemp.por_hora.map((h: any) => h.cliques)
						}
					]}
					altura={180}
					titulo="Cliques por hora do dia"
				/>
				{#if ehDono() && desemp.horarios_sugeridos.length}
					<button class="btn btn-ghost btn-sm mt-2" onclick={aplicarHorarios}>
						<Icon nome="clock" size={13} /> Usar estes horários nos canais
					</button>
				{/if}
			</section>
			<section class="card min-w-0">
				<div class="border-b border-line-soft px-5 py-3.5">
					<h2 class="section-title">Modelos de post (teste A/B)</h2>
					<p class="text-[12px] text-fg-dim">Qual texto traz mais cliques e vendas por post.</p>
				</div>
				{#if !desemp.modelos.length}
					<EmptyState icon="modelos" title="Nenhum post enviado no período" />
				{:else}
					<div class="overflow-x-auto">
						<table class="table text-[13px]">
							<thead>
								<tr>
									<th>Modelo</th><th class="hidden text-right sm:table-cell">Posts</th><th
										class="text-right"
									>
										Cliques/post
									</th><th class="text-right">Vendas</th><th
										class="hidden text-right sm:table-cell"
									>
										Comissão
									</th>
								</tr>
							</thead>
							<tbody>
								{#each desemp.modelos as m, i (m.modelo)}
									<tr>
										<td class="max-w-[150px] truncate sm:max-w-[220px]">
											{#if i === 0 && desemp.modelos.length > 1}🏆
											{/if}{m.modelo}
										</td>
										<td class="num hidden text-right sm:table-cell">{m.posts}</td>
										<td class="num text-right">{String(m.cliques_por_post).replace('.', ',')}</td>
										<td class="num text-right">{m.vendas}</td>
										<td class="num hidden text-right sm:table-cell">{brl(m.comissao)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<p class="px-5 py-2 text-[11.5px] text-fg-dim">
						Poucos posts ainda dizem pouco — compare depois de algumas dezenas de envios por modelo.
					</p>
				{/if}
			</section>
		</div>
	{/if}

	<p class="mt-4 flex items-start gap-2 text-[12.5px] text-fg-dim">
		<Icon nome="info" size={14} class="mt-0.5 shrink-0" />
		Cada canal recebe um link de afiliado com identificação própria (Sub ID). É assim que a venda é atribuída
		ao canal certo — vendas sem Sub ID do sistema (ex.: link gerado fora do painel) entram no total, mas
		sem canal.
	</p>
{/if}
