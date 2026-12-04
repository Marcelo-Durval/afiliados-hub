<script lang="ts">
	import { onMount } from 'svelte';
	import { aplicarCorDaMarca } from '$lib/theme.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import VitrineAlertas from '$lib/components/VitrineAlertas.svelte';
	import ProdutoCard from '$lib/components/vitrine/ProdutoCard.svelte';
	import ProdutoDetalhe from '$lib/components/vitrine/ProdutoDetalhe.svelte';
	import SeloLoja from '$lib/components/vitrine/SeloLoja.svelte';
	import { painelAlertas, NOME_LOJA } from '$lib/vitrineAlerta.svelte';

	/**
	 * Vitrine pública (sem login): ofertas do dia, busca nas lojas cadastradas,
	 * detalhe do produto e "monitorar preço". Para link na bio e captação de membros.
	 */
	let dados = $state<any>(null);
	let erro = $state('');
	let categoria = $state('');
	let detalhe = $state<any>(null);

	// ---- busca nas lojas
	let termo = $state('');
	let busca = $state<any>(null); // resultado
	let buscando = $state(false);
	let erroBusca = $state('');
	let ordem = $state<'menor_preco' | 'relevancia' | 'maior_desconto' | 'mais_vendidos'>(
		'menor_preco'
	);
	let loja = $state('');
	let seq = 0;

	const ORDENS: [typeof ordem, string][] = [
		['menor_preco', 'Menor preço'],
		['relevancia', 'Mais relevantes'],
		['maior_desconto', 'Maior desconto'],
		['mais_vendidos', 'Mais vendidos']
	];

	onMount(async () => {
		try {
			const r = await fetch('/api/app/vitrine');
			if (!r.ok)
				throw new Error(
					r.status === 404 ? 'Vitrine desligada.' : 'Não foi possível carregar as ofertas.'
				);
			dados = await r.json();
			aplicarCorDaMarca(dados.cor);
			document.title = `${dados.titulo} · ${dados.nome}`;
		} catch (e: any) {
			erro = e.message;
			return;
		}
		// links compartilhados: ?q=termo e ?produto=loja:item:shop
		const qs = new URLSearchParams(location.search);
		if (qs.get('q')) {
			termo = qs.get('q') || '';
			ordem = (qs.get('ordem') as any) || 'menor_preco';
			loja = qs.get('loja') || '';
			buscar();
		}
		const prod = qs.get('produto');
		if (prod) {
			const [plataforma, item_id, shop_id] = prod.split(':');
			const daLista = dados.ofertas.find(
				(o: any) => o.plataforma === plataforma && o.item_id === item_id
			);
			detalhe = daLista || { plataforma, item_id, shop_id: shop_id || '', titulo: '', preco: 0 };
		}
	});

	function atualizarUrl() {
		const u = new URL(location.href);
		u.search = '';
		if (busca && termo.trim()) {
			u.searchParams.set('q', termo.trim());
			if (ordem !== 'menor_preco') u.searchParams.set('ordem', ordem);
			if (loja) u.searchParams.set('loja', loja);
		}
		history.replaceState(history.state, '', u);
	}

	async function buscar() {
		const q = termo.trim();
		if (q.length < 2) {
			erroBusca = 'Digite pelo menos 2 letras.';
			return;
		}
		const meu = ++seq;
		buscando = true;
		erroBusca = '';
		try {
			const p = new URLSearchParams({ q, ordem });
			if (loja) p.set('loja', loja);
			const r = await fetch(`/api/app/vitrine/buscar?${p}`);
			const j = await r.json().catch(() => ({}));
			if (meu !== seq) return;
			if (!r.ok) throw new Error(j.message || 'A busca falhou. Tente de novo.');
			busca = j;
			atualizarUrl();
		} catch (e: any) {
			if (meu === seq) erroBusca = e.message;
		} finally {
			if (meu === seq) buscando = false;
		}
		if (meu === seq) document.getElementById('resultados')?.scrollIntoView({ block: 'start' });
	}

	function enviarBusca(ev: SubmitEvent) {
		ev.preventDefault();
		buscar();
	}
	function limparBusca() {
		seq++;
		busca = null;
		termo = '';
		erroBusca = '';
		buscando = false;
		atualizarUrl();
	}
	function mudarOrdem(o: typeof ordem) {
		ordem = o;
		buscar();
	}
	function mudarLoja(l: string) {
		loja = l;
		buscar();
	}

	const categorias = $derived.by(() => {
		const m = new Map<string, any>();
		for (const o of dados?.ofertas || []) if (o.categoria) m.set(o.categoria.nome, o.categoria);
		return [...m.values()];
	});
	const lista = $derived(
		(dados?.ofertas || []).filter((o: any) => !categoria || o.categoria?.nome === categoria)
	);
	const destaques = $derived(
		[...(dados?.ofertas || [])]
			.filter((o: any) => o.preco_de > o.preco)
			.sort((a: any, b: any) => b.desconto - a.desconto)
			.slice(0, 4)
	);
	const maiorDesconto = $derived(
		Math.round(Math.max(0, ...(dados?.ofertas || []).map((o: any) => o.desconto || 0)))
	);
	const lojas: string[] = $derived(dados?.lojas || []);
	const nomesLojas = $derived(lojas.map((l) => NOME_LOJA[l] || l).join(' e '));
	const ano = new Date().getFullYear();

	function escolherCategoria(nome: string) {
		categoria = nome;
		if (busca) limparBusca();
		document.getElementById('ofertas')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}
