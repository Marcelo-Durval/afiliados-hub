<script lang="ts">
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, ehDono, podeEditar } from '$lib/state.svelte';
	import { goto } from '$app/navigation';
	import { toast } from '$lib/services/toast';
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
	let passos = $state<
		{ titulo: string; feito: boolean; href: string; dica: string; opcional?: boolean }[]
	>([]);
	let escondido = $state(false);
	const KEY_PASSOS = 'af:primeiros-passos-ok';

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
			if (ehDono()) await montarPassos();
		} catch (e) {
			erro = erroMsg(e);
		}
	});

	const shopee = $derived(plataformas.find((p) => p.id === 'shopee'));

	// atalho: lê o link copiado (ex.: “Copiar link” no app da Shopee) e abre o produto
	async function colarLink() {
		try {
			const txt = await navigator.clipboard.readText();
			const m = /https?:\/\/\S+/.exec(txt || '');
			if (!m)
				return toast(
					'Nenhum link copiado. Copie o link do produto na Shopee e tente de novo.',
					'warning'
				);
			goto(`/compartilhar?url=${encodeURIComponent(m[0])}`);
		} catch {
			goto('/compartilhar');
		}
	}

	// assistente de primeiro uso: o que falta para a operação rodar sozinha
	async function montarPassos() {
		try {
			escondido = localStorage.getItem(KEY_PASSOS) === '1';
		} catch {
			/* sem storage */
		}
		const [grupos, cats, posts] = await Promise.all([
			pb.collection('grupos').getList(1, 1, { filter: 'ativo = true' }),
			pb.collection('categorias').getFullList({ filter: 'ativa = true', fields: 'id,destinos' }),
			pb.collection('posts').getList(1, 1, {})
		]);
		const cfg: Record<string, any> =
			appState.config || (await pb.collection('configuracoes').getFirstListItem(''));
		passos = [
			{
				titulo: 'Conectar a Shopee',
				feito: !!shopee?.configurada,
				href: '/configuracoes',
				dica: 'App ID e Secret da Open API de afiliados'
			},
			{
				titulo: 'Endereço dos links curtos',
				feito: !!cfg.link_base,
				href: '/configuracoes',
				dica: 'o domínio deste painel, para contar cliques'
			},
			{
				titulo: 'Conectar o WhatsApp',
				feito: wa?.status === 'WORKING',
				href: '/whatsapp',
				dica: 'QR code com um número dedicado'
			},
			{
				titulo: 'Adicionar os canais',
				feito: grupos.totalItems > 0,
				href: '/whatsapp',
				dica: 'cole o link do canal (o número precisa ser admin)'
			},
			{
				titulo: 'Canal de cada categoria',
				feito: cats.length > 0 && cats.every((c: any) => c.destinos?.length),
				href: '/categorias',
				dica: 'Tech, Lar, Kids… cada uma no seu canal'
			},
			{
				titulo: 'Agendar a primeira oferta',
				feito: posts.totalItems > 0,
				href: '/ofertas',
				dica: 'ou ligue a busca e o modo automático'
			},
			{
				titulo: 'Avisos no celular (ntfy)',
				feito: !!cfg.ntfy_ativo,
				href: '/configuracoes',
				dica: 'saber na hora se o WhatsApp cair',
				opcional: true
			}
		];
	}
	const pendentes = $derived(passos.filter((p) => !p.feito && !p.opcional).length);
	function esconder() {
		escondido = true;
		try {
			localStorage.setItem(KEY_PASSOS, '1');
		} catch {
			/* sem storage */
		}
	}
</script>

<PageHeader title="Painel" subtitle="Resumo dos últimos 7 dias">
	{#snippet actions()}
		{#if podeEditar()}
			<button class="btn" onclick={colarLink}><Icon nome="link" size={15} /> Colar link</button>
			<a class="btn btn-ghost" href="/ofertas"><Icon nome="ofertas" size={15} /> Ofertas</a>
		{/if}
	{/snippet}
</PageHeader>

{#if passos.length && pendentes > 0}
	<section class="card mb-4">
		<div class="flex items-center gap-3 border-b border-line-soft px-5 py-3.5">
			<h2 class="section-title">Primeiros passos</h2>
			<span class="text-[12.5px] text-fg-dim">
				{passos.filter((p) => p.feito).length} de {passos.length}
			</span>
			<div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-4">
				<div
					class="h-full rounded-full"
					style="width: {(passos.filter((p) => p.feito).length / passos.length) *
						100}%; background: var(--accent)"
				></div>
			</div>
		</div>
		<ul class="grid gap-x-4 sm:grid-cols-2">
			{#each passos.filter((p) => !p.feito) as p (p.titulo)}
				<li>
					<a
						href={p.href}
						class="flex items-center gap-3 px-5 py-2.5 text-[13px] hover:bg-surface-2"
					>
						<span
							class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line"
						></span>
						<span class="min-w-0">
							<span class="font-semibold text-fg">{p.titulo}</span>
							{#if p.opcional}<span class="text-[11px] text-fg-dim"> (opcional)</span>{/if}
							<span class="block truncate text-[12px] text-fg-dim">{p.dica}</span>
						</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{:else if passos.length && !escondido}
	<div class="card mb-4 flex items-center gap-3 px-4 py-2.5 text-[13px]">
		<span
			class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
			style="background: var(--teal); color: #fff"
		>
			<Icon nome="check" size={12} />
		</span>
		<span class="min-w-0 flex-1">
			<b>Tudo configurado.</b>
			{#each passos.filter((p) => !p.feito) as p (p.titulo)}<a
					href={p.href}
					class="ml-1 text-[12.5px]"
				>
					{p.titulo} (opcional)
				</a>{/each}
		</span>
		<button class="btn btn-ghost btn-sm" onclick={esconder}>Ocultar</button>
	</div>
{/if}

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
	<section class="card min-w-0 lg:col-span-3">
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

	<section class="card min-w-0 lg:col-span-2">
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
