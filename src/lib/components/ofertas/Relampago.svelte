<script lang="ts">
	import { decidirLimite } from '$lib/limite.svelte';
	import Carregando from '$lib/components/ui/Carregando.svelte';
	import { onMount, onDestroy } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { podeEditar, variasLojas } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { brl, erroMsg, paraInputLocal } from '$lib/format';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/**
	 * Relâmpago: explora ofertas da Shopee com filtros no estilo da tela de
	 * Oferta Relâmpago do app (desconto, faixa de preço, categoria, termina hoje…)
	 * sem gravar nada; a equipe escolhe e importa/agenda só o que quiser.
	 */
	let categorias = $state<any[]>([]);
	let catsShopee = $state<any[]>([]);
	let f = $state({
		palavra: '',
		categoria: '',
		shopee_cat: '',
		desconto_min: 30,
		preco_min: '' as any,
		preco_max: '' as any,
		comissao_min: 0,
		nota_min: 0,
		so_oficiais: false,
		termina_hoje: false,
		ordem: 'maior_desconto'
	});
	let filtrosAbertos = $state(false);
	let resultado = $state<any>(null);
	let buscando = $state(false);
	let marcados = $state<string[]>([]);
	let importando = $state(false);
	let agora = $state(Date.now());
	let relogio: ReturnType<typeof setInterval>;

	let loteAberto = $state(false);
	let loteHorario = $state('');
	let loteQuando = $state<'proximo' | 'horario'>('proximo');

	const DESCONTOS = [0, 30, 50, 70];
	const FAIXAS: [string, number | '', number | ''][] = [
		['Todos', '', ''],
		['Até R$ 50', '', 50],
		['R$ 50–150', 50, 150],
		['R$ 150–500', 150, 500],
		['Acima de R$ 500', 500, '']
	];

	onMount(async () => {
		categorias = await pb
			.collection('categorias')
			.getFullList({ sort: 'nome', filter: 'ativa = true' });
		api('shopee/categorias')
			.then((c) => (catsShopee = c))
			.catch(() => {});
		relogio = setInterval(() => (agora = Date.now()), 30000);
		buscar();
	});
	onDestroy(() => clearInterval(relogio));

	// cada busca tem um número: resposta de um filtro anterior que chega depois é descartada
	let seq = 0;
	async function buscar() {
		const meu = ++seq;
		buscando = true;
		marcados = [];
		try {
			const r = await api('shopee/explorar', { ...f, paginas: 3 });
			if (meu === seq) resultado = r;
		} catch (e) {
			if (meu === seq) toast(erroMsg(e), 'error');
		} finally {
			if (meu === seq) buscando = false;
		}
	}

	// fim real da promoção (a Shopee manda 01/01/3000 para item sem prazo)
	const temFim = (ms: number) => ms > agora && ms < agora + 365 * 86400000;
	const hora = (ms: number) =>
		new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
	const dia = (ms: number) =>
		new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

	/** "acaba em 3h05 · às 21:15": quanto falta e o horário em que a promoção termina. */
	function terminaEm(ms: number): string {
		const min = Math.round((ms - agora) / 60000);
		if (min <= 0) return 'encerrando agora';
		const hoje = dia(ms) === dia(agora);
		const quando = hoje ? `às ${hora(ms)}` : `${dia(ms)} às ${hora(ms)}`;
		if (min < 60) return `acaba em ${min} min · ${quando}`;
		if (min < 48 * 60) {
			const h = Math.floor(min / 60);
			return `acaba em ${h}h${String(min % 60).padStart(2, '0')} · ${quando}`;
		}
		return `acaba em ${Math.round(min / 1440)} dias · ${quando}`;
	}

	function itensMarcados() {
		return (resultado?.ofertas || [])
			.filter((o: any) => marcados.includes(o.item_id))
			.map((o: any) => ({ item_id: o.item_id, shop_id: o.shop_id, categoria: o.categoria }));
	}

	async function importar(agendar: boolean) {
		importando = true;
		try {
			const r = await api('shopee/importar-itens', { itens: itensMarcados() });
			for (const a of r.avisos || []) toast(a, 'warning', 6000);
			if (!agendar) {
				toast(`${r.ids.length} oferta(s) importada(s) — estão em Ofertas.`, 'success');
			} else if (r.ids.length) {
				const corpo = {
					ofertas: r.ids,
					a_partir_de:
						loteQuando === 'horario' && loteHorario ? new Date(loteHorario).toISOString() : ''
				};
				let l = await api('posts/agendar-lote', corpo);
				if (l.confirmar_limite) {
					// importadas ficam em Ofertas mesmo se a pessoa cancelar aqui
					const d = await decidirLimite(l.confirmar_limite);
					if (!d) {
						toast(
							`${r.ids.length} oferta(s) importada(s) — estão em Ofertas, sem agendar.`,
							'info'
						);
						loteAberto = false;
						return;
					}
					l = await api('posts/agendar-lote', { ...corpo, limite: d });
				}
				toast(
					`${l.criados} post(s) na programação${l.empurrados ? ` (${l.empurrados} automático(s) foram para depois)` : ''}.`,
					'success'
				);
				for (const a of (l.avisos || []).slice(0, 4)) toast(a, 'warning', 7000);
			}
			loteAberto = false;
			await buscar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			importando = false;
		}
	}
