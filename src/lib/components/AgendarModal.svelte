<script lang="ts">
	import { decidirLimite } from '$lib/limite.svelte';
	import { formatarWhatsApp } from '$lib/whatsapp';
	import { pb, api } from '$lib/pocketbase';
	import { toast } from '$lib/services/toast';
	import { brl, erroMsg, deInputLocal, paraInputLocal, dataHoraBR } from '$lib/format';
	import { appState } from '$lib/state.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Thumb from '$lib/components/Thumb.svelte';

	let {
		open = $bindable(false),
		oferta,
		categorias = [],
		onagendado
	}: { open?: boolean; oferta: any; categorias?: any[]; onagendado?: () => void } = $props();

	let grupos = $state<any[]>([]);
	let modelos = $state<any[]>([]);
	let selecionados = $state<string[]>([]);
	let modo = $state<'modelo' | 'livre'>('modelo');
	let modeloId = $state('');
	let variacao = $state(0);
	let totalVariacoes = $state(1);
	let textoLivre = $state('');
	let previa = $state('');
	let modeloNome = $state('');
	let avisosModelo = $state<string[]>([]);
	let quandoModo = $state<'proximo' | 'agora' | 'data'>('proximo');
	let dataHora = $state(paraInputLocal());
	let descricao = $state('');
	let cupom = $state('');
	let parcelas = $state(0);
	let semJuros = $state(true);
	let categoria = $state('');
	let enviando = $state(false);
	let ocupadoPor = $state('');
	let avisos = $state<string[]>([]);
	let carregado = $state('');

	const CAMPOS = [
		'parcelamento',
		'titulo',
		'descricao_curta',
		'preco',
		'preco_de',
		'desconto',
		'cupom',
		'loja',
		'loja_oficial',
		'link'
	];

	$effect(() => {
		if (open && oferta && carregado !== oferta.id) {
			carregado = oferta.id;
			iniciar();
		}
		if (!open && carregado) {
			api(`ofertas/${carregado}/editando`, { ligar: false }).catch(() => {});
			carregado = '';
		}
	});

	async function iniciar() {
		descricao = oferta.descricao_curta || '';
		cupom = oferta.cupom || '';
		parcelas = oferta.parcelas || 0;
		semJuros = oferta.parcelas ? !!oferta.parcela_sem_juros : true;
		categoria = oferta.categoria || '';
		avisos = [];
		ocupadoPor = '';
		variacao = 0;
		const [gs, ms, lock] = await Promise.all([
			pb.collection('grupos').getFullList({ filter: 'ativo = true', sort: 'tipo,nome' }), // canais primeiro
			pb.collection('modelos').getFullList({ sort: '-padrao,nome' }),
			api(`ofertas/${oferta.id}/editando`, { ligar: true }).catch(() => ({ ok: true }))
		]);
		grupos = gs;
		modelos = ms;
		if (!lock.ok) ocupadoPor = lock.por;
		selecionarDaCategoria();
		modeloId = '';
		await atualizarPrevia();
	}

	// o destino vem da categoria (Categorias e canais); dá para ajustar à mão neste post
	function selecionarDaCategoria() {
		const cat = categorias.find((c) => c.id === categoria);
		const ativos = new Set(grupos.map((g) => g.id));
		selecionados = (cat?.destinos || []).filter((id: string) => ativos.has(id));
	}
	const catAtual = $derived(categorias.find((c) => c.id === categoria));

	async function salvarCampos() {
		if (
			descricao === (oferta.descricao_curta || '') &&
			cupom === (oferta.cupom || '') &&
			categoria === (oferta.categoria || '') &&
			Number(parcelas || 0) === Number(oferta.parcelas || 0) &&
			semJuros === !!oferta.parcela_sem_juros
		)
			return;
		const r = await pb.collection('ofertas').update(oferta.id, {
			descricao_curta: descricao,
			cupom,
			categoria,
			parcelas: Number(parcelas || 0),
			parcela_sem_juros: semJuros
		});
		Object.assign(oferta, r);
	}

	let timer: ReturnType<typeof setTimeout>;
	function agendarPrevia() {
		clearTimeout(timer);
		timer = setTimeout(atualizarPrevia, 350);
	}

	async function atualizarPrevia() {
		try {
			await salvarCampos();
			const r = await api('posts/previa', {
				oferta: oferta.id,
				modelo: modeloId,
				variacao,
				grupo: selecionados[0] || '',
				texto: modo === 'livre' ? textoLivre : ''
			});
			previa = r.texto;
			modeloNome = r.modelo_nome || '';
			avisosModelo = r.avisos || [];
			if (modo === 'modelo') {
				totalVariacoes = r.variacoes || 1;
				if (!textoLivre) textoLivre = r.base;
			}
		} catch (e) {
			previa = '';
			toast(erroMsg(e), 'error');
		}
	}

	// texto com IA (opcional, só no manual): a IA escreve com {campos}; o sistema põe preço, cupom e link
	let gerandoIa = $state(false);
	let iaUsada = $state(false);
	async function gerarIa(novo: boolean) {
		gerandoIa = true;
		try {
			await salvarCampos();
			const r = await api('ia/gerar', { oferta: oferta.id, novo });
			textoLivre = r.texto;
			modo = 'livre';
			iaUsada = true;
			await atualizarPrevia();
			if (r.limite)
				toast(
					`Texto com IA${r.reaproveitado ? ' (já gerado antes)' : ''} · ${r.uso}/${r.limite} no mês`,
					'info'
				);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			gerandoIa = false;
		}
	}

	function usarComoLivre() {
		api('posts/previa', { oferta: oferta.id, modelo: modeloId, variacao }).then((r) => {
			textoLivre = r.base;
			modo = 'livre';
			atualizarPrevia();
		});
	}

	function inserirCampo(c: string) {
		textoLivre = `${textoLivre}${textoLivre.endsWith('\n') || !textoLivre ? '' : ' '}{${c}}`;
		agendarPrevia();
	}

	async function confirmar(forcar = false) {
		if (!selecionados.length) return toast('Escolha ao menos um grupo.', 'warning');
		enviando = true;
		try {
			await salvarCampos();
			const corpo = {
				oferta: oferta.id,
				grupos: selecionados,
				quando: quandoModo === 'data' ? deInputLocal(dataHora) : quandoModo,
				modelo: modo === 'modelo' ? modeloId : '',
				texto: modo === 'livre' ? textoLivre : '',
				forcar
			};
			let r = await api('posts/agendar', corpo);
			if (r.confirmar_limite) {
				// passaria do limite diário do número: a pessoa decide
				const d = await decidirLimite(r.confirmar_limite);
				if (!d) return;
				r = await api('posts/agendar', { ...corpo, limite: d });
			}
			avisos = r.avisos || [];
			if (r.criados.length) {
				const prim = r.criados[0];
				toast(
					`${r.criados.length} post(s) na programação${r.criados.length === 1 ? ' para ' + dataHoraBR(prim.agendado_para) : ''}.`,
					'success'
				);
				onagendado?.();
				if (!avisos.length) open = false;
			} else if (!avisos.length) {
				toast('Nada foi agendado.', 'warning');
			}
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			enviando = false;
		}
	}

	const temDuplicata = $derived(avisos.some((a) => a.includes('já foi agendada')));
