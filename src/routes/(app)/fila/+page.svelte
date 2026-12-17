<script lang="ts">
	import { decidirLimite } from '$lib/limite.svelte';
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, podeEditar, ehDono, variasLojas } from '$lib/state.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';
	import FiltroPlataforma from '$lib/components/FiltroPlataforma.svelte';
	import { toast } from '$lib/services/toast';
	import { dataHoraBR, quando, erroMsg, paraInputLocal, deInputLocal, brl } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import { page } from '$app/state';
	import Field from '$lib/components/ui/Field.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Carregando from '$lib/components/ui/Carregando.svelte';
	import Paginacao from '$lib/components/ui/Paginacao.svelte';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Thumb from '$lib/components/Thumb.svelte';

	let posts = $state<any[]>([]);
	let grupos = $state<any[]>([]);
	let aba = $state('agendado');
	let grupo = $state('');
	let loja = $state('');
	let lojaAntes = '';
	$effect(() => {
		if (loja !== lojaAntes) {
			lojaAntes = loja;
			carregar();
		}
	});
	let carregando = $state(true);

	let editando = $state<any>(null);
	let editAberto = $state(false);
	let editTexto = $state('');
	let editData = $state('');

	// ---- seleção (vários posts de uma vez: reagendar ou cancelar)
	let sel = $state<string[]>([]);
	// abaixo de 1280px as colunas Cliques e Situação somem; o detalhe ocupa só as visíveis
	let largo = $state(true);
	const podeSelecionar = $derived(podeEditar() && (aba === 'agendado' || aba === 'erro'));
	const selecionavel = (p: any) => p.status === 'agendado' || p.status === 'erro';
	function alternarSel(id: string) {
		sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
	}
	function alternarDia(lista: any[]) {
		const ids = lista.filter(selecionavel).map((p) => p.id);
		const todos = ids.every((id) => sel.includes(id));
		sel = todos ? sel.filter((id) => !ids.includes(id)) : [...new Set([...sel, ...ids])];
	}
	let selecionandoTodos = $state(false);
	/** Todos os posts do filtro atual (não só os desta página). */
	async function selecionarTodos() {
		selecionandoTodos = true;
		try {
			const r = await consulta(1, 500);
			sel = r.items.filter(selecionavel).map((p: any) => p.id);
			if (r.totalItems > 500) toast('Selecionei os primeiros 500.', 'warning');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			selecionandoTodos = false;
		}
	}
	let reagendarAberto = $state(false);
	let reagendarModo = $state<'agora' | 'data'>('data');
	let reagendarData = $state('');
	let cancelarLoteAberto = $state(false);
	let motivoLote = $state('');
	let processandoLote = $state(false);
	function abrirReagendar() {
		const amanha = new Date();
		amanha.setDate(amanha.getDate() + 1);
		amanha.setHours(8, 0, 0, 0);
		reagendarData = paraInputLocal(amanha.toISOString());
		reagendarModo = 'data';
		reagendarAberto = true;
	}
	async function loteAcao(corpo: Record<string, unknown>) {
		processandoLote = true;
		try {
			const r = await api('posts/lote-acao', { ids: sel, ...corpo });
			const falhas = r.erros?.length ? ` ${r.erros.length} não deu: ${r.erros[0]}` : '';
			if (corpo.acao === 'reagendar')
				toast(
					`${r.feitos} post(s) reagendado(s)` +
						(r.primeiro ? `: de ${dataHoraBR(r.primeiro)} até ${dataHoraBR(r.ultimo)}.` : '.') +
						falhas,
					r.erros?.length ? 'warning' : 'success',
					8000
				);
			else
				toast(
					`${r.feitos} post(s) cancelado(s)` +
						(r.ofertas_de_volta
							? `; ${r.ofertas_de_volta} oferta(s) voltaram para a base (Novas).`
							: '.') +
						falhas,
					r.erros?.length ? 'warning' : 'success',
					8000
				);
			sel = [];
			reagendarAberto = false;
			cancelarLoteAberto = false;
			motivoLote = '';
			atualizarLista();
			carregarSituacao();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			processandoLote = false;
		}
	}

	let cancelando = $state<any>(null);
	let cancelarAberto = $state(false);
	let motivoCancelar = $state('');
	let situacao = $state<{
		atrasados: number;
		causa: string;
		motivo: string;
		limite?: number;
		enviados_hoje?: number;
		remarcados?: number;
		excedentes?: number;
		aquecendo?: boolean;
	} | null>(null);

	const NOMES_STATUS: Record<string, string> = {
		agendado: 'agendado',
		enviando: 'enviando',
		enviado: 'enviado',
		erro: 'com erro',
		cancelado: 'cancelado'
	};
	function horaCurta(s?: string) {
		return s ? dataHoraBR(s) : '';
	}
	function descreverEvento(ev: any) {
		const partes: string[] = [];
		if (ev.para && !ev.de)
			partes.push(`Criado como ${NOMES_STATUS[ev.para] || ev.para} para ${horaCurta(ev.horario)}`);
		else if (ev.para)
			partes.push(`${NOMES_STATUS[ev.de] || ev.de} → ${NOMES_STATUS[ev.para] || ev.para}`);
		if (ev.horario_antes)
			partes.push(`horário ${horaCurta(ev.horario_antes)} → ${horaCurta(ev.horario)}`);
		return partes.join(' · ') + (ev.nota ? ` — ${ev.nota}` : '');
	}
	/**
	 * Texto do aviso amarelo/vermelho do post. "Limite de N posts/dia ... remarcado"
	 * é gravado quando o post JÁ foi movido; o texto antigo dizia "para amanhã",
	 * que confunde no dia seguinte. Mostra de onde veio e que já está no horário novo.
	 */
	function avisoPost(p: any): string {
		const erro = String(p.erro || '');
		const lim = erro.match(/^Limite de (\d+) posts\/dia/);
		if (p.status !== 'agendado' || !lim) return erro;
		const evs = Array.isArray(p.eventos) ? p.eventos : [];
		const mov = [...evs].reverse().find((ev: any) => ev.horario_antes);
		const de = mov ? ` (estava para ${horaCurta(mov.horario_antes)})` : '';
		return `Já remarcado para este horário${de}: o número tinha atingido o limite de ${lim[1]} posts/dia. Se o limite do dia lotar de novo, ele é movido outra vez.`;
	}
	async function carregarSituacao() {
		try {
			situacao = await api('fila/situacao', undefined, 'GET');
		} catch {
			situacao = null;
		}
	}

	const ABAS = [
		['agendado', 'Agendados'],
		['enviado', 'Enviados'],
		['erro', 'Com erro'],
		['cancelado', 'Cancelados']
	];

	const POR_PAGINA = 30;

	// ---- filtros: período (agendado para / enviado em), categorias e grupo
	type Periodo = 'todos' | 'hoje' | 'amanha' | 'semana' | 'custom';
	const PERIODOS: [Periodo, string][] = [
		['todos', 'Qualquer data'],
		['hoje', 'Hoje'],
		['amanha', 'Amanhã'],
		['semana', 'Próximos 7 dias'],
		['custom', 'Personalizado']
	];
	let periodo = $state<Periodo>('todos');
	let de = $state(''); // datetime-local
	let ate = $state('');
	let cats = $state<string[]>([]);
	let categorias = $state<any[]>([]);

	function faixa(): [Date | null, Date | null] {
		const ini = new Date();
		ini.setHours(0, 0, 0, 0);
		const dia = 86400000;
		if (periodo === 'hoje') return [ini, new Date(ini.getTime() + dia)];
		if (periodo === 'amanha')
			return [new Date(ini.getTime() + dia), new Date(ini.getTime() + 2 * dia)];
		if (periodo === 'semana') return [ini, new Date(ini.getTime() + 7 * dia)];
		if (periodo === 'custom') return [de ? new Date(de) : null, ate ? new Date(ate) : null];
		return [null, null];
	}

	/** Filtros comuns às abas (o campo de data muda: enviados usam "enviado em"). */
	function filtrosExtra(abaAlvo: string): string[] {
		const f: string[] = [];
		if (grupo) f.push(pb.filter('grupo = {:g}', { g: grupo }));
		if (loja) f.push(pb.filter('oferta.plataforma = {:p}', { p: loja }));
		if (cats.length)
			// a categoria da oferta OU o canal da categoria: o post que está no
			// canal "Kids & Baby" aparece no filtro Kids mesmo se a oferta
			// estiver com outra categoria (ou nenhuma)
			f.push(
				'(' +
					cats
						.flatMap((c) => [
							pb.filter('oferta.categoria = {:c}', { c }),
							...(categorias.find((x) => x.id === c)?.destinos || []).map((g: string) =>
								pb.filter('grupo = {:g}', { g })
							)
						])
						.join(' || ') +
					')'
			);
		const campo = abaAlvo === 'enviado' ? 'enviado_em' : 'agendado_para';
		const [a, b] = faixa();
		const pbData = (d: Date) => d.toISOString().replace('T', ' ');
		if (a) f.push(`${campo} >= "${pbData(a)}"`);
		if (b) f.push(`${campo} < "${pbData(b)}"`);
		return f;
	}

	const filtrando = $derived(periodo !== 'todos' || cats.length > 0 || !!grupo || !!loja);
	function limparFiltros() {
		periodo = 'todos';
		de = '';
		ate = '';
		cats = [];
		grupo = '';
		lojaAntes = loja = '';
		carregar();
	}
	function alternarCat(id: string) {
		cats = cats.includes(id) ? cats.filter((c) => c !== id) : [...cats, id];
		carregar();
	}
	function escolherPeriodo(p: Periodo) {
		periodo = p;
		if (p === 'custom' && !de) {
			// sugestão: hoje, da próxima hora cheia até 1 h depois
			const h = new Date();
			h.setMinutes(0, 0, 0);
			h.setHours(h.getHours() + 1);
			de = paraInputLocal(h.toISOString());
			ate = paraInputLocal(new Date(h.getTime() + 3600000).toISOString());
		}
		carregar();
	}
	let total = $state(0);
	let pagina = $state(1);

	function consulta(pg: number, n: number) {
		const f = [pb.filter('status = {:s}', { s: aba }), ...filtrosExtra(aba)];
		if (aba === 'agendado') f[0] = "(status = 'agendado' || status = 'enviando')";
		return pb.collection('posts').getList(pg, n, {
			filter: f.join(' && '),
			sort:
				aba === 'agendado'
					? 'agendado_para,id'
					: aba === 'enviado'
						? '-enviado_em,id'
						: '-agendado_para,id',
			expand: 'oferta,grupo,criado_por,link' + (aba === 'cancelado' ? ',cancelado_por' : ''),
			// só o que a tela usa (a oferta inteira pesava ~3x mais)
			fields:
				'*,expand.oferta.id,expand.oferta.titulo,expand.oferta.imagem_url,expand.oferta.plataforma,' +
				'expand.grupo.id,expand.grupo.nome,expand.grupo.tipo,expand.criado_por.name,expand.criado_por.email,' +
				'expand.link.destino,expand.link.codigo,expand.link.cliques,expand.cancelado_por.name,expand.cancelado_por.email'
		});
	}

	// total de cada aba (com os filtros de grupo/loja), para nada parecer sumido
	let contagens = $state<Record<string, number>>({});
	let seqContar = 0;
	async function contar() {
		const meu = ++seqContar;
		const novo: Record<string, number> = {};
		await Promise.all(
			ABAS.map(async ([v]) => {
				const f = [
					v === 'agendado'
						? "(status = 'agendado' || status = 'enviando')"
						: pb.filter('status = {:s}', { s: v }),
					...filtrosExtra(v)
				];
				try {
					const r = await pb
						.collection('posts')
						.getList(1, 1, { filter: f.join(' && '), skipTotal: false, requestKey: null });
					novo[v] = r.totalItems;
				} catch {
					/* fica sem número */
				}
			})
		);
		if (meu === seqContar) contagens = novo;
	}

	/**
	 * Primeira página (pg = 1) ou a próxima ("Carregar mais").
	 * Cada chamada tem um número: resposta atrasada de uma aba anterior é
	 * descartada (antes ela podia sobrescrever a aba nova).
	 */
	let seq = 0;
	/** Aba/filtro novo (volta à página 1, mostra o esqueleto) ou outra página. */
	async function carregar(pg = 1, trocaDePagina = false) {
		const meu = ++seq;
		carregando = true;
		if (!trocaDePagina) {
			// troca de aba/filtro: limpa na hora e mostra o esqueleto
			sel = [];
			posts = [];
			total = 0;
			contar();
		}
		try {
			const r = await consulta(pg, POR_PAGINA);
			if (meu !== seq) return;
			// página que deixou de existir (ex.: posts saíram): volta para a última
			if (!r.items.length && pg > 1 && r.totalItems)
				return carregar(Math.ceil(r.totalItems / POR_PAGINA), true);
			posts = r.items;
			total = r.totalItems;
			pagina = pg;
			if (trocaDePagina) window.scrollTo({ top: 0, behavior: 'smooth' });
		} catch (e) {
			if (meu === seq) toast(erroMsg(e), 'error');
		} finally {
			if (meu === seq) carregando = false;
		}
	}

	/** Atualiza a página que está na tela, sem voltar ao topo. */
	let atualizando = false;
	async function atualizarLista() {
		if (atualizando || carregando) return;
		atualizando = true;
		const meu = seq;
		try {
			const r = await consulta(pagina, POR_PAGINA);
			if (meu !== seq) return; // usuário trocou de aba no meio
			if (!r.items.length && pagina > 1 && r.totalItems) {
				atualizando = false;
				return carregar(Math.ceil(r.totalItems / POR_PAGINA), true);
			}
			posts = r.items;
			total = r.totalItems;
			contar();
		} catch {
			/* sem rede: fica como está */
		} finally {
			atualizando = false;
		}
	}

	onMount(() => {
		const mq = matchMedia('(min-width: 1280px)');
		largo = mq.matches;
		const mudouLargura = () => (largo = mq.matches);
		mq.addEventListener('change', mudouLargura);
		const a = page.url.searchParams.get('aba');
		if (a && ABAS.some(([v]) => v === a)) aba = a;
		carregarSituacao();
		const relogio = setInterval(carregarSituacao, 60000);
		pb.collection('grupos')
			.getFullList({ sort: 'nome', filter: 'ativo = true', fields: 'id,nome' })
			.then((g) => (grupos = g));
		pb.collection('categorias')
			.getFullList({ sort: 'nome', fields: 'id,nome,cor,destinos' })
			.then((c) => (categorias = c));
		carregar();
		let t: ReturnType<typeof setTimeout>;
		pb.collection('posts').subscribe('*', () => {
			clearTimeout(t);
			t = setTimeout(atualizarLista, 600);
		});
		return () => {
			clearInterval(relogio);
			mq.removeEventListener('change', mudouLargura);
			pb.collection('posts').unsubscribe('*');
		};
	});

	// agrupa por dia
	const dias = $derived.by(() => {
		const mapa = new Map<string, any[]>();
		for (const p of posts) {
			const d = new Date(p.agendado_para.replace(' ', 'T'));
			const chave = d.toLocaleDateString('pt-BR', {
				weekday: 'long',
				day: '2-digit',
				month: '2-digit'
			});
			if (!mapa.has(chave)) mapa.set(chave, []);
			mapa.get(chave)!.push(p);
		}
		return [...mapa.entries()];
	});

	async function acao(p: any, a: string, extra: Record<string, unknown> = {}) {
		if (
			a === 'agora' &&
			p.status === 'erro' &&
			/O preço (subiu|mudou)/.test(p.erro || '') &&
			!extra.confirmado
		) {
			const ok = confirm(
				`${p.erro}\n\nEnviar mesmo assim com o preço atual? ` +
					(p.texto_base
						? 'O texto do post é atualizado com o preço novo.'
						: 'O texto foi editado à mão: confira o preço escrito nele antes.')
			);
			if (!ok) return;
			extra = { ...extra, confirmado: true };
		}
		try {
			const r = await api(`posts/${p.id}/acao`, { acao: a, ...extra });
			if (r?.confirmar_limite) {
				// "enviar agora" com o limite do dia cheio: a pessoa decide
				const d = await decidirLimite(r.confirmar_limite);
				if (!d) return;
				return acao(p, a, { ...extra, limite: d });
			}
			toast(
				{
					cancelar: r?.voltou_para_novas
						? 'Post cancelado. A oferta voltou para “Novas” (não tinha outro post).'
						: 'Post cancelado.',
					agora: r?.preco_aceito
						? `Vai sair no próximo minuto, com o preço atual (${brl(r.preco_aceito)}).`
						: 'Vai sair no próximo minuto.',
					reenviar: 'Reenvio na fila.',
					restaurar: `De volta à fila — sai ${dataHoraBR(r?.agendado_para)}.`,
					editar: 'Post atualizado.'
				}[a] || 'Feito.',
				'success'
			);
			atualizarLista();
			carregarSituacao();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	let reorganizando = $state(false);
	async function reorganizar() {
		reorganizando = true;
		try {
			const r = await api('fila/reorganizar', {});
			toast(
				r.movidos
					? `${r.movidos} post(s) foram para os dias em que cabem no limite.`
					: 'A fila já cabe no limite.',
				'success'
			);
			await carregar();
			carregarSituacao();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			reorganizando = false;
		}
	}

	function pedirCancelamento(p: any) {
		cancelando = p;
		motivoCancelar = '';
		cancelarAberto = true;
	}

	async function confirmarCancelamento() {
		await acao(cancelando, 'cancelar', { motivo: motivoCancelar });
		cancelarAberto = false;
	}

	function atrasado(p: any) {
		return (
			p.status === 'agendado' &&
			Date.now() - new Date(p.agendado_para.replace(' ', 'T')).getTime() > 10 * 60000
		);
	}

	function abrirEdicao(p: any) {
		editando = p;
		editTexto = p.texto;
		editData = paraInputLocal(p.agendado_para);
		editAberto = true;
	}

	async function salvarEdicao() {
		await acao(editando, 'editar', { texto: editTexto, agendado_para: deInputLocal(editData) });
		editAberto = false;
	}

	const linkBase = $derived(String(appState.config?.link_base || '').replace(/\/+$/, ''));
	function copiar(t: string) {
		navigator.clipboard.writeText(t).then(
			() => toast('Link copiado.', 'success'),
			() => toast('Não consegui copiar.', 'error')
		);
	}

	async function pausar(v: boolean) {
		try {
			appState.config = await pb
				.collection('configuracoes')
				.update(appState.config!.id, { envio_pausado: v });
			toast(v ? 'Envios pausados.' : 'Envios retomados.', 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	// linhas abertas (texto, links e linha do tempo)
	let abertos = $state<string[]>([]);
	const alternar = (id: string) =>
		(abertos = abertos.includes(id) ? abertos.filter((x) => x !== id) : [...abertos, id]);
</script>

<PageHeader title="Programação" subtitle="Fila de envio por grupo — atualiza sozinha">
	{#snippet actions()}
		{#if ehDono() && appState.config}
			{#if appState.config.envio_pausado}
				<button class="btn" onclick={() => pausar(false)}>
					<Icon nome="play" size={15} /> Retomar envios
				</button>
			{:else}
				<button class="btn btn-ghost" onclick={() => pausar(true)}>
					<Icon nome="pause" size={15} /> Pausar envios
				</button>
			{/if}
		{/if}
	{/snippet}
</PageHeader>

{#if appState.config?.envio_pausado}
	<p
		class="card mb-4 px-4 py-3 text-[13.5px]"
		style="border-color: rgba(var(--yellow-rgb), .4); color: var(--yellow)"
	>
		Envios pausados — nada sai até retomar.
	</p>
{/if}

{#if situacao?.atrasados && !appState.config?.envio_pausado}
	<p
		class="card mb-4 px-4 py-3 text-[13.5px]"
		style="border-color: rgba(var(--red-rgb), .4); color: var(--red)"
	>
		<strong>{situacao.atrasados} post(s) passaram do horário e ainda não saíram.</strong>
		{situacao.motivo ||
			'O envio segue a fila com uma pausa entre posts; se continuar assim, confira a tela WhatsApp.'}
		{#if situacao.causa === 'whatsapp'}<a href="/whatsapp" class="ml-1 underline">
				Abrir WhatsApp
			</a>{/if}
	</p>
{/if}

{#if situacao?.causa === 'limite' || situacao?.remarcados || situacao?.excedentes}
	<p
		class="card mb-4 px-4 py-3 text-[13.5px]"
		style="border-color: rgba(var(--yellow-rgb), .45); color: var(--yellow)"
	>
		{#if situacao.causa === 'limite'}<strong>{situacao.motivo}</strong>{/if}
		{#if situacao.remarcados}
			{situacao.remarcados} post(s) foram remarcados por causa do limite diário — continuam em Agendados,
			nos dias seguintes.
		{/if}
		{#if situacao.excedentes}
			<strong>
				{situacao.excedentes} post(s) estão em dias que já passaram do limite e não vão sair no horário
				mostrado.
			</strong>
		{/if}
		Hoje: {situacao.enviados_hoje ?? 0} de {situacao.limite || 'sem limite'} enviados{situacao.aquecendo
			? ' (aquecimento do número novo: o limite sobe a cada dia)'
			: ''}.
		{#if ehDono()}
			<span class="mt-2 flex flex-wrap gap-2">
				{#if situacao.excedentes}
					<button class="btn btn-sm" disabled={reorganizando} onclick={reorganizar}>
						{reorganizando ? 'Reorganizando…' : 'Reorganizar a fila pelos dias que cabem'}
					</button>
				{/if}
				<a href="/configuracoes?aba=envio" class="btn btn-ghost btn-sm">Ajustar limite</a>
			</span>
		{/if}
	</p>
{/if}

{#if variasLojas()}
	<div class="mb-2"><FiltroPlataforma bind:valor={loja} /></div>
{/if}
<div class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
	<div
		class="-mx-4 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0 [&>*]:shrink-0 [&>*]:whitespace-nowrap"
	>
		{#each ABAS as [v, l] (v)}
			<button
				class="chip {aba === v ? 'on' : ''}"
				onclick={() => {
					aba = v;
					carregar();
				}}
			>
				{l}{#if contagens[v] !== undefined}<span class="ml-1 opacity-70">{contagens[v]}</span>{/if}
			</button>
		{/each}
	</div>
	<select class="input sm:ml-auto sm:max-w-60" bind:value={grupo} onchange={() => carregar()}>
		<option value="">Todos os canais e grupos</option>
		{#each grupos as g (g.id)}<option value={g.id}>{g.nome}</option>{/each}
	</select>
</div>

<div class="card mb-4 space-y-2.5 px-4 py-3">
	<div class="flex flex-wrap items-center gap-1.5">
		<span class="mr-1 text-[12px] font-semibold text-fg-dim">
			{aba === 'enviado' ? 'Enviado em' : 'Quando'}
		</span>
		{#each PERIODOS as [v, l] (v)}
			<button class="chip {periodo === v ? 'on' : ''}" onclick={() => escolherPeriodo(v)}>
				{l}
			</button>
		{/each}
	</div>
	{#if periodo === 'custom'}
		<div class="flex flex-col gap-2 sm:flex-row sm:items-end">
			<label class="flex-1 text-[12px] text-fg-dim">
				De
				<input
					class="input mt-1"
					type="datetime-local"
					bind:value={de}
					onchange={() => carregar()}
				/>
			</label>
			<label class="flex-1 text-[12px] text-fg-dim">
				Até
				<input
					class="input mt-1"
					type="datetime-local"
					bind:value={ate}
					onchange={() => carregar()}
				/>
			</label>
		</div>
	{/if}
	{#if categorias.length}
		<div class="flex flex-wrap items-center gap-1.5">
			<span class="mr-1 text-[12px] font-semibold text-fg-dim">Categorias</span>
			{#each categorias as c (c.id)}
				<button
					class="chip {cats.includes(c.id) ? 'on' : ''}"
					onclick={() => alternarCat(c.id)}
					aria-pressed={cats.includes(c.id)}
				>
					<span
						class="inline-block h-2 w-2 rounded-full"
						style="background: {c.cor || 'var(--border)'}"
					></span>
					{c.nome}
				</button>
			{/each}
		</div>
	{/if}
	{#if filtrando}
		<div class="flex items-center gap-2 text-[12px] text-fg-dim">
			<span>Filtro ativo — as contagens das abas seguem o filtro.</span>
			<button class="btn btn-ghost btn-sm" onclick={limparFiltros}>Limpar filtros</button>
		</div>
	{/if}
</div>

{#if carregando && !posts.length}
	<Carregando linhas={6} />
{:else if !posts.length}
	<div class="card">
		<EmptyState
			icon="fila"
			title="Nada por aqui"
			text={aba === 'agendado' ? 'Agende ofertas na tela Ofertas.' : ''}
		/>
	</div>
{:else}
	{#if carregando}<div class="mb-2"><Carregando /></div>{/if}
	<div class="space-y-5 transition-opacity {carregando ? 'pointer-events-none opacity-50' : ''}">
		{#each dias as [dia, lista], i (dia)}
			<section>
				<h2 class="label-caps mb-2 capitalize">
					{dia} · {lista.length}{i === dias.length - 1 && pagina * POR_PAGINA < total
						? ' (continua na próxima página)'
						: ''}
				</h2>
				<div class="card overflow-hidden">
					<table class="tabela-m table sm:table-fixed">
						<thead>
							<tr>
								{#if podeSelecionar}
									{@const idsDia = lista.filter(selecionavel).map((p) => p.id)}
									<th class="w-10">
										<input
											type="checkbox"
											aria-label="Selecionar os posts deste dia"
											checked={idsDia.length > 0 && idsDia.every((id) => sel.includes(id))}
											onchange={() => alternarDia(lista)}
										/>
									</th>
								{/if}
								<th class="w-20">Horário</th>
								<th>Produto</th>
								<th class="w-36 xl:w-48">Canal</th>
								<th class="w-20 text-right max-xl:hidden">Cliques</th>
								<th class="w-28 max-xl:hidden">Situação</th>
								<th class="w-36 text-right"><span class="sr-only">Ações</span></th>
							</tr>
						</thead>
						<tbody>
							{#each lista as p (p.id)}
								{@const aberto = abertos.includes(p.id)}
								{@const alerta = p.status === 'cancelado' || atrasado(p) || !!p.erro}
								<tr
									class="click {sel.includes(p.id) ? 'bg-accent/5' : ''}"
									onclick={() => alternar(p.id)}
								>
									{#if podeSelecionar}
										<td class="align-top">
											{#if selecionavel(p)}
												<input
													type="checkbox"
													class="mt-1"
													aria-label="Selecionar"
													checked={sel.includes(p.id)}
													onclick={(e) => e.stopPropagation()}
													onchange={() => alternarSel(p.id)}
												/>
											{/if}
										</td>
									{/if}
									<td class="m-valor align-top">
										<div class="mono text-[14px] font-bold">
											{new Date(p.agendado_para.replace(' ', 'T')).toLocaleTimeString('pt-BR', {
												hour: '2-digit',
												minute: '2-digit'
											})}
										</div>
										{#if p.status === 'agendado'}<div class="text-[11px] font-normal text-fg-dim">
												{quando(p.agendado_para)}
											</div>{/if}
									</td>
									<td class="m-titulo">
										<div class="flex min-w-0 items-center gap-2.5">
											<Thumb
												src={p.expand?.oferta?.imagem_url}
												class="h-11 w-11 shrink-0 rounded-md object-cover sm:h-9 sm:w-9"
											/>
											<div class="min-w-0">
												<div class="truncate font-semibold" title={p.expand?.oferta?.titulo}>
													{p.expand?.oferta?.titulo}
												</div>
												<div
													class="mt-0.5 flex items-center gap-1.5 text-[11.5px] font-normal text-fg-dim"
												>
													{#if variasLojas()}<PlataformaBadge
															id={p.expand?.oferta?.plataforma}
															curto
														/>{/if}
													{#if alerta}<span
															class="inline-flex items-center gap-1 {p.status === 'cancelado'
																? 'text-fg-muted'
																: p.status === 'agendado' && !atrasado(p)
																	? 'text-yellow'
																	: 'text-red'}"
														>
															<Icon nome="circle-alert" size={12} />
															{p.status === 'cancelado'
																? 'cancelado'
																: atrasado(p)
																	? 'atrasado'
																	: 'ver aviso'}
														</span>{/if}
													{#if p.enviado_em}<span>saiu {dataHoraBR(p.enviado_em)}</span>{/if}
												</div>
											</div>
										</div>
									</td>
									<td class="m-info overflow-hidden">
										<span class="flex min-w-0 items-center gap-1.5" title={p.expand?.grupo?.nome}>
											<Icon
												nome={p.expand?.grupo?.tipo === 'canal' ? 'canal' : 'whatsapp'}
												size={13}
											/>
											<span class="truncate">{p.expand?.grupo?.nome}</span>
										</span>
									</td>
									<td class="m-oculto num text-right text-fg-muted max-xl:hidden">
										{p.expand?.link ? p.expand.link.cliques || 0 : '—'}
									</td>
									<td class="m-oculto max-xl:hidden"><StatusBadge status={p.status} /></td>
									<td class="m-fim">
										<div class="flex items-center justify-end gap-1">
											{#if podeEditar()}
												{#if p.status === 'agendado' || p.status === 'erro'}
													<button
														class="btn btn-ghost btn-icon btn-sm"
														title="Editar"
														onclick={(e) => {
															e.stopPropagation();
															abrirEdicao(p);
														}}
													>
														<Icon nome="pencil" size={14} />
													</button>
													<button
														class="btn btn-ghost btn-icon btn-sm"
														title="Enviar agora"
														onclick={(e) => {
															e.stopPropagation();
															acao(p, 'agora');
														}}
													>
														<Icon nome="send" size={14} />
													</button>
													<button
														class="btn btn-ghost btn-icon btn-sm"
														title="Cancelar este post"
														onclick={(e) => {
															e.stopPropagation();
															pedirCancelamento(p);
														}}
													>
														<Icon nome="ban" size={14} />
													</button>
												{:else if p.status === 'enviado'}
													<button
														class="btn btn-ghost btn-sm"
														onclick={(e) => {
															e.stopPropagation();
															acao(p, 'reenviar');
														}}
													>
														<Icon nome="refresh" size={13} /> Reenviar
													</button>
												{:else if p.status === 'cancelado'}
													<button
														class="btn btn-ghost btn-sm"
														title="Volta para a programação: no horário original, se ainda der, ou no próximo horário livre do canal"
														onclick={(e) => {
															e.stopPropagation();
															acao(p, 'restaurar');
														}}
													>
														<Icon nome="undo" size={13} /> Voltar à fila
													</button>
													<button
														class="btn btn-ghost btn-icon btn-sm"
														title="Enviar agora"
														onclick={(e) => {
															e.stopPropagation();
															acao(p, 'agora');
														}}
													>
														<Icon nome="send" size={14} />
													</button>
												{/if}
											{/if}
											<span
												class="inline-flex text-fg-dim transition-transform {aberto
													? 'rotate-90'
													: ''}"
												aria-hidden="true"
											>
												<Icon nome="chevron" size={15} />
											</span>
										</div>
									</td>
								</tr>
								{#if aberto}
									<tr class="detalhe">
										<td
											colspan={(podeSelecionar ? 1 : 0) + (largo ? 6 : 4)}
											class="m-linha bg-surface-2"
										>
											<div class="grid gap-4 py-1 lg:grid-cols-[1fr_320px]">
												<div class="min-w-0 space-y-2">
													{#if p.status === 'cancelado'}
														<p class="text-[12.5px] text-fg-muted">
															{#if p.cancelado_em}
																Cancelado por {p.expand?.cancelado_por?.name ||
																	p.expand?.cancelado_por?.email ||
																	'um usuário'} em {dataHoraBR(
																	p.cancelado_em
																)}{p.motivo_cancelamento ? ` — ${p.motivo_cancelamento}` : '.'}
															{:else if p.motivo_cancelamento}
																{p.motivo_cancelamento}
															{:else}
																Cancelado — veja quem foi em Histórico.
															{/if}
														</p>
													{/if}
													{#if atrasado(p)}
														<p class="text-[12.5px] text-red">
															Atrasado — {situacao?.motivo || 'aguardando a vez na fila de envio.'}
														</p>
													{/if}
													{#if p.erro}<p
															class="text-[12.5px] {p.status === 'agendado'
																? 'text-yellow'
																: 'text-red'}"
														>
															{avisoPost(p)}
														</p>{/if}
													<pre
														class="rounded-lg border border-line-soft bg-surface p-3 text-[12.5px] break-words whitespace-pre-wrap">{p.texto}</pre>
												</div>
												<div class="space-y-3 text-[12.5px]">
													{#if p.expand?.link}
														<div>
															<div class="label-caps mb-1">Links</div>
															<div class="flex flex-wrap gap-1.5">
																<button
																	class="btn btn-ghost btn-sm"
																	title={p.expand.link.destino}
																	onclick={() => copiar(p.expand.link.destino)}
																>
																	<Icon nome="copy" size={12} /> Copiar link de afiliado
																</button>
																{#if linkBase}
																	<button
																		class="btn btn-ghost btn-sm"
																		title="Link curto (conta cliques)"
																		onclick={() => copiar(`${linkBase}/r/${p.expand.link.codigo}`)}
																	>
																		<Icon nome="copy" size={12} /> Copiar link curto
																	</button>
																{/if}
																<a
																	class="btn btn-ghost btn-sm"
																	href={p.expand.link.destino}
																	target="_blank"
																	rel="noopener"
																>
																	<Icon nome="externo" size={12} /> Abrir
																</a>
															</div>
														</div>
													{/if}
													{#if p.expand?.criado_por}
														<div class="text-fg-muted">
															Agendado por {p.expand.criado_por.name || p.expand.criado_por.email}
														</div>
													{/if}
													{#if Array.isArray(p.eventos) && p.eventos.length}
														<div>
															<div class="label-caps mb-1">Linha do tempo</div>
															<ul class="space-y-0.5 text-fg-muted">
																{#each p.eventos as ev, k (k)}
																	<li>
																		<span class="mono text-fg-dim">{dataHoraBR(ev.em)}</span>
																		{descreverEvento(ev)}
																	</li>
																{/each}
															</ul>
														</div>
													{/if}
												</div>
											</div>
										</td>
									</tr>
								{/if}
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/each}
	</div>
	<Paginacao
		{pagina}
		{total}
		porPagina={POR_PAGINA}
		{carregando}
		onmudar={(p) => carregar(p, true)}
	/>
{/if}

{#if sel.length}
	<!-- espaço para a barra flutuante não cobrir o fim da página -->
	<div class="h-24" aria-hidden="true"></div>
	<div class="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-64">
		<div
			class="card flex flex-wrap items-center gap-2 px-4 py-2.5 shadow-2xl"
			style="background: var(--surface)"
			role="status"
		>
			<span class="text-[13px] font-semibold whitespace-nowrap">{sel.length} selecionado(s)</span>
			{#if total > sel.length}
				<button class="btn btn-ghost btn-sm" disabled={selecionandoTodos} onclick={selecionarTodos}>
					{selecionandoTodos ? 'Selecionando…' : `Selecionar todos os ${total} do filtro`}
				</button>
			{/if}
			<button class="btn btn-sm" disabled={processandoLote} onclick={abrirReagendar}>
				<Icon nome="clock" size={14} /> Reagendar
			</button>
			<button
				class="btn btn-danger btn-sm"
				disabled={processandoLote}
				onclick={() => (cancelarLoteAberto = true)}
			>
				<Icon nome="ban" size={14} /> Cancelar
			</button>
			<button class="btn btn-ghost btn-sm" onclick={() => (sel = [])}>Limpar</button>
		</div>
	</div>
{/if}

<Modal bind:open={reagendarAberto} title="Reagendar {sel.length} post(s)">
	<div class="space-y-3 text-[13.5px]">
		<label class="flex items-start gap-2">
			<input type="radio" value="data" bind:group={reagendarModo} class="mt-1" />
			<span class="flex-1">
				A partir de um dia e horário
				{#if reagendarModo === 'data'}
					<input class="input mt-1.5" type="datetime-local" bind:value={reagendarData} />
				{/if}
			</span>
		</label>
		<label class="flex items-start gap-2">
			<input type="radio" value="agora" bind:group={reagendarModo} class="mt-1" />
			<span>Nos próximos horários livres, a partir de agora</span>
		</label>
		<p class="text-[12.5px] text-fg-dim">
			Cada post vai para o primeiro horário livre do seu canal, na mesma ordem de antes, respeitando
			o intervalo entre posts, a janela de envio, os horários de pico e o limite do dia (o que não
			couber passa para o dia seguinte).
		</p>
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (reagendarAberto = false)}>Voltar</button>
		<button
			class="btn"
			disabled={processandoLote || (reagendarModo === 'data' && !reagendarData)}
			onclick={() =>
				loteAcao({
					acao: 'reagendar',
					a_partir: reagendarModo === 'data' ? deInputLocal(reagendarData) : ''
				})}
		>
			{processandoLote ? 'Reagendando…' : 'Reagendar'}
		</button>
	{/snippet}
</Modal>

<ConfirmDialog
	bind:open={cancelarLoteAberto}
	title="Cancelar {sel.length} post(s)?"
	text="Eles não serão enviados. As ofertas que não tiverem outro post voltam para a base (aba Novas em Ofertas), prontas para agendar de novo. Dá para desfazer em Cancelados → Voltar à fila."
	confirmLabel={processandoLote ? 'Cancelando…' : 'Cancelar posts'}
	loading={processandoLote}
	danger
	onconfirm={() => loteAcao({ acao: 'cancelar', motivo: motivoLote })}
>
	<div class="mt-3">
		<Field label="Motivo (opcional)">
			<input
				class="input"
				maxlength="300"
				placeholder="Ex.: agendei no dia errado"
				bind:value={motivoLote}
			/>
		</Field>
	</div>
</ConfirmDialog>

<ConfirmDialog
	bind:open={cancelarAberto}
	title="Cancelar este post?"
	text={`"${cancelando?.expand?.oferta?.titulo || ''}" não será enviado em ${cancelando?.expand?.grupo?.nome || 'o grupo'}. Fica registrado quem cancelou.`}
	confirmLabel="Cancelar post"
	danger
	onconfirm={confirmarCancelamento}
>
	<div class="mt-3">
		<Field label="Motivo (opcional)">
			<input
				class="input"
				maxlength="300"
				placeholder="Ex.: produto esgotou, preço subiu…"
				bind:value={motivoCancelar}
			/>
		</Field>
	</div>
</ConfirmDialog>

<Modal bind:open={editAberto} title="Editar post" subtitle={editando?.expand?.grupo?.nome}>
	<div class="space-y-3">
		<Field label="Texto">
			<textarea class="input min-h-[220px] text-[13.5px]" bind:value={editTexto}></textarea>
		</Field>
		<Field label="Horário">
			<input class="input" type="datetime-local" bind:value={editData} />
		</Field>
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (editAberto = false)}>Cancelar</button>
		<button class="btn" onclick={salvarEdicao}>Salvar</button>
	{/snippet}
</Modal>