</script>

<section class="card mb-4 space-y-3 p-3 sm:p-4">
	<form
		class="flex gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			buscar();
		}}
	>
		<input
			class="input flex-1"
			bind:value={f.palavra}
			placeholder="O que procurar? (vazio = destaques ou palavras da categoria)"
		/>
		<select
			class="input w-auto max-w-[45%] shrink sm:max-w-[16rem]"
			aria-label="Categoria da Shopee"
			title="Puxa direto da Shopee só produtos desta categoria"
			bind:value={f.shopee_cat}
			onchange={() => buscar()}
		>
			<option value="">Categoria da Shopee: todas</option>
			{#each catsShopee as c (c.id)}
				<optgroup label={c.nome}>
					<option value={String(c.id)}>{c.nome} (tudo)</option>
					{#each c.sub as s (s.id)}
						<option value={String(s.id)}>{s.nome}</option>
					{/each}
				</optgroup>
			{/each}
		</select>
		<button class="btn shrink-0" disabled={buscando}><Icon nome="search" size={15} /></button>
	</form>
	<div
		class="-mx-3 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0 [&>*]:shrink-0 [&>*]:whitespace-nowrap"
	>
		<button
			class="chip {f.categoria === '' ? 'on' : ''}"
			onclick={() => {
				f.categoria = '';
				buscar();
			}}
		>
			Todas
		</button>
		{#each categorias as c (c.id)}
			<button
				class="chip {f.categoria === c.id ? 'on' : ''}"
				onclick={() => {
					f.categoria = c.id;
					buscar();
				}}
			>
				<span class="h-2 w-2 rounded-full" style="background: {c.cor || 'var(--accent)'}"
				></span>{c.nome}
			</button>
		{/each}
	</div>
	<div
		class="-mx-3 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0 [&>*]:shrink-0 [&>*]:whitespace-nowrap"
	>
		{#each DESCONTOS as d (d)}
			<button
				class="chip {f.desconto_min === d ? 'on' : ''}"
				onclick={() => {
					f.desconto_min = d;
					buscar();
				}}
			>
				{d ? `${d}%+ OFF` : 'Qualquer desconto'}
			</button>
		{/each}
		<button
			class="chip {f.termina_hoje ? 'on' : ''}"
			onclick={() => {
				f.termina_hoje = !f.termina_hoje;
				buscar();
			}}
		>
			<Icon nome="ampulheta" size={14} /> Termina hoje
		</button>
		<button
			class="chip {f.so_oficiais ? 'on' : ''}"
			onclick={() => {
				f.so_oficiais = !f.so_oficiais;
				buscar();
			}}
		>
			Loja oficial
		</button>
		<button
			class="chip {filtrosAbertos ? 'on' : ''}"
			onclick={() => (filtrosAbertos = !filtrosAbertos)}
		>
			<Icon nome="filtro" size={13} /> Mais filtros
		</button>
	</div>
	{#if filtrosAbertos}
		<div class="grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-4">
			<div class="sm:col-span-4">
				<span class="field-label">Faixa de preço</span>
				<div class="flex flex-wrap gap-1.5">
					{#each FAIXAS as [rotulo, min, max] (rotulo)}
						<button
							class="chip {f.preco_min === min && f.preco_max === max ? 'on' : ''}"
							onclick={() => {
								f.preco_min = min;
								f.preco_max = max;
								buscar();
							}}
						>
							{rotulo}
						</button>
					{/each}
				</div>
			</div>
			<label class="block">
				<span class="field-label">Comissão mín. (%)</span><input
					class="input"
					type="number"
					min="0"
					max="99"
					step="0.5"
					bind:value={f.comissao_min}
					onchange={buscar}
				/>
			</label>
			<label class="block">
				<span class="field-label">Nota mín.</span><input
					class="input"
					type="number"
					min="0"
					max="5"
					step="0.1"
					bind:value={f.nota_min}
					onchange={buscar}
				/>
			</label>
			<label class="block sm:col-span-2">
				<span class="field-label">Ordenar por</span>
				<select class="input" bind:value={f.ordem} onchange={buscar}>
					<option value="maior_desconto">Maior desconto</option>
					<option value="mais_vendidos">Mais vendidos</option>
					<option value="maior_comissao">Maior comissão (R$)</option>
					<option value="menor_preco">Menor preço</option>
					<option value="termina_logo">Termina primeiro</option>
				</select>
			</label>
		</div>
	{/if}
</section>

{#if buscando && !resultado}
	<Carregando linhas={6} tipo="cards" texto="Buscando ofertas na Shopee…" />
{:else if resultado && !resultado.ofertas.length}
	<div class="card">
		<EmptyState
			icon="raio"
			title="Nenhuma oferta com esses filtros"
			text={`${resultado.analisadas} analisadas. Tente um desconto menor ou outra categoria.`}
		/>
	</div>
{:else if resultado}
	<p class="mb-2 text-[12.5px] text-fg-dim">
		{resultado.total} oferta(s) de {resultado.analisadas} analisadas{#if resultado.categoria_shopee}
			{' · '}categoria da Shopee:
			<strong class="text-fg">
				{resultado.categoria_shopee}
			</strong>{#if resultado.categoria_por_nome}
				(a Shopee não aceitou o filtro direto; buscado pelo nome da categoria){/if}{/if}{buscando
			? ' · atualizando…'
			: ''}
	</p>
	{#if buscando}<div class="mb-2"><Carregando texto="Atualizando ofertas…" /></div>{/if}
	<div
		class="grid grid-cols-2 gap-3 transition-opacity sm:grid-cols-3 lg:grid-cols-4 {buscando
			? 'pointer-events-none opacity-50'
			: ''}"
	>
		{#each resultado.ofertas as o (o.item_id)}
			<label
				class="card relative flex cursor-pointer flex-col overflow-hidden {marcados.includes(
					o.item_id
				)
					? 'border-accent'
					: ''}"
			>
				<input
					type="checkbox"
					class="absolute top-2 left-2 z-10 h-4 w-4"
					value={o.item_id}
					bind:group={marcados}
					disabled={!podeEditar()}
				/>
				<div class="relative">
					<Thumb src={o.imagem_url} class="aspect-square w-full object-cover" />
					{#if o.desconto > 0}<span
							class="absolute top-2 right-2 rounded-md px-1.5 py-0.5 text-[12px] font-bold text-white"
							style="background: #ee4d2d"
						>
							-{Math.round(o.desconto)}%
						</span>{/if}
					{#if temFim(o.oferta_fim)}<span
							class="absolute inset-x-0 bottom-0 truncate px-2 py-1 text-[11px] font-semibold text-white {o.oferta_fim -
								agora <
							2 * 3600000
								? 'bg-red/85'
								: 'bg-black/60'}"
							title="A promoção termina em {dia(o.oferta_fim)} às {hora(
								o.oferta_fim
							)}. Depois disso o preço volta ao normal — agende antes."
						>
							<Icon nome="ampulheta" size={12} class="inline" />
							{terminaEm(o.oferta_fim)}
						</span>{/if}
				</div>
				<div class="flex flex-1 flex-col p-2.5">
					<h3 class="line-clamp-2 text-[12.5px] leading-snug font-semibold">{o.titulo}</h3>
					<div class="mt-auto pt-1.5">
						{#if o.preco_de > o.preco}<div class="text-[11px] text-fg-dim line-through">
								{brl(o.preco_de)}
							</div>{/if}
						<div class="num text-[15px] font-bold" style="color: #ee4d2d">{brl(o.preco)}</div>
						<div class="mt-0.5 truncate text-[11px] text-fg-dim">
							{Number(o.vendas || 0).toLocaleString('pt-BR')} vendidos{#if o.avaliacao}
								{' · '}★ {Number(o.avaliacao).toFixed(1)}{/if}
						</div>
						<div class="truncate text-[11px] text-accent">
							comissão {o.comissao_taxa}%{#if o.comissao_valor}
								{' · '}{brl(o.comissao_valor)}{/if}
						</div>
						<div class="mt-1 flex flex-wrap gap-1 text-[10.5px]">
							{#if o.categoria_nome}<span
									class="selo selo-borda block max-w-full truncate"
									title={o.categoria_nome}
								>
									{o.categoria_nome}
								</span>{/if}
							{#if o.loja_oficial}<span
									class="inline-flex items-center gap-0.5 font-semibold text-blue"
								>
									<Icon nome="oficial" size={11} />Oficial
								</span>{/if}
							{#if o.ja_existe}<span class="text-fg-dim">já em Ofertas</span>{/if}
						</div>
					</div>
				</div>
			</label>
		{/each}
	</div>
{/if}

{#if marcados.length}
	<!-- espaço para a barra flutuante não cobrir o fim da página -->
	<div class="h-24" aria-hidden="true"></div>
	<div class="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-64">
		<div
			class="card flex items-center gap-2 px-3 py-2.5 shadow-2xl"
			style="background: var(--surface)"
		>
			<span class="text-[13px] font-semibold whitespace-nowrap">{marcados.length} selec.</span>
			<button class="btn btn-ghost btn-sm" disabled={importando} onclick={() => importar(false)}>
				Só importar
			</button>
			<button
				class="btn btn-sm"
				disabled={importando}
				onclick={() => {
					loteHorario = paraInputLocal(new Date(Date.now() + 10 * 60000).toISOString());
					loteAberto = true;
				}}
			>
				<Icon nome="canal" size={14} /> Agendar
			</button>
		</div>
	</div>
{/if}

<Modal
	bind:open={loteAberto}
	title={`Agendar ${marcados.length} oferta(s)`}
	subtitle="Cada uma vai para o canal da sua categoria"
	size="sm"
>
	<div class="space-y-2">
		<label class="flex items-start gap-2 text-[13.5px]">
			<input type="radio" class="mt-1" value="proximo" bind:group={loteQuando} /> Próximo horário livre
			de cada canal
		</label>
		<label class="flex items-start gap-2 text-[13.5px]">
			<input type="radio" class="mt-1" value="horario" bind:group={loteQuando} />
			<span>
				A partir de um horário <span class="block text-[12px] text-fg-dim">
					Automáticas que estavam nesse período vão para depois.
				</span>
			</span>
		</label>
		{#if loteQuando === 'horario'}<input
				class="input"
				type="datetime-local"
				bind:value={loteHorario}
			/>{/if}
		<p class="field-hint">
			Ofertas sem categoria (ou categoria sem canal) são importadas mas não agendadas — o aviso diz
			quais.
		</p>
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (loteAberto = false)}>Cancelar</button>
		<button class="btn" disabled={importando} onclick={() => importar(true)}>
			{importando ? 'Agendando…' : 'Importar e agendar'}
		</button>
	{/snippet}
</Modal>