</script>

<Modal bind:open title="Agendar oferta" subtitle={oferta?.titulo} size="xl">
	{#if oferta}
		{#if ocupadoPor}
			<p
				class="mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-[13px]"
				style="background: var(--yellow-soft); color: var(--yellow)"
			>
				<Icon nome="lock" size={15} />
				{ocupadoPor} está editando esta oferta agora. Cuidado para não duplicar.
			</p>
		{/if}
		<div class="grid gap-5 lg:grid-cols-2">
			<div class="space-y-4">
				<div class="flex gap-3">
					{#if oferta.imagem_url}<Thumb
							src={oferta.imagem_url}
							class="h-20 w-20 shrink-0 rounded-xl object-cover"
						/>{/if}
					<div class="min-w-0 text-[13px]">
						<div class="line-clamp-2 font-semibold">{oferta.titulo}</div>
						<div class="mt-1">
							{#if oferta.preco_de > oferta.preco}<span class="text-fg-dim line-through">
									{brl(oferta.preco_de)}
								</span>{/if}
							<b class="ml-1 text-[15px]">{brl(oferta.preco)}</b>
							{#if oferta.desconto}<span class="ml-1 text-teal-text">
									-{Math.round(oferta.desconto)}%
								</span>{/if}
						</div>
						<div class="text-fg-dim">{oferta.loja} · comissão {oferta.comissao_taxa}%</div>
					</div>
				</div>

				<Field label="Descrição curta" hint="Aparece no campo {'{descricao_curta}'} do modelo.">
					<input
						class="input"
						bind:value={descricao}
						maxlength="300"
						placeholder="Ex.: som potente e bateria de 30h"
						oninput={agendarPrevia}
					/>
				</Field>
				<div>
					<span class="field-label">Parcelamento</span>
					<div class="flex items-center gap-2">
						<input
							class="input w-20"
							type="number"
							min="0"
							max="24"
							bind:value={parcelas}
							oninput={agendarPrevia}
						/>
						<span class="text-[13px] text-fg-dim">x</span>
						<label class="ml-2 flex items-center gap-2 text-[13px]">
							<input type="checkbox" bind:checked={semJuros} onchange={agendarPrevia} /> sem juros
						</label>
					</div>
					<p class="field-hint">Ex.: 10 = “10x de R$ …”. 0 = sem parcelamento.</p>
				</div>
				<div class="grid grid-cols-2 gap-3">
					<Field label="Cupom">
						<input
							class="input"
							bind:value={cupom}
							maxlength="60"
							placeholder="opcional"
							oninput={agendarPrevia}
						/>
					</Field>
					<Field label="Categoria">
						<select
							class="input"
							bind:value={categoria}
							onchange={() => {
								selecionarDaCategoria();
								atualizarPrevia();
							}}
						>
							<option value="">Sem categoria</option>
							{#each categorias as c (c.id)}<option value={c.id}>{c.nome}</option>{/each}
						</select>
					</Field>
				</div>

				<div>
					<span class="field-label">Publicar em</span>
					{#if !categoria}
						<p class="mb-2 text-[12.5px] text-yellow">Escolha a categoria — ela define o canal.</p>
					{:else if !catAtual?.destinos?.length}
						<p class="mb-2 text-[12.5px] text-yellow">
							“{catAtual?.nome}” ainda não tem canal. Configure em
							<a href="/categorias">Categorias</a> ou marque abaixo.
						</p>
					{:else}
						<p class="mb-2 text-[12.5px] text-fg-dim">
							Canal da categoria “{catAtual.nome}” já marcado. Pode ajustar só para este post.
						</p>
					{/if}
					{#if !grupos.length}
						<p class="text-[13px] text-fg-dim">
							Nenhum grupo ativo. Ative em <a href="/whatsapp">WhatsApp e grupos</a>.
						</p>
					{:else}
						<div class="flex flex-wrap gap-2">
							{#each grupos as g (g.id)}
								<label class="chip {selecionados.includes(g.id) ? 'on' : ''}">
									<input type="checkbox" class="sr-only" value={g.id} bind:group={selecionados} />
									<Icon nome={g.tipo === 'canal' ? 'canal' : 'whatsapp'} size={13} />
									{g.nome}
								</label>
							{/each}
						</div>
					{/if}
				</div>

				<div>
					<span class="field-label">Quando</span>
					<div class="flex flex-wrap gap-2">
						<label class="chip {quandoModo === 'proximo' ? 'on' : ''}">
							<input type="radio" class="sr-only" value="proximo" bind:group={quandoModo} />Próximo
							horário livre
						</label>
						<label class="chip {quandoModo === 'agora' ? 'on' : ''}">
							<input type="radio" class="sr-only" value="agora" bind:group={quandoModo} />Agora
						</label>
						<label class="chip {quandoModo === 'data' ? 'on' : ''}">
							<input type="radio" class="sr-only" value="data" bind:group={quandoModo} />Escolher
							data
						</label>
					</div>
					{#if quandoModo === 'data'}
						<input class="input mt-2" type="datetime-local" bind:value={dataHora} />
					{:else if quandoModo === 'proximo'}
						<p class="field-hint">
							Respeita a janela {appState.config?.envio_inicio}–{appState.config?.envio_fim} e o intervalo
							de cada grupo.
						</p>
					{/if}
				</div>
			</div>

			<div class="space-y-3">
				<div class="flex flex-wrap items-center gap-2">
					<label class="chip {modo === 'modelo' ? 'on' : ''}">
						<input
							type="radio"
							class="sr-only"
							value="modelo"
							bind:group={modo}
							onchange={atualizarPrevia}
						/><Icon nome="modelos" size={13} />Modelo pronto
					</label>
					<label class="chip {modo === 'livre' ? 'on' : ''}">
						<input
							type="radio"
							class="sr-only"
							value="livre"
							bind:group={modo}
							onchange={atualizarPrevia}
						/><Icon nome="pencil" size={13} />Editar texto
					</label>
					{#if appState.ia}
						<button
							class="chip"
							disabled={gerandoIa}
							title="Escreve um texto novo para este produto (preço, cupom e link são preenchidos pelo sistema)"
							onclick={() => gerarIa(!!iaUsada)}
						>
							<Icon nome="ia" size={13} />
							{gerandoIa ? 'Escrevendo…' : iaUsada ? 'Gerar outro com IA' : 'Gerar com IA'}
						</button>
					{/if}
				</div>

				{#if modo === 'modelo'}
					<div class="flex gap-2">
						<select
							class="input"
							bind:value={modeloId}
							onchange={() => {
								variacao = 0;
								atualizarPrevia();
							}}
						>
							<option value="">Automático (sorteio entre os compatíveis)</option>
							{#each modelos as m (m.id)}<option value={m.id}>
									{m.nome}{m.padrao ? ' (padrão)' : ''}
								</option>{/each}
						</select>
						{#if totalVariacoes > 1}
							<button
								class="btn btn-ghost shrink-0"
								title="Ver outra variação (no envio é sorteada)"
								onclick={() => {
									variacao = (variacao + 1) % totalVariacoes;
									atualizarPrevia();
								}}
							>
								<Icon nome="shuffle" size={15} />
								{variacao + 1}/{totalVariacoes}
							</button>
						{/if}
					</div>
					{#if !modeloId && modeloNome}
						<p class="field-hint">
							Prévia com “{modeloNome}”. No envio, o sorteio escolhe entre os modelos cuja promessa
							esta oferta cumpre.
						</p>
					{:else if totalVariacoes > 1}<p class="field-hint">
							No envio, uma das {totalVariacoes} variações é sorteada para cada grupo.
						</p>{/if}
					{#if avisosModelo.length}
						<div
							class="rounded-lg px-3 py-2 text-[12.5px]"
							style="background: var(--yellow-soft); color: var(--yellow)"
						>
							<b>O texto promete algo que esta oferta não cumpre:</b>
							{#each avisosModelo as a}<div>• {a}</div>{/each}
						</div>
					{/if}
					<button class="btn btn-ghost btn-sm" onclick={usarComoLivre}>
						<Icon nome="pencil" size={13} /> Partir deste texto e editar
					</button>
				{:else}
					<textarea
						class="input mono min-h-[180px] text-[13px]"
						bind:value={textoLivre}
						oninput={agendarPrevia}></textarea>
					<div class="flex flex-wrap gap-1.5">
						{#each CAMPOS as c (c)}<button
								class="btn btn-ghost btn-sm"
								onclick={() => inserirCampo(c)}
							>
								{'{' + c + '}'}
							</button>{/each}
					</div>
					<p class="field-hint">
						Linha com campo vazio (ex.: sem cupom) some sozinha. O link sempre vai no post.
					</p>
				{/if}

				<div>
					<span class="field-label">Prévia (como chega no WhatsApp)</span>
					<div class="rounded-2xl p-3" style="background: #0b141a">
						<div
							class="ml-auto max-w-[95%] rounded-xl rounded-tr-sm px-3 py-2 text-[13.5px] leading-snug break-words whitespace-pre-wrap"
							style="background: #005c4b; color: #e9edef"
						>
							{@html formatarWhatsApp(previa || '…')}
						</div>
					</div>
					<p class="field-hint">O link real (com rastreio de cliques) é gerado ao agendar.</p>
				</div>
			</div>
		</div>

		{#if avisos.length}
			<div
				class="mt-4 space-y-1 rounded-lg px-3 py-2 text-[13px]"
				style="background: var(--yellow-soft); color: var(--yellow)"
			>
				{#each avisos as a}<p>• {a}</p>{/each}
			</div>
		{/if}
	{/if}
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (open = false)}>Fechar</button>
		{#if temDuplicata}
			<button class="btn btn-ghost" disabled={enviando} onclick={() => confirmar(true)}>
				Agendar mesmo assim
			</button>
		{/if}
		<button
			class="btn"
			disabled={enviando || !selecionados.length}
			onclick={() => confirmar(false)}
		>
			<Icon nome="fila" size={15} />
			{enviando ? 'Agendando…' : `Agendar em ${selecionados.length} grupo(s)`}
		</button>
	{/snippet}
</Modal>