</script>

<svelte:head>
	<title>Ofertas do dia</title>
	<meta name="robots" content="index, follow" />
</svelte:head>

{#if erro}
	<p class="py-24 text-center text-fg-dim">{erro}</p>
{:else if !dados}
	<div class="py-24 text-center text-fg-dim" role="status">Carregando ofertas…</div>
{:else}
	<div class="vitrine min-h-dvh">
		<!-- topo: marca, busca, alertas -->
		<header class="topo sticky top-0 z-40 border-b border-line-soft">
			<div class="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
				<a href="/vitrine" class="flex min-w-0 shrink-0 items-center gap-2.5" onclick={limparBusca}>
					{#if dados.logo}
						<img src={dados.logo} alt="" class="h-10 w-10 rounded-lg object-contain" />
					{:else}
						<span class="marca-icone"><Icon nome="sacola" size={20} /></span>
					{/if}
					<span class="heading hidden max-w-[12rem] truncate text-[16px] font-extrabold sm:block">
						{dados.nome}
					</span>
				</a>
				{#if lojas.length}
					<form class="busca flex min-w-0 flex-1" onsubmit={enviarBusca} role="search">
						<label class="sr-only" for="busca-vitrine">Buscar produto</label>
						<div class="relative min-w-0 flex-1">
							<span
								class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-dim"
							>
								<Icon nome="search" size={16} />
							</span>
							<input
								id="busca-vitrine"
								class="input h-11 w-full rounded-r-none pl-9 text-[14px]"
								type="search"
								enterkeyhint="search"
								placeholder="Buscar produto na {nomesLojas}"
								bind:value={termo}
							/>
						</div>
						<button class="btn h-11 rounded-l-none px-4" disabled={buscando}>
							<span class="hidden sm:inline">{buscando ? 'Buscando…' : 'Buscar'}</span>
							<span class="sm:hidden"><Icon nome="search" size={16} /></span>
						</button>
					</form>
				{:else}
					<div class="flex-1"></div>
				{/if}
				{#if dados.alertas}
					<button
						class="btn btn-ghost h-11 shrink-0"
						onclick={() => (painelAlertas.aberto = true)}
						aria-label="Meus alertas de preço"
					>
						<Icon nome="sino" size={16} /><span class="hidden md:inline">Alertas de preço</span>
					</button>
				{/if}
			</div>
			{#if categorias.length > 1}
				<nav class="mx-auto max-w-6xl px-4 sm:px-6" aria-label="Categorias">
					<div class="cats flex gap-1 overflow-x-auto pb-2">
						<button
							class="cat {categoria === '' && !busca ? 'on' : ''}"
							onclick={() => escolherCategoria('')}
						>
							Todas as ofertas
						</button>
						{#each categorias as c (c.nome)}
							<button
								class="cat {categoria === c.nome && !busca ? 'on' : ''}"
								onclick={() => escolherCategoria(c.nome)}
							>
								<span class="h-2 w-2 rounded-full" style="background: {c.cor || 'var(--accent)'}"
								></span>{c.nome}
							</button>
						{/each}
					</div>
				</nav>
			{/if}
		</header>

		{#if !busca}
			<!-- destaque de abertura -->
			<section class="hero">
				<div
					class="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 md:grid-cols-[1.4fr_1fr] md:py-10"
				>
					<div class="min-w-0">
						<p class="mb-2 text-[12px] font-bold tracking-[0.08em] uppercase opacity-80">
							{dados.nome}
						</p>
						<h1 class="heading text-[28px] leading-[1.1] font-extrabold sm:text-[36px]">
							{dados.titulo}
						</h1>
						<p class="mt-3 max-w-xl text-[14.5px] opacity-90">
							{dados.texto ||
								`Ofertas selecionadas a dedo${nomesLojas ? ` na ${nomesLojas}` : ''}, com preço conferido e link direto para a loja.`}
						</p>
						<div class="mt-5 flex flex-wrap gap-2">
							{#if dados.canais.length}
								<a href="#whatsapp" class="btn hero-btn">
									<Icon nome="whatsapp" size={15} /> Receber no WhatsApp
								</a>
							{/if}
							{#if dados.alertas}
								<button class="btn hero-btn-ghost" onclick={() => (painelAlertas.aberto = true)}>
									<Icon nome="sino" size={15} /> Avise-me quando baixar
								</button>
							{/if}
						</div>
					</div>
					<div class="grid grid-cols-3 gap-2 self-end md:grid-cols-1 md:gap-2.5">
						<div class="hero-num">
							<strong class="num">{dados.ofertas.length}</strong><span>ofertas hoje</span>
						</div>
						{#if maiorDesconto > 0}<div class="hero-num">
								<strong class="num">até {maiorDesconto}%</strong><span>de desconto</span>
							</div>{/if}
						{#if lojas.length}<div class="hero-num">
								<span class="flex flex-wrap gap-1">
									{#each lojas as l (l)}<SeloLoja loja={l} />{/each}
								</span><span>lojas parceiras</span>
							</div>{/if}
					</div>
				</div>
			</section>

			<div class="confianca border-b border-line-soft">
				<div
					class="mx-auto grid max-w-6xl grid-cols-1 gap-2 px-4 py-3 text-[12.5px] text-fg-muted sm:grid-cols-3 sm:px-6"
				>
					<span class="flex items-center gap-2">
						<Icon nome="check" size={15} /> Preços conferidos na loja antes de publicar
					</span>
					<span class="flex items-center gap-2">
						<Icon nome="lock" size={15} /> Você compra direto no site oficial da loja
					</span>
					<span class="flex items-center gap-2">
						<Icon nome="sino" size={15} /> Alerta no WhatsApp quando o preço cair
					</span>
				</div>
			</div>
		{/if}

		<main class="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
			{#if erroBusca && !busca}<p class="mb-4 text-[13px] text-red">{erroBusca}</p>{/if}

			{#if busca || buscando}
				<!-- resultados da busca nas lojas -->
				<section id="resultados" class="scroll-mt-32">
					<div class="mb-3 flex flex-wrap items-end justify-between gap-3">
						<div class="min-w-0">
							<h2 class="heading text-[20px] font-extrabold">
								{#if busca}Resultados para “{busca.termo}”{:else}Buscando…{/if}
							</h2>
							{#if busca}<p class="text-[12.5px] text-fg-dim">
									{busca.itens.length} produto(s) na {busca.lojas
										.map((l: string) => NOME_LOJA[l])
										.join(' e ')}{#if busca.erros?.length}
										· {busca.erros.map((l: string) => NOME_LOJA[l]).join(', ')} não respondeu agora{/if}
								</p>{/if}
						</div>
						<button class="btn btn-ghost btn-sm" onclick={limparBusca}>
							<Icon nome="x" size={13} /> Voltar às ofertas do dia
						</button>
					</div>
					<div class="mb-4 flex flex-wrap items-center gap-2">
						<label class="flex items-center gap-2 text-[12.5px] text-fg-dim">
							Ordenar
							<select
								class="input h-9 w-auto py-1 text-[13px]"
								value={ordem}
								onchange={(e) => mudarOrdem((e.currentTarget as HTMLSelectElement).value as any)}
							>
								{#each ORDENS as [v, rot] (v)}<option value={v}>{rot}</option>{/each}
							</select>
						</label>
						{#if lojas.length > 1}
							<div class="flex gap-1">
								<button class="chip {loja === '' ? 'on' : ''}" onclick={() => mudarLoja('')}>
									Todas as lojas
								</button>
								{#each lojas as l (l)}
									<button class="chip {loja === l ? 'on' : ''}" onclick={() => mudarLoja(l)}>
										{NOME_LOJA[l]}
									</button>
								{/each}
							</div>
						{/if}
						{#if erroBusca}<span class="text-[12.5px] text-red">{erroBusca}</span>{/if}
					</div>

					{#if buscando}
						<div class="grade" aria-hidden="true">
							{#each Array(8) as _, i (i)}
								<div class="card overflow-hidden">
									<div class="esq aspect-square w-full"></div>
									<div class="space-y-2 p-3">
										<div class="esq h-3 w-11/12 rounded"></div>
										<div class="esq h-3 w-2/3 rounded"></div>
										<div class="esq h-5 w-1/3 rounded"></div>
									</div>
								</div>
							{/each}
						</div>
					{:else if !busca.itens.length}
						<div class="card py-14 text-center">
							<p class="font-semibold">Nada encontrado para “{busca.termo}”.</p>
							<p class="mt-1 text-[13px] text-fg-dim">
								Tente outra palavra, mais curta ou sem marca.
							</p>
						</div>
					{:else}
						<div class="grade">
							{#each busca.itens as o (o.chave)}
								<ProdutoCard {o} melhor={o.chave === busca.melhor} onabrir={(x) => (detalhe = x)} />
							{/each}
						</div>
					{/if}
				</section>
			{:else}
				{#if destaques.length >= 3 && !categoria}
					<section class="mb-8">
						<div class="mb-3 flex items-baseline justify-between">
							<h2 class="heading text-[20px] font-extrabold">Maiores descontos</h2>
						</div>
						<div class="grade">
							{#each destaques as o (o.id)}
								<ProdutoCard {o} onabrir={(x) => (detalhe = x)} />
							{/each}
						</div>
					</section>
				{/if}

				<section id="ofertas" class="scroll-mt-32">
					<div class="mb-3 flex items-baseline justify-between gap-2">
						<h2 class="heading text-[20px] font-extrabold">
							{categoria || 'Ofertas do dia'}
						</h2>
						<span class="text-[12.5px] text-fg-dim">{lista.length} oferta(s)</span>
					</div>
					{#if !lista.length}
						<p class="card py-16 text-center text-fg-dim">
							Nenhuma oferta agora. Volte mais tarde!
						</p>
					{:else}
						<div class="grade">
							{#each lista as o (o.id)}
								<ProdutoCard {o} onabrir={(x) => (detalhe = x)} />
							{/each}
						</div>
					{/if}
				</section>
			{/if}

			{#if dados.canais.length}
				<section id="whatsapp" class="whats mt-10 scroll-mt-32 rounded-2xl p-5 sm:p-7">
					<div class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
						<div>
							<h2 class="heading text-[20px] font-extrabold">Receba as ofertas no WhatsApp</h2>
							<p class="mt-1 text-[13.5px] text-fg-muted">
								Entre no canal da sua categoria favorita e veja as promoções primeiro.
							</p>
						</div>
						<div class="flex flex-wrap gap-2">
							{#each dados.canais as c (c.convite)}
								<a href={c.convite} target="_blank" rel="noopener" class="btn">
									<Icon nome="canal" size={14} />
									{c.nome}
								</a>
							{/each}
						</div>
					</div>
				</section>
			{/if}
		</main>

		<footer class="mt-6 border-t border-line-soft">
			<div
				class="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-[11.5px] text-fg-dim sm:px-6 md:flex-row md:justify-between"
			>
				<p>© {ano} {dados.nome}. Todos os preços e estoques são das lojas e podem mudar.</p>
				<p class="max-w-xl md:text-right">
					Links de afiliado: podemos ganhar uma comissão nas compras, sem custo extra para você.
				</p>
			</div>
		</footer>
	</div>

	<ProdutoDetalhe bind:item={detalhe} alertas={dados.alertas} />

	{#if dados.alertas && painelAlertas.aberto}
		<div
			class="fixed inset-0 z-[80] bg-black/50"
			role="presentation"
			onmousedown={(e) => e.target === e.currentTarget && (painelAlertas.aberto = false)}
		>
			<div
				class="painel absolute top-0 right-0 flex h-full w-full max-w-[440px] flex-col"
				role="dialog"
				aria-modal="true"
				aria-label="Alertas de preço"
			>
				<div class="flex items-center justify-between border-b border-line-soft px-4 py-3">
					<h2 class="heading text-[16px] font-bold">Alertas de preço</h2>
					<button
						class="btn btn-ghost btn-icon"
						aria-label="Fechar"
						onclick={() => (painelAlertas.aberto = false)}
					>
						<Icon nome="x" size={16} />
					</button>
				</div>
				<div class="min-h-0 flex-1 overflow-y-auto">
					<VitrineAlertas comMl={dados.alertas_ml} class="p-4" />
				</div>
			</div>
		</div>
	{/if}
{/if}

<svelte:window
	onkeydown={(e) => e.key === 'Escape' && painelAlertas.aberto && (painelAlertas.aberto = false)}
/>

<style>
	.vitrine {
		background: var(--bg);
	}
	.topo {
		background: color-mix(in srgb, var(--surface) 94%, transparent);
		backdrop-filter: saturate(1.4) blur(10px);
	}
	.marca-icone {
		display: flex;
		height: 40px;
		width: 40px;
		align-items: center;
		justify-content: center;
		border-radius: 10px;
		background: var(--accent);
		color: var(--accent-ink);
	}
	.cats {
		scrollbar-width: none;
	}
	.cats::-webkit-scrollbar {
		display: none;
	}
	.cat {
		display: inline-flex;
		flex-shrink: 0;
		align-items: center;
		gap: 6px;
		border-radius: 999px;
		padding: 5px 12px;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--text-muted);
		white-space: nowrap;
	}
	.cat:hover {
		background: var(--muted-soft);
		color: var(--text);
	}
	.cat.on {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.hero {
		background:
			radial-gradient(1200px 400px at 85% -20%, rgba(255, 255, 255, 0.18), transparent 60%),
			linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 62%, #000));
		color: var(--accent-ink);
	}
	.hero-btn {
		background: var(--accent-ink);
		color: var(--accent);
	}
	.hero-btn:hover:not(:disabled) {
		background: color-mix(in srgb, var(--accent-ink) 88%, var(--accent));
	}
	.hero-btn-ghost {
		background: transparent;
		color: var(--accent-ink);
		border-color: color-mix(in srgb, var(--accent-ink) 55%, transparent);
	}
	.hero-btn-ghost:hover:not(:disabled) {
		background: color-mix(in srgb, var(--accent-ink) 12%, transparent);
	}
	.hero-num {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 4px;
		border-radius: 12px;
		padding: 12px 14px;
		background: color-mix(in srgb, var(--accent-ink) 12%, transparent);
		border: 1px solid color-mix(in srgb, var(--accent-ink) 22%, transparent);
	}
	.hero-num strong {
		font-size: 20px;
		font-weight: 800;
		line-height: 1.1;
	}
	.hero-num > span:last-child {
		font-size: 12px;
		opacity: 0.85;
	}
	.confianca {
		background: var(--surface);
	}
	.grade {
		display: grid;
		gap: 12px;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	@media (min-width: 640px) {
		.grade {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	@media (min-width: 1024px) {
		.grade {
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: 16px;
		}
	}
	.whats {
		background: var(--surface);
		border: 1px solid var(--border);
		box-shadow: inset 4px 0 0 var(--teal);
	}
	.painel {
		background: var(--surface);
		box-shadow: -20px 0 60px -20px rgba(0, 0, 0, 0.5);
	}
	.esq {
		background: linear-gradient(90deg, var(--surface-4), var(--border), var(--surface-4));
		background-size: 200% 100%;
		animation: brilho 1.2s linear infinite;
	}
	@keyframes brilho {
		to {
			background-position: -200% 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.esq {
			animation: none;
		}
	}
</style>
