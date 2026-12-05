<script lang="ts">
	import { decidirLimite } from '$lib/limite.svelte';
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, podeEditar } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { brl, erroMsg, paraInputLocal } from '$lib/format';
	import { nomePlataforma } from '$lib/plataformas';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Carregando from '$lib/components/ui/Carregando.svelte';
	import Paginacao from '$lib/components/ui/Paginacao.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/**
	 * Pesquisa avançada: a pessoa monta as condições, consulta as lojas como um
	 * banco de produtos (nada é gravado), marca o que quer e importa — ou importa
	 * e já agenda no canal da categoria.
	 */
	const PADRAO = {
		palavra: '',
		lojas: [] as string[],
		shopee_cat: '',
		ordem: 'relevancia',
		paginas: 3,
		preco_min: '' as number | '',
		preco_max: '' as number | '',
		desconto_min: '' as number | '',
		comissao_min: '' as number | '',
		comissao_valor_min: '' as number | '',
		vendas_min: '' as number | '',
		nota_min: '' as number | '',
		excluir: '',
		so_oficiais: false,
		frete_gratis: false,
		termina_hoje: false,
		so_novos: false
	};
	const CHAVE = 'pesquisa-avancada:condicoes';
	let c = $state({ ...PADRAO });
	let categorias = $state<any[]>([]);
	let catsShopee = $state<{ id: number; nome: string; sub: { id: number; nome: string }[] }[]>([]);

	const prontas = $derived(appState.plataformas.filter((p) => p.configurada).map((p) => p.id));
	const lojasUsadas = $derived(c.lojas.length ? c.lojas : prontas);
	const comShopee = $derived(lojasUsadas.includes('shopee'));
	const comML = $derived(lojasUsadas.includes('mercadolivre'));
	const comAmazon = $derived(lojasUsadas.includes('amazon'));

	let resultado = $state<any>(null);
	let pesquisando = $state(false);
	let marcados = $state<string[]>([]);
	const chave = (o: any) => `${o.plataforma}:${o.item_id}`;

	onMount(() => {
		filtrosAbertos = matchMedia('(min-width: 1024px)').matches;
		try {
			const salvo = JSON.parse(localStorage.getItem(CHAVE) || 'null');
			if (salvo && typeof salvo === 'object') c = { ...PADRAO, ...salvo };
		} catch {
			/* sem armazenamento: começa do padrão */
		}
		pb.collection('categorias')
			.getFullList({ sort: 'nome', filter: 'ativa = true' })
			.then((r) => (categorias = r))
			.catch(() => {});
		api('shopee/categorias')
			.then((r) => (catsShopee = r))
			.catch(() => {});
	});

	let seq = 0;
	async function pesquisar(ev?: SubmitEvent) {
		ev?.preventDefault();
		if ((comML || comAmazon) && !comShopee && !c.palavra.trim()) {
			toast('Mercado Livre e Amazon só pesquisam com palavra-chave.', 'warning');
			return;
		}
		try {
			localStorage.setItem(CHAVE, JSON.stringify(c));
		} catch {
			/* ok */
		}
		const meu = ++seq;
		pesquisando = true;
		try {
			const r = await api('pesquisa', { ...c, lojas: lojasUsadas });
			if (meu !== seq) return;
			resultado = r;
			marcados = [];
			pagina = 1;
			refinar = '';
			for (const a of r.avisos || []) toast(a, 'warning', 7000);
		} catch (e) {
			if (meu === seq) toast(erroMsg(e), 'error');
		} finally {
			if (meu === seq) pesquisando = false;
		}
	}

	function limpar() {
		c = { ...PADRAO, palavra: c.palavra, lojas: c.lojas };
	}

	// filtros detalhados: abertos no computador, recolhidos no celular (como em Ofertas)
	let filtrosAbertos = $state(false);
	const filtrosAtivos = $derived(
		[
			c.shopee_cat,
			c.preco_min,
			c.preco_max,
			c.desconto_min,
			c.comissao_min,
			c.comissao_valor_min,
			c.vendas_min,
			c.nota_min,
			c.excluir.trim()
		].filter((v) => v !== '' && v !== null && v !== undefined && v !== 0).length +
			(c.ordem !== 'relevancia' ? 1 : 0) +
			(Number(c.paginas) !== 3 ? 1 : 0)
	);

	// ---------- tabela: refinar, ordenar e paginar no navegador
	let refinar = $state('');
	let col = $state('');
	let asc = $state(false);
	let pagina = $state(1);
	const POR_PAGINA = 50;

	const COLUNAS: [string, string, boolean][] = [
		['titulo', 'Produto', true],
		['preco', 'Preço', false],
		['desconto', 'Desc.', false],
		['comissao_taxa', 'Comissão', false],
		['vendas', 'Vendas', false],
		['avaliacao', 'Nota', false]
	];
	function ordenarPor(k: string, texto: boolean) {
		if (col === k) asc = !asc;
		else {
			col = k;
			asc = texto || k === 'preco';
		}
		pagina = 1;
	}

	const linhas = $derived.by(() => {
		let l: any[] = resultado?.itens || [];
		const t = refinar.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
		if (t)
			l = l.filter((o) =>
				`${o.titulo} ${o.loja}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(t)
			);
		if (col) {
			const k = col;
			const s = asc ? 1 : -1;
			l = [...l].sort((a, b) => {
				const x = a[k];
				const y = b[k];
				// sem dado (Mercado Livre sem comissão/vendas/nota) vai sempre para o fim
				if (x === null || x === undefined) return 1;
				if (y === null || y === undefined) return -1;
				return typeof x === 'string' ? s * x.localeCompare(y, 'pt-BR') : s * (x - y);
			});
		}
		return l;
	});
	// no celular não há cabeçalho de tabela: a ordem vem de um seletor
	const ordemCelular = $derived(col ? `${col}:${asc ? 'asc' : 'desc'}` : '');
	function mudarOrdemCelular(v: string) {
		const [k, d] = v.split(':');
		col = k || '';
		asc = d === 'asc';
		pagina = 1;
	}

	const visiveis = $derived(linhas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA));
	const todasMarcadas = $derived(
		linhas.length > 0 && linhas.every((o) => marcados.includes(chave(o)))
	);
	const algumaMarcada = $derived(linhas.some((o) => marcados.includes(chave(o))));
	function marcarTodas() {
		if (todasMarcadas) {
			const fora = new Set(linhas.map(chave));
			marcados = marcados.filter((k) => !fora.has(k));
		} else marcados = [...new Set([...marcados, ...linhas.map(chave)])];
	}
	function alternar(o: any) {
		const k = chave(o);
		marcados = marcados.includes(k) ? marcados.filter((x) => x !== k) : [...marcados, k];
	}
	const itensMarcados = $derived(
		(resultado?.itens || []).filter((o: any) => marcados.includes(chave(o)))
	);

	function exportarCsv() {
		const cab = [
			'loja',
			'item_id',
			'titulo',
			'preco',
			'preco_de',
			'desconto_%',
			'comissao_%',
			'comissao_R$',
			'vendas',
			'nota',
			'loja_vendedora',
			'categoria',
			'na_base',
			'link'
		];
		const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
		const corpo = linhas.map((o) =>
			[
				nomePlataforma(o.plataforma),
				o.item_id,
				o.titulo,
				o.preco,
				o.preco_de || '',
				o.desconto || '',
				o.comissao_taxa ?? '',
				o.comissao_valor ?? '',
				o.vendas ?? '',
				o.avaliacao ?? '',
				o.loja,
				nomeCategoria(o.categoria),
				o.ja_existe,
				o.link_produto
			]
				.map(q)
				.join(';')
		);
		const blob = new Blob(['﻿' + [cab.join(';'), ...corpo].join('\n')], {
			type: 'text/csv;charset=utf-8'
		});
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `pesquisa-${(c.palavra || 'produtos').replace(/\W+/g, '-').slice(0, 30)}.csv`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	}

	const nomeCategoria = (id: string) => categorias.find((x) => x.id === id)?.nome || '';
	const STATUS: Record<string, string> = {
		nova: 'Na base (nova)',
		aprovada: 'Na base (aprovada)',
		descartada: 'Descartada'
	};

	// ---------- importar / agendar
	let catGeral = $state('');
	let importando = $state(false);
	let agendarAberto = $state(false);
	let quando = $state<'proximo' | 'horario'>('proximo');
	let horario = $state('');
	const MAX_AGENDAR = 300;

	async function importar(agendar: boolean) {
		importando = true;
		const ids: string[] = [];
		let novas = 0;
		const avisos: string[] = [];
		try {
			const lista = itensMarcados.map((o: any) => ({
				plataforma: o.plataforma,
				item_id: o.item_id,
				shop_id: o.shop_id,
				categoria: o.categoria,
				titulo: o.titulo
			}));
			for (let i = 0; i < lista.length; i += 100) {
				const r = await api('pesquisa/importar', {
					itens: lista.slice(i, i + 100),
					categoria: catGeral,
					palavra: c.palavra.trim() || 'pesquisa avançada'
				});
				ids.push(...r.ids);
				novas += r.novas;
				avisos.push(...(r.avisos || []));
			}
			for (const a of avisos.slice(0, 4)) toast(a, 'warning', 7000);
			if (avisos.length > 4) toast(`E mais ${avisos.length - 4} aviso(s).`, 'warning');
			// marca na tabela o que entrou na base
			const feitos = new Set(itensMarcados.map(chave));
			for (const o of resultado.itens)
				if (feitos.has(chave(o)) && (!o.ja_existe || o.ja_existe === 'descartada')) {
					o.ja_existe = 'nova';
					if (catGeral) o.categoria = catGeral;
				}
			if (!agendar || !ids.length) {
				toast(
					`${ids.length} produto(s) na sua base (${novas} novo(s)) — estão em Ofertas → Novas.`,
					ids.length ? 'success' : 'warning'
				);
				marcados = [];
				return;
			}
			const corpo = {
				ofertas: ids,
				a_partir_de: quando === 'horario' && horario ? new Date(horario).toISOString() : ''
			};
			let l = await api('posts/agendar-lote', corpo);
			if (l.confirmar_limite) {
				const d = await decidirLimite(l.confirmar_limite);
				if (!d) {
					toast(`${ids.length} produto(s) importado(s), sem agendar — estão em Ofertas.`, 'info');
					agendarAberto = false;
					marcados = [];
					return;
				}
				l = await api('posts/agendar-lote', { ...corpo, limite: d });
			}
			agendarAberto = false;
			marcados = [];
			for (const o of resultado.itens) if (feitos.has(chave(o))) o.ja_existe = 'aprovada';
			const fora = (l.nao_agendadas || []).filter((n: any) => !n.parcial);
			toast(
				`${ids.length} importado(s), ${l.criados} post(s) na programação` +
					(l.empurrados ? ` (${l.empurrados} automático(s) foram para depois)` : '') +
					'.',
				'success',
				6000
			);
			if (fora.length)
				toast(
					`${fora.length} não foram agendado(s): ${fora
						.slice(0, 3)
						.map((n: any) => `${n.titulo.slice(0, 40)} — ${n.motivo}`)
						.join(' | ')}`,
					'warning',
					10000
				);
		} catch (e) {
			toast(
				(ids.length ? `${ids.length} produto(s) já foram importados. ` : '') + erroMsg(e),
				'error'
			);
		} finally {
			importando = false;
		}
	}

	const semCategoria = $derived(!catGeral && itensMarcados.some((o: any) => !o.categoria));
</script>

<PageHeader
	title="Pesquisa avançada"
	subtitle="Monte as condições, consulte as lojas como um banco de produtos e importe só o que quiser"
/>

{#if !podeEditar()}
	<div class="card">
		<EmptyState
			icon="pesquisa"
			title="Só para quem edita"
			text="Peça ao dono da conta o perfil de editor."
		/>
	</div>
{:else}
	<form class="card mb-4 space-y-3 p-2.5 sm:p-4" onsubmit={pesquisar}>
		<div class="flex gap-2">
			<div class="relative flex-1">
				<span class="absolute top-1/2 left-3 -translate-y-1/2 text-fg-dim">
					<Icon nome="search" size={16} />
				</span>
				<input
					class="input pl-9"
					bind:value={c.palavra}
					aria-label="Palavra-chave"
					placeholder="O que procurar? Ex.: smart tv 50"
				/>
			</div>
			<button class="btn shrink-0" disabled={pesquisando || !prontas.length}>
				<Icon nome="search" size={15} />
				<span class="hidden sm:inline">{pesquisando ? 'Pesquisando…' : 'Pesquisar'}</span>
			</button>
		</div>

		<div
			class="-mx-2.5 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto px-2.5 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&>*]:shrink-0 [&>*]:whitespace-nowrap"
		>
			{#each prontas as id (id)}
				<button
					type="button"
					class="chip {lojasUsadas.includes(id) ? 'on' : ''}"
					aria-pressed={lojasUsadas.includes(id)}
					onclick={() => {
						const atual = lojasUsadas.includes(id)
							? lojasUsadas.filter((x) => x !== id)
							: [...lojasUsadas, id];
						c.lojas = atual.length ? atual : [id];
					}}
				>
					{nomePlataforma(id)}
				</button>
			{/each}
			<button
				type="button"
				class="chip {c.so_oficiais ? 'on' : ''}"
				onclick={() => (c.so_oficiais = !c.so_oficiais)}
			>
				Loja oficial
			</button>
			{#if comShopee}<button
					type="button"
					class="chip {c.termina_hoje ? 'on' : ''}"
					onclick={() => (c.termina_hoje = !c.termina_hoje)}
				>
					⏳ Termina hoje
				</button>{/if}
			{#if comML}<button
					type="button"
					class="chip {c.frete_gratis ? 'on' : ''}"
					title="Só no Mercado Livre"
					onclick={() => (c.frete_gratis = !c.frete_gratis)}
				>
					Frete grátis
				</button>{/if}
			<button
				type="button"
				class="chip {c.so_novos ? 'on' : ''}"
				title="Esconder o que já está na minha base"
				onclick={() => (c.so_novos = !c.so_novos)}
			>
				Fora da minha base
			</button>
			<button
				type="button"
				class="chip {filtrosAbertos ? 'on' : ''}"
				aria-expanded={filtrosAbertos}
				onclick={() => (filtrosAbertos = !filtrosAbertos)}
			>
				<Icon nome="filtro" size={13} /> Filtros{filtrosAtivos ? ` (${filtrosAtivos})` : ''}
			</button>
			{#if !prontas.length}<span class="text-[12.5px] text-fg-dim">
					Nenhuma loja configurada.
				</span>{/if}
		</div>

		{#if filtrosAbertos}
			<div
				class="grid grid-cols-2 gap-3 border-t border-line-soft pt-3 sm:grid-cols-4 lg:grid-cols-6"
			>
				<label class="col-span-2 block">
					<span class="field-label">Categoria da Shopee</span>
					<select class="input" bind:value={c.shopee_cat} disabled={!comShopee}>
						<option value="">Todas</option>
						{#each catsShopee as g (g.id)}
							<optgroup label={g.nome}>
								<option value={String(g.id)}>{g.nome} (tudo)</option>
								{#each g.sub as s (s.id)}<option value={String(s.id)}>{s.nome}</option>{/each}
							</optgroup>
						{/each}
					</select>
				</label>
				<label class="block">
					<span class="field-label">Ordem na loja</span>
					<select class="input" bind:value={c.ordem}>
						<option value="relevancia">Relevância</option>
						<option value="mais_vendidos">Mais vendidos</option>
						<option value="maior_comissao">Maior comissão</option>
						<option value="menor_preco">Menor preço</option>
					</select>
				</label>
				<label class="block">
					<span class="field-label">Profundidade</span>
					<select class="input" bind:value={c.paginas}>
						<option value={1}>Rápida (~50)</option>
						<option value={3}>Normal (~150)</option>
						<option value={6}>Ampla (~300)</option>
						<option value={10}>Máxima (~500)</option>
					</select>
				</label>
				<label class="block">
					<span class="field-label">Preço de (R$)</span>
					<input class="input" type="number" min="0" step="1" bind:value={c.preco_min} />
				</label>
				<label class="block">
					<span class="field-label">Preço até (R$)</span>
					<input class="input" type="number" min="0" step="1" bind:value={c.preco_max} />
				</label>
				<label class="block">
					<span class="field-label">Desconto mín. %</span>
					<input class="input" type="number" min="0" max="99" bind:value={c.desconto_min} />
				</label>
				<label class="block">
					<span class="field-label">Comissão mín. %</span>
					<input
						class="input"
						type="number"
						min="0"
						max="99"
						step="0.5"
						bind:value={c.comissao_min}
						disabled={!comShopee}
					/>
				</label>
				<label class="block">
					<span class="field-label">Comissão mín. R$</span>
					<input
						class="input"
						type="number"
						min="0"
						step="0.5"
						bind:value={c.comissao_valor_min}
						disabled={!comShopee}
					/>
				</label>
				<label class="block">
					<span class="field-label">Vendas mín.</span>
					<input
						class="input"
						type="number"
						min="0"
						step="10"
						bind:value={c.vendas_min}
						disabled={!comShopee}
					/>
				</label>
				<label class="block">
					<span class="field-label">Nota mín.</span>
					<input
						class="input"
						type="number"
						min="0"
						max="5"
						step="0.1"
						bind:value={c.nota_min}
						disabled={!comShopee}
					/>
				</label>
				<label class="block">
					<span class="field-label">Sem as palavras</span>
					<input class="input" bind:value={c.excluir} placeholder="capa, suporte" />
				</label>
				<div class="col-span-2 flex items-end gap-2 sm:col-span-4 lg:col-span-6">
					{#if comML || comAmazon}<p class="flex-1 text-[11.5px] text-fg-dim">
							{comML && comAmazon
								? 'Mercado Livre e Amazon não informam comissão nem vendas (os produtos deles passam nesses filtros).'
								: comAmazon
									? 'A Amazon não informa comissão nem vendas (os produtos dela passam nesses filtros); 10 por página.'
									: 'O Mercado Livre não informa comissão, vendas nem nota (os produtos dele passam nesses filtros) e vai até ~60 produtos.'}
						</p>{:else}<span class="flex-1"></span>{/if}
					<button type="button" class="btn btn-ghost btn-sm shrink-0" onclick={limpar}>
						Limpar filtros
					</button>
				</div>
			</div>
		{/if}
	</form>

	{#if pesquisando && !resultado}
		<Carregando linhas={8} texto="Consultando as lojas… pode levar alguns segundos." />
	{:else if !resultado}
		<div class="card">
			<EmptyState
				icon="pesquisa"
				title="Monte as condições e pesquise"
				text="Os produtos encontrados aparecem aqui. Nada entra na sua base até você marcar e importar."
			/>
		</div>
	{:else}
		<div class="card overflow-hidden {pesquisando ? 'opacity-60' : ''}">
			<div class="flex flex-wrap items-center gap-2 border-b border-line-soft px-3 py-2.5">
				<div class="min-w-0 flex-1 text-[12.5px] text-fg-dim">
					<strong class="text-fg">{resultado.total}</strong> produto(s) nas condições, de {resultado.analisadas}
					analisados
					{#each Object.entries(resultado.lojas) as [id, l] (id)}
						<span class="whitespace-nowrap">
							· {nomePlataforma(id)}: {(l as any).encontradas}{#if (l as any).erro}
								<span class="text-red" title={(l as any).erro}>(falhou)</span>{/if}
						</span>
					{/each}
					{#if resultado.total >= resultado.limite}
						· mostrando os primeiros {resultado.limite}: refine as condições{/if}
					{#if resultado.categoria_por_nome}
						· a Shopee não aceitou o filtro de categoria; buscado pelo nome{/if}
				</div>
				<div class="flex w-full gap-2 sm:w-auto">
					<input
						class="input min-w-0 flex-1 py-1.5 text-[13px] sm:w-56 sm:flex-none"
						placeholder="Refinar nos resultados"
						bind:value={refinar}
						oninput={() => (pagina = 1)}
					/>
					<button
						class="btn btn-ghost btn-sm shrink-0"
						onclick={exportarCsv}
						disabled={!linhas.length}
						title="Baixar a tabela em CSV (abre no Excel)"
					>
						<Icon nome="baixar" size={14} /> CSV
					</button>
				</div>
				{#if linhas.length}
					<div class="flex w-full items-center gap-2 lg:hidden">
						<label class="flex shrink-0 items-center gap-2 text-[12.5px] font-semibold">
							<input
								type="checkbox"
								checked={todasMarcadas}
								indeterminate={algumaMarcada && !todasMarcadas}
								onchange={marcarTodas}
							/>
							Marcar todos ({linhas.length})
						</label>
						<select
							class="input ml-auto w-auto min-w-0 py-1.5 text-[12.5px]"
							aria-label="Ordenar resultados"
							value={ordemCelular}
							onchange={(ev) => mudarOrdemCelular((ev.currentTarget as HTMLSelectElement).value)}
						>
							<option value="">Ordem da loja</option>
							<option value="preco:asc">Menor preço</option>
							<option value="desconto:desc">Maior desconto</option>
							<option value="comissao_valor:desc">Maior comissão (R$)</option>
							<option value="comissao_taxa:desc">Maior comissão (%)</option>
							<option value="vendas:desc">Mais vendidos</option>
							<option value="avaliacao:desc">Melhor nota</option>
						</select>
					</div>
				{/if}
			</div>
			{#if !linhas.length}
				<EmptyState
					icon="search"
					title="Nenhum produto"
					text="Afrouxe as condições (desconto, comissão, faixa de preço) ou aumente a profundidade."
				/>
			{:else}
				<ul class="divide-y divide-[var(--border-soft)] lg:hidden">
					{#each visiveis as o (chave(o))}
						{@const marcado = marcados.includes(chave(o))}
						<li class="p-3 {marcado ? 'bg-accent-soft' : ''}">
							<div class="flex gap-3">
								<label class="relative shrink-0">
									<Thumb src={o.imagem_url} class="h-20 w-20 rounded-xl object-cover" />
									<input
										type="checkbox"
										class="absolute top-1.5 left-1.5 h-4 w-4"
										aria-label="Marcar {o.titulo}"
										checked={marcado}
										onchange={() => alternar(o)}
									/>
								</label>
								<div class="min-w-0 flex-1">
									<a
										href={o.link_produto}
										target="_blank"
										rel="noopener"
										class="line-clamp-2 text-[13px] leading-snug font-semibold"
									>
										{o.titulo}
									</a>
									<div class="mt-1 flex flex-wrap items-baseline gap-x-1.5">
										{#if o.preco_de > o.preco}<span class="text-[11.5px] text-fg-dim line-through">
												{brl(o.preco_de)}
											</span>{/if}
										<span class="num text-[15px] font-bold">{brl(o.preco)}</span>
										{#if o.desconto}<span
												class="chip"
												style="cursor:default; padding: 1px 7px; font-size: 11px; background: var(--teal-soft); color: var(--teal-text); border-color: transparent"
											>
												-{Math.round(o.desconto)}%
											</span>{/if}
									</div>
									<div class="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-fg-dim">
										<PlataformaBadge id={o.plataforma} curto />
										<span class="truncate">
											{o.loja ||
												nomePlataforma(
													o.plataforma
												)}{#if o.vendas !== null && o.vendas !== undefined}
												· {Number(o.vendas).toLocaleString('pt-BR')} vendidos{/if}{#if o.avaliacao}
												· ★ {Number(o.avaliacao).toFixed(1)}{/if}{#if o.frete_gratis}
												· frete grátis{/if}
										</span>
									</div>
									<div class="mt-0.5 flex flex-wrap gap-x-2 text-[11.5px]">
										{#if o.comissao_taxa !== null && o.comissao_taxa !== undefined}<span
												class="text-accent"
											>
												comissão {o.comissao_taxa}%{#if o.comissao_valor}
													({brl(o.comissao_valor)}){/if}
											</span>{/if}
										{#if o.loja_oficial}<span class="font-semibold text-blue">
												Loja oficial
											</span>{/if}
									</div>
								</div>
							</div>
							<div class="mt-2 flex items-center gap-2">
								<select
									class="input min-w-0 flex-1 py-1.5 text-[12.5px]"
									aria-label="Categoria"
									bind:value={o.categoria}
								>
									<option value="">Sem categoria</option>
									{#each categorias as k (k.id)}<option value={k.id}>{k.nome}</option>{/each}
								</select>
								<span
									class="shrink-0 text-[11.5px] {o.ja_existe && o.ja_existe !== 'descartada'
										? 'font-semibold text-blue'
										: 'text-fg-dim'}"
								>
									{o.ja_existe ? STATUS[o.ja_existe] || 'Na base' : 'Fora da base'}
								</span>
							</div>
						</li>
					{/each}
				</ul>
				<div class="hidden overflow-x-auto lg:block">
					<table class="tabela w-full min-w-[860px] text-[12.5px]">
						<thead>
							<tr>
								<th class="w-9">
									<input
										type="checkbox"
										aria-label="Marcar todos os resultados"
										title="Marcar todos os {linhas.length} resultados (todas as páginas)"
										checked={todasMarcadas}
										indeterminate={algumaMarcada && !todasMarcadas}
										onchange={marcarTodas}
									/>
								</th>
								{#each COLUNAS as [k, rotulo, texto] (k)}
									<th class={texto ? 'text-left' : 'text-right'}>
										<button class="ordenar" onclick={() => ordenarPor(k, texto)}>
											{rotulo}{col === k ? (asc ? ' ↑' : ' ↓') : ''}
										</button>
									</th>
								{/each}
								<th class="text-left">Categoria</th>
								<th class="text-left">Situação</th>
							</tr>
						</thead>
						<tbody>
							{#each visiveis as o (chave(o))}
								{@const marcado = marcados.includes(chave(o))}
								<tr class={marcado ? 'marcada' : ''}>
									<td>
										<input
											type="checkbox"
											aria-label="Marcar {o.titulo}"
											checked={marcado}
											onchange={() => alternar(o)}
										/>
									</td>
									<td>
										<div class="flex min-w-0 items-center gap-2.5">
											<Thumb
												src={o.imagem_url}
												class="h-10 w-10 shrink-0 rounded-md object-cover"
											/>
											<div class="min-w-0">
												<a
													href={o.link_produto}
													target="_blank"
													rel="noopener"
													class="line-clamp-2 leading-snug font-semibold hover:underline"
													title={o.titulo}
												>
													{o.titulo}
												</a>
												<div class="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-fg-dim">
													<PlataformaBadge id={o.plataforma} curto />
													<span class="truncate">{o.loja || ''}</span>
													{#if o.loja_oficial}<span class="font-semibold text-blue">
															Oficial
														</span>{/if}
													{#if o.frete_gratis}<span class="text-teal-text">Frete grátis</span>{/if}
												</div>
											</div>
										</div>
									</td>
									<td class="text-right whitespace-nowrap">
										{#if o.preco_de > o.preco}<div class="text-[11px] text-fg-dim line-through">
												{brl(o.preco_de)}
											</div>{/if}
										<span class="num font-bold">{brl(o.preco)}</span>
									</td>
									<td class="num text-right">
										{#if o.desconto}<span class="font-semibold text-teal-text">
												{Math.round(o.desconto)}%
											</span>{:else}<span class="text-fg-faint">—</span>{/if}
									</td>
									<td class="num text-right whitespace-nowrap">
										{#if o.comissao_taxa !== null && o.comissao_taxa !== undefined}
											<div>{o.comissao_taxa}%</div>
											{#if o.comissao_valor}<div class="text-[11px] text-accent">
													{brl(o.comissao_valor)}
												</div>{/if}
										{:else}<span class="text-fg-faint">—</span>{/if}
									</td>
									<td class="num text-right">
										{o.vendas !== null && o.vendas !== undefined
											? Number(o.vendas).toLocaleString('pt-BR')
											: '—'}
									</td>
									<td class="num text-right">
										{o.avaliacao ? Number(o.avaliacao).toFixed(1) : '—'}
									</td>
									<td>
										<select
											class="input max-w-40 py-1 text-[12px]"
											aria-label="Categoria"
											bind:value={o.categoria}
										>
											<option value="">Sem categoria</option>
											{#each categorias as k (k.id)}<option value={k.id}>{k.nome}</option>{/each}
										</select>
									</td>
									<td class="whitespace-nowrap">
										{#if o.ja_existe}<span
												class="text-[11.5px] {o.ja_existe === 'descartada'
													? 'text-fg-dim'
													: 'font-semibold text-blue'}"
											>
												{STATUS[o.ja_existe] || 'Na base'}
											</span>{:else}<span class="text-[11.5px] text-fg-dim">Fora da base</span>{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="px-3 pb-3">
					<Paginacao
						{pagina}
						total={linhas.length}
						porPagina={POR_PAGINA}
						onmudar={(p) => (pagina = p)}
					/>
				</div>
			{/if}
		</div>
	{/if}
{/if}

{#if marcados.length}
	<div class="h-16 lg:hidden" aria-hidden="true"></div>
	<div class="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-64">
		<div
			class="card flex w-full max-w-full items-center gap-2 px-3 py-2.5 shadow-2xl sm:w-auto"
			style="background: var(--surface)"
		>
			<span class="text-[13px] font-semibold whitespace-nowrap">
				{marcados.length}<span class="hidden sm:inline">&nbsp;marcado(s)</span><span
					class="sm:hidden"
				>
					&nbsp;selec.
				</span>
			</span>
			<button class="btn btn-ghost btn-sm" onclick={() => (marcados = [])}>Limpar</button>
			<span class="flex-1 sm:hidden"></span>
			<select
				class="input hidden w-auto py-1.5 text-[12.5px] sm:block"
				aria-label="Categoria ao importar"
				bind:value={catGeral}
			>
				<option value="">Categoria: a de cada produto</option>
				{#each categorias as k (k.id)}<option value={k.id}>Todos em: {k.nome}</option>{/each}
			</select>
			<button class="btn btn-ghost btn-sm" disabled={importando} onclick={() => importar(false)}>
				{importando && !agendarAberto ? 'Importando…' : 'Importar'}
			</button>
			<button
				class="btn btn-sm"
				disabled={importando}
				onclick={() => {
					horario = paraInputLocal(new Date(Date.now() + 10 * 60000).toISOString());
					agendarAberto = true;
				}}
			>
				<Icon nome="canal" size={14} />
				<span class="hidden sm:inline">Importar e agendar</span><span class="sm:hidden">
					Agendar
				</span>
			</button>
		</div>
	</div>
{/if}

<Modal
	bind:open={agendarAberto}
	title={`Importar e agendar ${marcados.length} produto(s)`}
	subtitle="Cada um vai para o canal da sua categoria"
	size="sm"
>
	<div class="space-y-2">
		<label class="flex items-start gap-2 text-[13.5px]">
			<input type="radio" class="mt-1" value="proximo" bind:group={quando} /> Próximo horário livre de
			cada canal
		</label>
		<label class="flex items-start gap-2 text-[13.5px]">
			<input type="radio" class="mt-1" value="horario" bind:group={quando} />
			<span>
				A partir de um horário <span class="block text-[12px] text-fg-dim">
					Automáticas que estavam nesse período vão para depois.
				</span>
			</span>
		</label>
		{#if quando === 'horario'}<input
				class="input"
				type="datetime-local"
				bind:value={horario}
			/>{/if}
		<label class="block pt-1">
			<span class="field-label">Categoria</span>
			<select class="input" bind:value={catGeral}>
				<option value="">A de cada produto</option>
				{#each categorias as k (k.id)}<option value={k.id}>Todos em: {k.nome}</option>{/each}
			</select>
		</label>
		{#if semCategoria}
			<p class="rounded-lg bg-yellow-soft px-3 py-2 text-[12.5px] text-yellow">
				Há produtos marcados sem categoria: eles entram na base, mas não são agendados. Escolha uma
				categoria em cada produto ou “Todos em…” acima.
			</p>
		{/if}
		{#if marcados.length > MAX_AGENDAR}
			<p class="text-[12.5px] text-red">
				Para agendar, no máximo {MAX_AGENDAR} por vez — desmarque {marcados.length - MAX_AGENDAR}.
			</p>
		{/if}
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (agendarAberto = false)}>Cancelar</button>
		<button
			class="btn"
			disabled={importando || marcados.length > MAX_AGENDAR || (quando === 'horario' && !horario)}
			onclick={() => importar(true)}
		>
			{importando ? 'Agendando…' : 'Importar e agendar'}
		</button>
	{/snippet}
</Modal>

<style>
	.tabela th {
		position: sticky;
		top: 0;
		background: var(--surface-2);
		padding: 8px 10px;
		font-size: 11.5px;
		font-weight: 600;
		color: var(--text-dim);
		text-transform: uppercase;
		letter-spacing: 0.03em;
		border-bottom: 1px solid var(--border-soft);
		white-space: nowrap;
	}
	.tabela td {
		padding: 8px 10px;
		border-bottom: 1px solid var(--border-soft);
		vertical-align: middle;
	}
	.tabela tbody tr:hover {
		background: var(--surface-2);
	}
	.tabela tr.marcada {
		background: var(--accent-soft);
	}
	.ordenar {
		font: inherit;
		color: inherit;
		text-transform: inherit;
		letter-spacing: inherit;
		cursor: pointer;
	}
	.ordenar:hover {
		color: var(--text);
	}
	.tabela tbody tr:last-child td {
		border-bottom: none;
	}
</style>
