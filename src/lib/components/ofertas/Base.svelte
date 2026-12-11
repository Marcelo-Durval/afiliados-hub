<script lang="ts">
	import { decidirLimite } from '$lib/limite.svelte';
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { podeEditar, appState, variasLojas, lojasProntas, tem } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { brl, erroMsg, relativo, paraInputLocal } from '$lib/format';
	import { nomePlataforma as nomeLoja, listaDeLojas } from '$lib/plataformas';
	import Preco from '$lib/components/oferta/Preco.svelte';
	import Dados from '$lib/components/oferta/Dados.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import Carregando from '$lib/components/ui/Carregando.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import AgendarModal from '$lib/components/AgendarModal.svelte';
	import OfertaSemApi from '$lib/components/ofertas/OfertaSemApi.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';
	import FiltroPlataforma from '$lib/components/FiltroPlataforma.svelte';

	const POR_PAGINA = 24;
	let ofertas = $state<any[]>([]);
	let categorias = $state<any[]>([]);
	let total = $state(0);
	let pagina = $state(1);
	let carregando = $state(true);

	let status = $state('nova');
	let categoria = $state('');
	let texto = $state('');
	let ordem = $state('-created');
	let soQuedas = $state(false);
	let soFontes = $state(false);
	let loja = $state('');
	let lojaAntes = '';
	$effect(() => {
		if (loja !== lojaAntes) {
			lojaAntes = loja;
			carregar(1);
		}
	});

	let link = $state('');
	let importando = $state(false);
	let semApi = $state<any>(null);
	let semApiUrl = $state('');
	let semApiAberto = $state(false);

	let buscaAberta = $state(false);
	let busca = $state({
		palavra: '',
		ordem: 'mais_vendidos',
		desconto_min: 20,
		comissao_min: 0,
		shopee_cat: '',
		minimo: 50
	});
	// nicho: apaga as Novas que não vieram nesta busca (fica só o que a pessoa quer acompanhar)
	let limparNovas = $state(false);
	let catsShopee = $state<{ id: number; nome: string; sub: { id: number; nome: string }[] }[]>([]);

	async function abrirBusca() {
		if (!lojasBusca.includes(plataformaBusca)) plataformaBusca = lojasBusca[0] || 'shopee';
		buscaAberta = true;
		if (!catsShopee.length) {
			try {
				catsShopee = await api('shopee/categorias');
			} catch (_) {
				/* sem lista: busca sem categoria */
			}
		}
	}
	let plataformaBusca = $state('shopee');
	/** Lojas ligadas para a busca manual (na ordem do catálogo). */
	const lojasBusca = $derived(lojasProntas().length ? lojasProntas() : ['shopee']);
	const nomesLojas = $derived(listaDeLojas(lojasBusca));
	const soPalavra = $derived(!tem(plataformaBusca, 'busca_vazia'));
	const comCategoriaLoja = $derived(tem(plataformaBusca, 'categorias_loja'));
	const comComissao = $derived(tem(plataformaBusca, 'comissao'));
	let buscando = $state(false);

	let agendarAberto = $state(false);
	let selecionada = $state<any>(null);

	const ABAS = [
		['nova', 'Novas'],
		['aprovada', 'Aprovadas'],
		['descartada', 'Descartadas'],
		['', 'Todas']
	];

	function filtro() {
		const f: string[] = [];
		if (status) f.push(pb.filter('status = {:s}', { s: status }));
		if (soQuedas) f.push('queda_pct > 0');
		if (soFontes) f.push("(origem = 'fonte' || fonte != '')");
		if (loja) f.push(pb.filter('plataforma = {:p}', { p: loja }));
		if (categoria === '_sem') f.push("categoria = ''");
		else if (categoria) f.push(pb.filter('categoria = {:c}', { c: categoria }));
		if (texto.trim()) f.push(pb.filter('(titulo ~ {:t} || loja ~ {:t})', { t: texto.trim() }));
		return f.join(' && ');
	}

	/**
	 * `limpar`: troca de aba/filtro esvazia a lista na hora e mostra o esqueleto;
	 * na busca por texto a lista fica (apagada) com a barrinha de carregando.
	 * Resposta atrasada de um filtro anterior é descartada.
	 */
	let seq = 0;
	let recarga = $state(false); // true = 1ª página (filtro novo); false = "carregar mais"
	async function carregar(pg = 1, limpar = true) {
		const meu = ++seq;
		carregando = true;
		recarga = pg === 1;
		if (pg === 1 && limpar) {
			ofertas = [];
			total = 0;
		}
		try {
			const r = await pb
				.collection('ofertas')
				.getList(pg, POR_PAGINA, { filter: filtro(), sort: ordem, expand: 'categoria,fonte' });
			if (meu !== seq) return;
			ofertas =
				pg === 1
					? r.items
					: [...ofertas, ...r.items.filter((x) => !ofertas.some((o) => o.id === x.id))];
			total = r.totalItems;
			pagina = pg;
		} catch (e) {
			if (meu === seq) toast(erroMsg(e), 'error');
		} finally {
			if (meu === seq) carregando = false;
		}
	}

	/**
	 * Atualiza o que já está na tela sem voltar ao topo: busca de novo as
	 * mesmas N ofertas já carregadas (todas as páginas abertas) e troca no lugar.
	 */
	let atualizando = false;
	async function atualizarLista() {
		if (atualizando || carregando) return;
		atualizando = true;
		const meu = seq;
		try {
			const n = Math.min(1000, Math.max(POR_PAGINA, ofertas.length));
			const r = await pb
				.collection('ofertas')
				.getList(1, n, { filter: filtro(), sort: ordem, expand: 'categoria,fonte' });
			if (meu !== seq) return;
			ofertas = r.items;
			total = r.totalItems;
			pagina = Math.max(1, Math.ceil(r.items.length / POR_PAGINA));
			marcadas = marcadas.filter((id) => r.items.some((o) => o.id === id));
		} catch {
			/* sem rede: fica como está */
		} finally {
			atualizando = false;
		}
	}

	onMount(() => {
		if (new URLSearchParams(location.search).get('sem_categoria')) categoria = '_sem';
		// vindo de "Editar texto" (produto compartilhado): abre o agendamento direto
		const abrir = new URLSearchParams(location.search).get('abrir');
		if (abrir) {
			pb.collection('ofertas')
				.getOne(abrir, { expand: 'categoria' })
				.then((o) => {
					selecionada = o;
					agendarAberto = true;
				})
				.catch(() => {});
		}
		pb.collection('categorias')
			.getFullList({ sort: 'nome', expand: 'destinos', filter: 'ativa = true' })
			.then((c) => (categorias = c));
		carregar();
		// outra pessoa da equipe mexeu? atualiza a lista
		let t: ReturnType<typeof setTimeout>;
		pb.collection('ofertas').subscribe('*', () => {
			clearTimeout(t);
			t = setTimeout(atualizarLista, 800);
		});
		return () => pb.collection('ofertas').unsubscribe('*');
	});

	let debounce: ReturnType<typeof setTimeout>;
	function filtrar() {
		clearTimeout(debounce);
		debounce = setTimeout(() => carregar(1, false), 300);
	}

	async function importar(ev: SubmitEvent) {
		ev.preventDefault();
		if (!link.trim()) return;
		importando = true;
		try {
			const r = await api('ofertas/importar', { url: link.trim() });
			if (r.precisa_dados) {
				// loja sem API configurada: confere/completa os dados à mão
				semApiUrl = link.trim();
				semApi = r;
				semApiAberto = true;
				return;
			}
			link = '';
			await importada(r.id, r.nova);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			importando = false;
		}
	}

	async function importada(id: string, nova: boolean) {
		toast(nova ? 'Oferta adicionada.' : 'Oferta já existia — dados atualizados.', 'success');
		const o = await pb.collection('ofertas').getOne(id, { expand: 'categoria' });
		selecionada = o;
		agendarAberto = true;
		atualizarLista();
	}

	async function buscar() {
		buscando = true;
		try {
			const r = await api('ofertas/buscar', {
				...busca,
				comissao_min: comComissao ? busca.comissao_min : 0,
				shopee_cat: comCategoriaLoja ? busca.shopee_cat : '',
				plataforma: plataformaBusca
			});
			const achadas = r.novas + r.atualizadas;
			let apagadas = 0;
			if (limparNovas) apagadas = await apagarNovasFora(r.ids || []);
			toast(
				(r.categoria_nome ? `${r.categoria_nome}: ` : '') +
					`${r.novas} nova(s), ${r.atualizadas} atualizada(s) de ${r.recebidas} encontradas em ${r.paginas} página(s).` +
					(achadas < r.minimo && !r.temMais
						? ` A loja não tinha mais ofertas que passassem nos filtros.`
						: '') +
					(r.motivos_texto ? ` Fora dos filtros: ${r.motivos_texto}.` : '') +
					(r.categoria_por_nome
						? ' (A Shopee não aceitou o filtro de categoria; a busca foi feita pelo nome da categoria.)'
						: '') +
					(r.parou_por_erro
						? ' A Shopee parou de responder no meio; o que veio até ali foi gravado.'
						: '') +
					(apagadas ? ` ${apagadas} Nova(s) antiga(s) excluída(s).` : ''),
				'success',
				9000
			);
			buscaAberta = false;
			status = 'nova';
			carregar(1);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			buscando = false;
		}
	}

	/** Exclui as ofertas "Novas" que não estão em `manter` (as da busca que acabou de rodar). */
	async function apagarNovasFora(manter: string[]) {
		const fica = new Set(manter);
		const novas = await pb
			.collection('ofertas')
			.getFullList({ filter: "status = 'nova'", fields: 'id', batch: 1000 });
		const ids = novas.map((x) => x.id).filter((id) => !fica.has(id));
		let feitas = 0;
		for (let i = 0; i < ids.length; i += 1000) {
			const r = await api('ofertas/lote', { acao: 'excluir', ids: ids.slice(i, i + 1000) });
			feitas += r.feitas;
		}
		return feitas;
	}

	// marcar todas do filtro atual (não só as já carregadas na tela)
	let marcandoTodas = $state(false);
	async function marcarTodas() {
		marcandoTodas = true;
		try {
			const r = await pb
				.collection('ofertas')
				.getFullList({ filter: filtro(), fields: 'id', batch: 1000 });
			marcadas = r.map((x) => x.id);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			marcandoTodas = false;
		}
	}

	// chama `fn` quando o elemento chega perto da tela (rolagem infinita)
	function aoAparecer(el: HTMLElement, fn: () => void) {
		let atual = fn;
		const obs = new IntersectionObserver((ent) => ent[0]?.isIntersecting && atual(), {
			rootMargin: '400px 0px'
		});
		obs.observe(el);
		return {
			update(novo: () => void) {
				atual = novo;
			},
			destroy() {
				obs.disconnect();
			}
		};
	}

	// mudar a categoria de todas as marcadas de uma vez
	let catLoteAberto = $state(false);
	let catLote = $state('');
	let movendoCat = $state(false);
	async function moverCategoria() {
		movendoCat = true;
		let feitas = 0;
		let nome = '';
		try {
			for (let i = 0; i < marcadas.length; i += 1000) {
				const r = await api('ofertas/lote', {
					acao: 'categoria',
					categoria: catLote,
					ids: marcadas.slice(i, i + 1000)
				});
				feitas += r.feitas;
				nome = r.categoria;
			}
			toast(`${feitas} oferta(s) movida(s) para “${nome}”.`, 'success');
			marcadas = [];
			catLoteAberto = false;
			carregar(1);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			movendoCat = false;
		}
	}

	// excluir / descartar as marcadas (pede confirmação)
	let acaoLote = $state<'' | 'excluir' | 'descartar'>('');
	let executandoLote = $state(false);
	async function executarLote() {
		const acao = acaoLote;
		if (!acao) return;
		executandoLote = true;
		let feitas = 0;
		let mantidas = 0;
		try {
			for (let i = 0; i < marcadas.length; i += 1000) {
				const r = await api('ofertas/lote', { acao, ids: marcadas.slice(i, i + 1000) });
				feitas += r.feitas;
				mantidas += r.mantidas;
			}
			toast(
				`${feitas} oferta(s) ${acao === 'excluir' ? 'excluída(s)' : 'descartada(s)'}.` +
					(mantidas
						? ` ${mantidas} não foram excluídas porque já têm post agendado ou enviado — use Descartar nelas.`
						: ''),
				mantidas ? 'warning' : 'success',
				mantidas ? 9000 : 4000
			);
			marcadas = [];
			acaoLote = '';
			carregar(1);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			executandoLote = false;
		}
	}

	async function mudarStatus(o: any, s: string) {
		try {
			await pb.collection('ofertas').update(o.id, { status: s });
			ofertas = ofertas.filter((x) => x.id !== o.id || !status);
			if (!status) o.status = s;
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function atualizarPreco(o: any) {
		try {
			await api(`ofertas/${o.id}/atualizar`, {});
			Object.assign(o, await pb.collection('ofertas').getOne(o.id, { expand: 'categoria' }));
			toast('Preço atualizado.', 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	let marcadas = $state<string[]>([]);
	let agendandoLote = $state(false);

	const corCat = (id: string) => categorias.find((c) => c.id === id)?.cor || 'var(--border)';
	function destinoDe(id: string) {
		const c = categorias.find((x) => x.id === id);
		if (!c) return 'sem destino';
		const nomes = (c.expand?.destinos || []).map((d: any) => d.nome);
		return nomes.length ? nomes.join(', ') : 'sem canal';
	}

	async function classificar(o: any, cat: string) {
		try {
			const r = await pb
				.collection('ofertas')
				.update(o.id, { categoria: cat }, { expand: 'categoria' });
			Object.assign(o, r);
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	// agendar várias: próximo horário livre, ou um bloco a partir de um horário
	// (as automáticas que estavam nesse período vão para depois das manuais)
	let loteAberto = $state(false);
	let loteQuando = $state<'proximo' | 'horario'>('proximo');
	let loteHorario = $state('');
	let loteIa = $state(false);
	// resultado do último lote: o que não virou post e por quê (fica aberto até a pessoa fechar)
	let loteResultado = $state<{
		criados: number;
		selecionadas: number;
		empurrados: number;
		nao: { oferta: string; titulo: string; motivo: string; parcial: boolean }[];
	} | null>(null);
	let resultadoAberto = $state(false);
	async function agendarLote(forcar = false) {
		agendandoLote = true;
		try {
			const corpo = {
				ofertas: marcadas,
				forcar,
				a_partir_de:
					loteQuando === 'horario' && loteHorario ? new Date(loteHorario).toISOString() : '',
				usar_ia: loteIa
			};
			let r = await api('posts/agendar-lote', corpo);
			if (r.confirmar_limite) {
				// parte do lote passaria do limite diário do número: a pessoa decide
				const d = await decidirLimite(r.confirmar_limite);
				if (!d) return;
				r = await api('posts/agendar-lote', { ...corpo, limite: d });
			}
			loteAberto = false;
			const nao = r.nao_agendadas || [];
			if (nao.length) {
				// mostra todas as que ficaram de fora e deixa só elas marcadas, para corrigir e tentar de novo
				loteResultado = {
					criados: r.criados,
					selecionadas: r.selecionadas,
					empurrados: r.empurrados,
					nao
				};
				resultadoAberto = true;
				marcadas = nao.filter((n: any) => !n.parcial).map((n: any) => n.oferta);
			} else {
				if (r.empurrados)
					toast(`${r.empurrados} post(s) automático(s) foram para depois das suas.`, 'info', 7000);
				toast(
					r.criados
						? `${r.criados} post(s) na programação, cada um no canal da sua categoria.`
						: 'Nada foi agendado.',
					r.criados ? 'success' : 'warning'
				);
				marcadas = [];
			}
			atualizarLista();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			agendandoLote = false;
		}
	}

	// um toque: vai para o canal da categoria no próximo horário livre (sem abrir o editor)
	let rapido = $state('');
	async function agendarRapido(o: any) {
		rapido = o.id;
		try {
			let r = await api('posts/agendar', { oferta: o.id, grupos: [], quando: 'proximo' });
			if (r.confirmar_limite) {
				const d = await decidirLimite(r.confirmar_limite);
				if (!d) return;
				r = await api('posts/agendar', { oferta: o.id, grupos: [], quando: 'proximo', limite: d });
			}
			if (r.criados.length) {
				toast(
					`Na fila: ${r.criados.map((c: any) => `${c.grupo} às ${new Date(c.agendado_para.replace(' ', 'T')).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`).join(', ')}`,
					'success'
				);
				o.status = 'aprovada';
				if (status === 'nova') ofertas = ofertas.filter((x) => x.id !== o.id);
			}
			for (const a of r.avisos || []) toast(a, 'warning', 6000);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			rapido = '';
		}
	}

	function abrirAgendar(o: any) {
		selecionada = o;
		agendarAberto = true;
	}
</script>

{#if podeEditar()}
	<form class="card mb-4 flex flex-row gap-2 p-2.5 sm:p-3" onsubmit={importar}>
		<div class="relative flex-1">
			<span class="absolute top-1/2 left-3 -translate-y-1/2 text-fg-dim">
				<Icon nome="link" size={16} />
			</span>
			<input
				class="input pl-9"
				bind:value={link}
				placeholder="Cole o link de um produto (Shopee, Mercado Livre ou Amazon)"
			/>
		</div>
		<button class="btn shrink-0" disabled={importando || !link.trim()}>
			{#if importando}Lendo…{:else}<span class="sm:hidden">Adicionar</span><span
					class="hidden sm:inline"
				>
					Adicionar e agendar
				</span>{/if}
		</button>
		<button
			type="button"
			class="btn btn-ghost hidden shrink-0 md:inline-flex"
			title="Busca na loja e grava todas as ofertas que passarem nos filtros"
			onclick={abrirBusca}
		>
			<Icon nome="baixar" size={15} /> Importar em massa
		</button>
	</form>
{/if}

{#if variasLojas()}
	<div class="mb-2"><FiltroPlataforma bind:valor={loja} /></div>
{/if}
<div class="mb-4 flex flex-col gap-2 2xl:flex-row 2xl:items-center">
	<div
		class="-mx-4 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&>*]:shrink-0 [&>*]:whitespace-nowrap"
	>
		{#each ABAS as [v, l] (v)}
			<button
				class="chip {status === v ? 'on' : ''}"
				onclick={() => {
					status = v;
					carregar(1);
				}}
			>
				{l}
			</button>
		{/each}
		<button
			class="chip {soQuedas ? 'on' : ''}"
			title="Só ofertas cujo preço caiu desde a última vez que o sistema viu"
			onclick={() => {
				soQuedas = !soQuedas;
				carregar(1);
			}}
		>
			<Icon nome="queda" size={14} /> Só quedas
		</button>
		<button
			class="chip {soFontes ? 'on' : ''}"
			title="Só ofertas que vieram dos canais e grupos que você segue"
			onclick={() => {
				soFontes = !soFontes;
				carregar(1);
			}}
		>
			<Icon nome="fonte" size={14} /> Das fontes
		</button>
		{#if podeEditar() && total > 0}
			<button
				class="chip"
				disabled={marcandoTodas}
				title="Marca todas as ofertas deste filtro (não só as que aparecem na tela)"
				onclick={() => (marcadas.length >= total ? (marcadas = []) : marcarTodas())}
			>
				<Icon nome="marcar" size={14} />
				{marcandoTodas
					? 'Marcando…'
					: marcadas.length >= total
						? 'Desmarcar todas'
						: `Marcar todas (${total})`}
			</button>
		{/if}
	</div>
	<div class="grid flex-1 grid-cols-2 gap-2 sm:flex sm:flex-row 2xl:justify-end">
		<input
			class="input col-span-2 sm:max-w-56"
			placeholder="Buscar título ou loja"
			bind:value={texto}
			oninput={filtrar}
		/>
		<select class="input sm:max-w-48" bind:value={categoria} onchange={() => carregar(1)}>
			<option value="">Todas as categorias</option>
			<option value="_sem">Sem categoria</option>
			{#each categorias as c (c.id)}<option value={c.id}>{c.nome}</option>{/each}
		</select>
		<select class="input sm:max-w-48" bind:value={ordem} onchange={() => carregar(1)}>
			<option value="-created">Mais recentes</option>
			<option value="-score">Melhores (nota)</option>
			<option value="-desconto">Maior desconto</option>
			<option value="-queda_pct">Maior queda de preço</option>
			<option value="-comissao_taxa">Maior comissão</option>
			<option value="-vendas">Mais vendidas</option>
			<option value="preco">Menor preço</option>
		</select>
	</div>
</div>

{#if carregando && !ofertas.length}
	<Carregando linhas={6} tipo="cards" />
{:else if !ofertas.length}
	<div class="card">
		<EmptyState
			icon="ofertas"
			title="Nenhuma oferta aqui"
			text={lojasBusca.length > 1
				? `Busque ofertas (${nomesLojas}), cole um link, ou ligue a busca automática em Configurações.`
				: 'Busque na Shopee, cole um link, ou ligue a busca automática em Configurações.'}
		/>
	</div>
{:else}
	{#if carregando && recarga}<div class="mb-2"><Carregando /></div>{/if}
	<div
		class="grid grid-cols-1 gap-3 transition-opacity sm:grid-cols-2 xl:grid-cols-3 {carregando &&
		recarga
			? 'pointer-events-none opacity-50'
			: ''}"
	>
		{#each ofertas as o (o.id)}
			<article
				class="card flex flex-col overflow-hidden {marcadas.includes(o.id) ? 'border-accent' : ''}"
			>
				<div class="flex gap-3 p-3.5">
					{#if o.imagem_url}
						<Thumb src={o.imagem_url} class="h-24 w-24 shrink-0 rounded-xl object-cover" />
					{:else}
						<div
							class="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-surface-5 text-fg-dim"
						>
							<Icon nome="package" />
						</div>
					{/if}
					<div class="min-w-0 flex-1">
						<h3 class="line-clamp-2 text-[13.5px] leading-snug font-semibold" title={o.titulo}>
							{o.titulo}
						</h3>
						<div class="mt-1.5">
							<Preco preco={o.preco} precoDe={o.preco_de} desconto={o.desconto} grande />
						</div>
						<div class="mt-1">
							<Dados {o} fonte={o.expand?.fonte?.nome || ''} />
						</div>
						{#if o.score || (o.menor_preco_30d > 0 && o.preco <= o.menor_preco_30d && o.preco_anterior > 0)}
							<div class="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-fg-dim">
								{#if o.score}<span
										class="selo selo-borda"
										title="Nota de 0 a 100: desconto, comissão, vendas, avaliação, queda de preço e loja oficial"
									>
										nota {o.score}
									</span>{/if}
								{#if o.menor_preco_30d > 0 && o.preco <= o.menor_preco_30d && o.preco_anterior > 0}
									<span title="Menor preço visto pelo sistema nos últimos 30 dias">
										menor preço em 30 dias
									</span>
								{/if}
							</div>
						{/if}
					</div>
				</div>
				<div class="flex items-center gap-2 border-t border-line-soft px-3 py-2">
					{#if podeEditar()}
						<input type="checkbox" aria-label="Selecionar" bind:group={marcadas} value={o.id} />
					{/if}
					<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {corCat(o.categoria)}"
					></span>
					{#if podeEditar()}
						<select
							class="input min-w-0 flex-1 py-1.5 text-[12.5px]"
							value={o.categoria || ''}
							onchange={(ev) => classificar(o, (ev.currentTarget as HTMLSelectElement).value)}
						>
							<option value="">Sem categoria</option>
							{#each categorias as c (c.id)}<option value={c.id}>{c.nome}</option>{/each}
						</select>
					{:else}
						<span class="text-[12.5px] text-fg-muted">
							{o.expand?.categoria?.nome || 'Sem categoria'}
						</span>
					{/if}
					<span
						class="max-w-[45%] min-w-0 truncate text-[11.5px] text-fg-dim"
						title="Canal da categoria: {destinoDe(o.categoria)}"
					>
						→ {destinoDe(o.categoria)}
					</span>
				</div>
				<div
					class="mt-auto flex items-center gap-1.5 border-t border-line-soft px-3 py-2.5 [&_.btn-icon]:shrink-0"
				>
					<StatusBadge status={o.status} />
					<span
						class="hidden text-[11px] whitespace-nowrap text-fg-dim 2xl:inline"
						title="Atualizada"
					>
						{relativo(o.updated)}
					</span>
					<span class="flex-1"></span>
					<a
						class="btn btn-ghost btn-icon"
						href={o.link_produto}
						target="_blank"
						rel="noopener"
						title="Abrir produto"
					>
						<Icon nome="externo" size={15} />
					</a>
					{#if podeEditar()}
						<button
							class="btn btn-ghost btn-icon hidden sm:inline-flex"
							title="Atualizar preço"
							onclick={() => atualizarPreco(o)}
						>
							<Icon nome="refresh" size={15} />
						</button>
						{#if o.status === 'descartada'}
							<button
								class="btn btn-ghost btn-icon"
								title="Restaurar"
								onclick={() => mudarStatus(o, 'nova')}
							>
								<Icon nome="undo" size={15} />
							</button>
						{:else}
							<button
								class="btn btn-ghost btn-icon"
								title="Descartar"
								onclick={() => mudarStatus(o, 'descartada')}
							>
								<Icon nome="ban" size={15} />
							</button>
							<button
								class="btn btn-ghost btn-icon"
								title="Agendar direto: canal da categoria, próximo horário livre"
								disabled={!o.categoria || rapido === o.id}
								onclick={() => agendarRapido(o)}
							>
								<Icon nome="raio" size={15} />
							</button>
							<button class="btn btn-sm shrink-0" onclick={() => abrirAgendar(o)}>
								<Icon nome="fila" size={14} /> Agendar
							</button>
						{/if}
					{/if}
				</div>
			</article>
		{/each}
	</div>
	{#if ofertas.length < total}
		<!-- carrega sozinho ao chegar perto do fim; o botão fica para quem preferir tocar -->
		<div class="mt-4 text-center" use:aoAparecer={() => !carregando && carregar(pagina + 1)}>
			<button class="btn btn-ghost" disabled={carregando} onclick={() => carregar(pagina + 1)}>
				{carregando ? 'Carregando…' : `Carregar mais (${total - ofertas.length})`}
			</button>
		</div>
	{/if}
	<!-- com ofertas marcadas, a barra de seleção fica por cima do fim da lista: dá espaço para rolar até o fim -->
	{#if marcadas.length}<div class="h-24" aria-hidden="true"></div>{/if}
{/if}

{#if marcadas.length}
	<div class="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-64">
		<div
			class="card flex items-center gap-3 px-4 py-2.5 shadow-2xl"
			style="background: var(--surface)"
		>
			<span class="text-[13px] font-semibold whitespace-nowrap">{marcadas.length} selec.</span>
			{#if marcadas.length < total}
				<button
					class="btn btn-ghost btn-sm hidden sm:inline-flex"
					disabled={marcandoTodas}
					onclick={marcarTodas}
				>
					Todas ({total})
				</button>
			{/if}
			<button class="btn btn-ghost btn-sm" onclick={() => (marcadas = [])}>Limpar</button>
			<button
				class="btn btn-ghost btn-sm"
				title="Mudar a categoria das marcadas"
				onclick={() => {
					catLote = categorias[0]?.id || '';
					catLoteAberto = true;
				}}
			>
				<Icon nome="tag" size={14} /> <span class="hidden sm:inline">Categoria</span>
			</button>
			{#if status !== 'descartada'}
				<button
					class="btn btn-ghost btn-icon btn-sm"
					title="Descartar as marcadas"
					aria-label="Descartar as marcadas"
					onclick={() => (acaoLote = 'descartar')}
				>
					<Icon nome="ban" size={15} />
				</button>
			{/if}
			<button
				class="btn btn-ghost btn-sm text-red"
				title="Excluir as marcadas"
				onclick={() => (acaoLote = 'excluir')}
			>
				<Icon nome="trash" size={14} /> <span class="hidden sm:inline">Excluir</span>
			</button>
			<button
				class="btn btn-sm {status === 'descartada' ? 'hidden' : ''}"
				disabled={agendandoLote}
				onclick={() => {
					loteHorario = paraInputLocal(new Date(Date.now() + 10 * 60000).toISOString());
					loteAberto = true;
				}}
			>
				<Icon nome="canal" size={14} />
				<span class="hidden sm:inline">Agendar no canal da categoria</span><span class="sm:hidden">
					Agendar
				</span>
			</button>
		</div>
	</div>
{/if}

<OfertaSemApi
	bind:open={semApiAberto}
	url={semApiUrl}
	sugestao={semApi}
	onsalvo={(id, nova) => {
		link = '';
		importada(id, nova);
	}}
/>

<Modal
	bind:open={catLoteAberto}
	title={`Mudar a categoria de ${marcadas.length} oferta(s)`}
	size="sm"
>
	<label class="block">
		<span class="field-label">Nova categoria</span>
		<select class="input" bind:value={catLote}>
			{#each categorias as c (c.id)}<option value={c.id}>{c.nome}</option>{/each}
			<option value="">Sem categoria</option>
		</select>
	</label>
	<p class="mt-2 text-[12.5px] text-fg-dim">
		O canal de cada oferta passa a ser o da categoria escolhida. O sistema também aprende: as
		próximas ofertas do mesmo tipo de produto da Shopee já chegam nessa categoria.
	</p>
	{#snippet footer()}
		<button class="btn btn-ghost" disabled={movendoCat} onclick={() => (catLoteAberto = false)}>
			Cancelar
		</button>
		<button class="btn" disabled={movendoCat} onclick={moverCategoria}>
			{movendoCat ? 'Movendo…' : 'Mover'}
		</button>
	{/snippet}
</Modal>

<Modal
	bind:open={() => !!acaoLote, (v) => !v && !executandoLote && (acaoLote = '')}
	title={acaoLote === 'excluir'
		? `Excluir ${marcadas.length} oferta(s)?`
		: `Descartar ${marcadas.length} oferta(s)?`}
	size="sm"
>
	{#if acaoLote === 'excluir'}
		<p class="text-[13.5px]">
			Elas saem da sua base. Se aparecerem de novo numa busca, voltam como <strong>Novas</strong>.
		</p>
		<p class="mt-2 text-[12.5px] text-fg-dim">
			Ofertas que já têm post agendado ou enviado não são excluídas (para não apagar a programação,
			o histórico e os cliques) — essas você pode descartar.
		</p>
	{:else}
		<p class="text-[13.5px]">
			Elas vão para <strong>Descartadas</strong> e as próximas buscas não as trazem de volta como Novas.
			Dá para restaurar depois.
		</p>
	{/if}
	{#snippet footer()}
		<button class="btn btn-ghost" disabled={executandoLote} onclick={() => (acaoLote = '')}>
			Cancelar
		</button>
		<button
			class="btn {acaoLote === 'excluir' ? 'btn-danger' : ''}"
			disabled={executandoLote}
			onclick={executarLote}
		>
			{executandoLote ? 'Aguarde…' : acaoLote === 'excluir' ? 'Excluir' : 'Descartar'}
		</button>
	{/snippet}
</Modal>

<Modal
	bind:open={loteAberto}
	title={`Agendar ${marcadas.length} oferta(s)`}
	subtitle="Cada uma vai para o canal da sua categoria"
	size="sm"
>
	<div class="space-y-3">
		<div>
			<span class="field-label">Quando</span>
			<div class="space-y-2">
				<label class="flex items-start gap-2 text-[13.5px]">
					<input type="radio" class="mt-1" value="proximo" bind:group={loteQuando} />
					<span>Próximo horário livre de cada canal</span>
				</label>
				<label class="flex items-start gap-2 text-[13.5px]">
					<input type="radio" class="mt-1" value="horario" bind:group={loteQuando} />
					<span>
						A partir de um horário <span class="block text-[12px] text-fg-dim">
							As suas saem primeiro, no ritmo de cada canal; posts automáticos que estavam nesse
							período vão para depois.
						</span>
					</span>
				</label>
			</div>
			{#if loteQuando === 'horario'}<input
					class="input mt-2"
					type="datetime-local"
					bind:value={loteHorario}
				/>{/if}
		</div>
		{#if appState.ia}
			<label class="flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={loteIa} />
				<Icon nome="ia" size={14} /> Texto com IA (um texto novo para cada oferta)
			</label>
		{/if}
	</div>
	{#if marcadas.length > 300}
		<p class="mt-3 text-[12.5px] text-red">
			Máximo de 300 ofertas por vez — desmarque {marcadas.length - 300}.
		</p>
	{/if}
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (loteAberto = false)}>Cancelar</button>
		<button
			class="btn"
			disabled={agendandoLote ||
				marcadas.length > 300 ||
				(loteQuando === 'horario' && !loteHorario)}
			onclick={() => agendarLote()}
		>
			{agendandoLote ? 'Agendando…' : 'Agendar'}
		</button>
	{/snippet}
</Modal>

<Modal
	bind:open={resultadoAberto}
	title="Resultado do agendamento"
	subtitle={loteResultado
		? `${loteResultado.criados} post(s) criado(s) de ${loteResultado.selecionadas} oferta(s) selecionada(s)`
		: ''}
>
	{#if loteResultado}
		{@const fora = loteResultado.nao.filter((n) => !n.parcial)}
		{@const parciais = loteResultado.nao.filter((n) => n.parcial)}
		{#if loteResultado.empurrados}
			<p class="mb-3 text-[13px] text-fg-muted">
				{loteResultado.empurrados} post(s) automático(s) foram para depois das suas.
			</p>
		{/if}
		{#if fora.length}
			<h3 class="label-caps mb-1.5">
				{fora.length} oferta(s) NÃO foram agendadas — continuam marcadas na lista
			</h3>
			<ul
				class="mb-4 divide-y divide-[var(--border-soft)] rounded-lg border border-[var(--border-soft)]"
			>
				{#each fora as n (n.oferta)}
					<li class="px-3 py-2 text-[13px]">
						<div class="font-semibold">{n.titulo}</div>
						<div class="text-[12.5px] text-red">{n.motivo}</div>
					</li>
				{/each}
			</ul>
		{/if}
		{#if parciais.length}
			<h3 class="label-caps mb-1.5">{parciais.length} agendada(s) só em parte dos canais</h3>
			<ul
				class="divide-y divide-[var(--border-soft)] rounded-lg border border-[var(--border-soft)]"
			>
				{#each parciais as n (n.oferta)}
					<li class="px-3 py-2 text-[13px]">
						<div class="font-semibold">{n.titulo}</div>
						<div class="text-[12.5px] text-fg-muted">{n.motivo}</div>
					</li>
				{/each}
			</ul>
		{/if}
		<p class="mt-3 text-[12px] text-fg-dim">
			Repetidas: o app não reagenda a mesma oferta no mesmo canal dentro do intervalo de duplicata
			(Configurações → Envio). Para mandar assim mesmo, use “Agendar repetidas mesmo assim”.
		</p>
	{/if}
	{#snippet footer()}
		{#if loteResultado?.nao.some((n) => !n.parcial && /já foi agendada/.test(n.motivo))}
			<button
				class="btn btn-ghost"
				disabled={agendandoLote}
				onclick={() => {
					marcadas = loteResultado!.nao
						.filter((n) => !n.parcial && /já foi agendada/.test(n.motivo))
						.map((n) => n.oferta);
					resultadoAberto = false;
					agendarLote(true);
				}}
			>
				Agendar repetidas mesmo assim
			</button>
		{/if}
		<button class="btn" onclick={() => (resultadoAberto = false)}>Entendi</button>
	{/snippet}
</Modal>

<Modal
	bind:open={buscaAberta}
	title={lojasBusca.length > 1
		? 'Importar em massa'
		: `Importar em massa — ${nomeLoja(plataformaBusca)}`}
	subtitle="Busca na loja e grava como “Novas” todas as que passarem nos filtros."
	size="sm"
>
	<div class="space-y-3">
		{#if lojasBusca.length > 1}
			<Field label="Onde buscar">
				<div
					class="grid gap-1.5"
					style="grid-template-columns: repeat({lojasBusca.length}, minmax(0, 1fr))"
				>
					{#each lojasBusca as id (id)}
						<button
							class="flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-[13px] font-semibold {plataformaBusca ===
							id
								? 'border-accent bg-accent-soft text-accent'
								: 'border-line text-fg-muted'}"
							onclick={() => (plataformaBusca = id)}
						>
							<PlataformaBadge {id} curto />
							{nomeLoja(id)}
						</button>
					{/each}
				</div>
			</Field>
		{/if}
		<Field
			label={soPalavra ? 'Palavra-chave (obrigatória)' : 'Palavra-chave'}
			hint={soPalavra
				? `${nomeLoja(plataformaBusca)}: só busca com palavra.`
				: 'Vazio = ofertas em destaque da loja.'}
		>
			<input class="input" bind:value={busca.palavra} placeholder="Ex.: fone bluetooth" />
		</Field>
		{#if comCategoriaLoja}
			<Field label="Categoria da loja" hint="Traz só produtos desta categoria.">
				<select class="input" bind:value={busca.shopee_cat}>
					<option value="">Todas as categorias</option>
					{#each catsShopee as c (c.id)}
						<optgroup label={c.nome}>
							<option value={String(c.id)}>{c.nome} (tudo)</option>
							{#each c.sub as s (s.id)}
								<option value={String(s.id)}>{s.nome}</option>
							{/each}
						</optgroup>
					{/each}
				</select>
			</Field>
			<Field label="Ordenar por">
				<select class="input" bind:value={busca.ordem}>
					<option value="mais_vendidos">Mais vendidos</option>
					<option value="maior_comissao">Maior comissão</option>
					<option value="relevancia">Relevância</option>
					<option value="menor_preco">Menor preço</option>
				</select>
			</Field>
		{/if}
		<div class="grid grid-cols-2 gap-3">
			<Field label="Desconto mínimo (%)">
				<input class="input" type="number" min="0" max="99" bind:value={busca.desconto_min} />
			</Field>
			{#if comComissao}
				<Field label="Comissão mínima (%)">
					<input
						class="input"
						type="number"
						min="0"
						max="99"
						step="0.5"
						bind:value={busca.comissao_min}
					/>
				</Field>
			{:else}
				<Field label="Trazer pelo menos">
					<input
						class="input"
						type="number"
						min="1"
						max="200"
						step="10"
						bind:value={busca.minimo}
					/>
				</Field>
			{/if}
		</div>
		{#if comComissao}
			<Field
				label="Trazer pelo menos"
				hint="Continua buscando página por página até juntar essa quantidade de ofertas que passam nos filtros (ou acabarem as ofertas)."
			>
				<input class="input" type="number" min="1" max="200" step="10" bind:value={busca.minimo} />
			</Field>
		{:else}
			<p class="text-[12px] text-fg-dim">
				{nomeLoja(plataformaBusca)} não informa comissão nem vendas: esses filtros não valem aqui.
			</p>
		{/if}
		<label class="flex items-start gap-2 rounded-lg border border-line-soft p-2.5 text-[13px]">
			<input type="checkbox" class="mt-0.5" bind:checked={limparNovas} />
			<span>
				Ficar só com o resultado desta busca
				<span class="block text-[12px] text-fg-dim">
					Exclui as ofertas que estão em “Novas” e não vieram agora — bom para acompanhar um nicho
					só (ex.: só TVs). Aprovadas e descartadas não mudam.
				</span>
			</span>
		</label>
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (buscaAberta = false)}>Cancelar</button>
		<button
			class="btn"
			disabled={buscando || (soPalavra && !busca.palavra.trim())}
			onclick={buscar}
		>
			<Icon nome="search" size={15} />
			{buscando ? 'Buscando…' : 'Buscar'}
		</button>
	{/snippet}
</Modal>

{#if selecionada}
	<AgendarModal
		bind:open={agendarAberto}
		oferta={selecionada}
		{categorias}
		onagendado={atualizarLista}
	/>
{/if}
