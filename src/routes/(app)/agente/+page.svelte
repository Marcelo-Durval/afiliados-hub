<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, ehDono, podeEditar, noPlano } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg, dataHoraBR, relativo } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Paginacao from '$lib/components/ui/Paginacao.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/**
	 * Agente de IA (operador): de tempos em tempos confere a fila de cada canal e,
	 * se faltar post, busca ofertas, categoriza e agenda sozinho.
	 */
	type Canal = {
		id: string;
		nome: string;
		horas: number;
		ate: string;
		agendados: number;
		categorias: string[];
	};
	type Situacao = {
		ativo: boolean;
		no_plano: boolean;
		com_ia: boolean;
		provedor: string;
		modelo_agente?: string;
		modelo_legendas?: string;
		rodando: boolean;
		pedido: boolean;
		ultima: string;
		proxima: string;
		horizonte: number;
		canais: Canal[];
	};

	const SUGESTOES: Record<string, string[]> = {
		claude: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
		gemini: ['gemini-pro-latest', 'gemini-flash-latest'],
		openai: ['gpt-5', 'gpt-5-mini'],
		openrouter: ['anthropic/claude-sonnet-5.5', 'google/gemini-pro-latest', 'openai/gpt-5']
	};

	const PROVEDOR: Record<string, string> = {
		claude: 'Claude',
		gemini: 'Gemini',
		openai: 'OpenAI',
		openrouter: 'OpenRouter'
	};
	const GATILHO: Record<string, string> = {
		agenda: 'Agendada',
		urgente: 'Fila quase vazia',
		manual: 'Manual'
	};
	const STATUS: Record<string, { rotulo: string; cor: string }> = {
		ok: { rotulo: 'Concluída', cor: 'text-teal' },
		nada: { rotulo: 'Nada a fazer', cor: 'text-fg-dim' },
		parcial: { rotulo: 'Parcial', cor: 'text-yellow' },
		erro: { rotulo: 'Erro', cor: 'text-red' }
	};
	const ETAPA: Record<string, string> = {
		inicio: 'Início',
		diagnostico: 'Diagnóstico',
		estoque: 'Estoque',
		busca: 'Busca',
		categorizacao: 'Categorização',
		selecao: 'Seleção',
		agenda: 'Agenda',
		texto: 'Texto',
		ia: 'IA',
		alerta: 'Alerta',
		erro: 'Erro'
	};

	let sit = $state<Situacao | null>(null);
	let cfg = $state<Record<string, any> | null>(null);
	let execucoes = $state<any[]>([]);
	let totalExec = $state(0);
	let pagina = $state(1);
	const POR_PAGINA = 15;
	let aberta = $state<string>('');
	let salvando = $state(false);
	let pedindo = $state(false);
	let carregado = $state(false);
	let timer: ReturnType<typeof setInterval> | undefined;
	let seq = 0;

	const dono = $derived(ehDono());
	const liberado = $derived(noPlano('agente') && sit?.no_plano !== false);

	async function carregarSituacao() {
		try {
			sit = await api<Situacao>('agente');
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function carregarExecucoes() {
		const meu = ++seq;
		try {
			const r = await pb
				.collection('agente_execucoes')
				.getList(pagina, POR_PAGINA, { sort: '-created' });
			if (meu !== seq) return;
			execucoes = r.items;
			totalExec = r.totalItems;
			if (!aberta && r.items.length && pagina === 1) aberta = r.items[0].id;
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function carregarConfig() {
		try {
			const l = await pb.collection('configuracoes').getList(1, 1);
			cfg = l.items[0] || null;
		} catch (_) {
			/* analista/editor sem acesso aos campos: só a situação */
		}
	}

	onMount(async () => {
		pb.autoCancellation(false);
		await Promise.all([carregarSituacao(), carregarExecucoes(), carregarConfig()]);
		carregado = true;
		pb.collection('agente_execucoes')
			.subscribe('*', () => {
				carregarExecucoes();
				carregarSituacao();
			})
			.catch(() => {});
		// enquanto há pedido/execução em andamento, confere de perto
		timer = setInterval(() => {
			if (sit?.pedido || sit?.rodando) carregarSituacao();
		}, 8000);
	});
	onDestroy(() => {
		if (timer) clearInterval(timer);
		pb.collection('agente_execucoes')
			.unsubscribe('*')
			.catch(() => {});
	});

	async function rodar(modo: 'executar' | 'simular') {
		pedindo = true;
		try {
			await api('agente/rodar', { modo });
			toast(
				modo === 'simular'
					? 'Simulação pedida. Em até 1 minuto o resultado aparece no diário.'
					: 'Execução pedida. Em até 1 minuto o agente começa.',
				'success'
			);
			await carregarSituacao();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			pedindo = false;
		}
	}

	async function salvar(parcial?: Record<string, any>) {
		if (!cfg) return;
		salvando = true;
		try {
			const dados = parcial || {
				agente_modo: cfg.agente_modo,
				agente_intervalo_horas: Number(cfg.agente_intervalo_horas) || 3,
				agente_horizonte_horas: Number(cfg.agente_horizonte_horas) || 12,
				agente_max_posts: Number(cfg.agente_max_posts) || 30,
				agente_max_buscas: Number(cfg.agente_max_buscas) || 0,
				agente_desconto_min: Number(cfg.agente_desconto_min) || 0,
				agente_comissao_min: Number(cfg.agente_comissao_min) || 0,
				agente_repetir_dias: Number(cfg.agente_repetir_dias) || 0,
				agente_texto_ia: !!cfg.agente_texto_ia,
				agente_instrucoes: cfg.agente_instrucoes || '',
				agente_modelo: (cfg.agente_modelo || '').trim()
			};
			cfg = await pb.collection('configuracoes').update(cfg.id, dados);
			if (appState.config) Object.assign(appState.config, dados);
			toast(
				parcial
					? cfg?.agente_ativo
						? 'Agente ligado.'
						: 'Agente desligado.'
					: 'Parâmetros do agente salvos.',
				'success'
			);
			await carregarSituacao();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			salvando = false;
		}
	}

	function alternar() {
		if (!cfg) return;
		const novo = !cfg.agente_ativo;
		if (
			novo &&
			!confirm(
				'Ligar o agente? Enquanto ele estiver ligado, a busca automática e o modo automático ficam a cargo dele.'
			)
		)
			return;
		salvar({ agente_ativo: novo });
	}

	const cor = (h: number, horizonte: number) =>
		h >= horizonte ? 'var(--teal)' : h >= horizonte / 3 ? 'var(--yellow)' : 'var(--red)';
	const largura = (h: number, horizonte: number) =>
		`${Math.max(2, Math.min(100, (h / Math.max(1, horizonte)) * 100))}%`;
	const fmtHoras = (h: number) =>
		h <= 0 ? 'vazia' : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(h < 10 ? 1 : 0)}h`;
</script>

<svelte:head><title>Agente de IA</title></svelte:head>

<PageHeader
	title="Agente de IA"
	subtitle="Busca ofertas, categoriza e agenda sozinho para a fila dos canais nunca ficar vazia."
>
	{#snippet actions()}
		{#if podeEditar() && liberado}
			<button
				class="btn btn-ghost"
				disabled={pedindo || sit?.pedido || sit?.rodando}
				onclick={() => rodar('simular')}
				title="Mostra o que o agente faria agora, sem gravar nada"
			>
				<Icon nome="eye" size={15} /> Simular agora
			</button>
			<button
				class="btn"
				disabled={pedindo || sit?.pedido || sit?.rodando}
				onclick={() => rodar('executar')}
			>
				<Icon nome="ia" size={15} /> Rodar agora
			</button>
		{/if}
	{/snippet}
</PageHeader>

{#if !carregado}
	<div class="card card-pad text-[13px] text-fg-dim">Carregando…</div>
{:else if sit}
	{#if !liberado}
		<div class="card card-pad mb-4 text-[13px]">
			O agente de IA não faz parte do seu plano. Fale com quem vendeu para fazer upgrade.
		</div>
	{/if}

	<div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
		<div class="min-w-0 space-y-4">
			<!-- situação -->
			<section class="card card-pad">
				<div class="flex flex-wrap items-center gap-3">
					<span
						class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
						style="background: rgba(var(--accent-rgb), .12); color: var(--accent)"
					>
						<Icon nome="robo" size={20} />
					</span>
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-[15px] font-semibold">
								{sit.ativo ? 'Ligado' : 'Desligado'}
							</span>
							{#if sit.rodando}
								<span class="chip on">Trabalhando agora…</span>
							{:else if sit.pedido}
								<span class="chip on">Na fila para rodar (até 1 min)</span>
							{/if}
							{#if cfg?.agente_modo === 'simular'}
								<span class="chip">Só simula</span>
							{/if}
						</div>
						<p class="mt-0.5 text-[12px] text-fg-dim">
							{#if sit.com_ia}
								Decide com {PROVEDOR[sit.provedor] || sit.provedor}.
							{:else}
								Sem chave de IA: segue pelas regras (palavras da categoria e nota das ofertas).
								{#if dono}<a class="underline" href="/configuracoes">Configurar IA</a>{/if}
							{/if}
						</p>
					</div>
					{#if dono && cfg && liberado}
						<button
							class="btn {cfg.agente_ativo ? 'btn-ghost' : ''}"
							disabled={salvando}
							onclick={alternar}
						>
							{cfg.agente_ativo ? 'Desligar' : 'Ligar agente'}
						</button>
					{/if}
				</div>
				<div class="mt-4 grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-4">
					<div>
						<div class="text-fg-dim">Última execução</div>
						<div class="font-semibold">{sit.ultima ? relativo(sit.ultima) : '—'}</div>
					</div>
					<div>
						<div class="text-fg-dim">Próxima</div>
						<div class="font-semibold">
							{sit.ativo && sit.proxima ? dataHoraBR(sit.proxima) : '—'}
						</div>
					</div>
					<div>
						<div class="text-fg-dim">Meta de fila</div>
						<div class="font-semibold">{sit.horizonte}h por canal</div>
					</div>
					<div>
						<div class="text-fg-dim">Intervalo</div>
						<div class="font-semibold">a cada {cfg?.agente_intervalo_horas || 3}h</div>
					</div>
				</div>
				{#if sit.ativo}
					<p class="mt-3 text-[12px] text-fg-dim">
						Com o agente ligado, a busca automática e o modo automático ficam a cargo dele. Se algum
						canal ficar quase sem fila, ele roda antes da hora.
					</p>
				{/if}
			</section>

			<!-- cobertura dos canais -->
			<section class="card card-pad">
				<div class="mb-3 flex items-baseline justify-between gap-2">
					<h2 class="text-[14px] font-semibold">Fila dos canais</h2>
					<span class="text-[12px] text-fg-dim">meta: {sit.horizonte}h</span>
				</div>
				{#if !sit.canais.length}
					<p class="text-[13px] text-fg-dim">
						Nenhum canal ativo recebe de categoria. Em
						<a class="underline" href="/categorias">Categorias e canais</a>, escolha o canal de cada
						categoria.
					</p>
				{:else}
					<ul class="space-y-3">
						{#each sit.canais as c (c.id)}
							<li>
								<div class="flex items-baseline justify-between gap-2 text-[13px]">
									<span class="min-w-0 truncate font-medium">{c.nome}</span>
									<span class="shrink-0 text-[12px] text-fg-dim">
										{c.agendados} na fila ·
										<b style="color: {cor(c.horas, sit.horizonte)}">{fmtHoras(c.horas)}</b>
									</span>
								</div>
								<div class="mt-1 h-2 overflow-hidden rounded-full bg-surface-5">
									<div
										class="h-full rounded-full transition-all"
										style="width: {largura(c.horas, sit.horizonte)}; background: {cor(
											c.horas,
											sit.horizonte
										)}"
									></div>
								</div>
								<div class="mt-0.5 truncate text-[11px] text-fg-dim">
									{c.categorias.join(' · ')}
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<!-- diário -->
			<section class="card card-pad">
				<h2 class="mb-3 text-[14px] font-semibold">Diário do agente</h2>
				{#if !execucoes.length}
					<EmptyState
						icon="ia"
						title="Nenhuma execução ainda"
						text="Use “Simular agora” para ver o que o agente faria, sem gravar nada."
					/>
				{:else}
					<ul class="divide-y divide-[var(--border)]">
						{#each execucoes as x (x.id)}
							{@const st = STATUS[x.status] || STATUS.ok}
							<li class="py-2.5">
								<button
									class="flex w-full items-start gap-3 text-left"
									onclick={() => (aberta = aberta === x.id ? '' : x.id)}
								>
									<span class="mt-0.5 text-[12px] font-semibold {st.cor} w-[86px] shrink-0">
										{st.rotulo}
									</span>
									<span class="min-w-0 flex-1">
										<span class="block text-[13px]">{x.resumo}</span>
										<span class="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-fg-dim">
											<span>{dataHoraBR(x.created)}</span>
											<span>· {GATILHO[x.gatilho] || x.gatilho}</span>
											{#if x.modo === 'simular'}<span>· simulação</span>{/if}
											{#if x.chamadas_ia}<span>· {x.chamadas_ia} chamada(s) de IA</span>{/if}
											<span>· {x.duracao_seg}s</span>
										</span>
									</span>
									<Icon
										nome="chevron"
										size={15}
										class="mt-0.5 shrink-0 text-fg-dim transition {aberta === x.id
											? '-rotate-90'
											: 'rotate-90'}"
									/>
								</button>
								{#if aberta === x.id}
									<ol class="mt-2 space-y-1.5 border-l-2 border-[var(--border)] pl-3 sm:ml-[98px]">
										{#each x.passos || [] as p, i (i)}
											<li class="text-[12px]">
												<span
													class="font-semibold {p.etapa === 'alerta' || p.etapa === 'erro'
														? 'text-red'
														: p.etapa === 'ia'
															? 'text-yellow'
															: ''}"
												>
													{ETAPA[p.etapa] || p.etapa}:
												</span>
												<span class="text-fg-dim">{p.texto}</span>
											</li>
										{/each}
									</ol>
								{/if}
							</li>
						{/each}
					</ul>
					<Paginacao
						{pagina}
						total={totalExec}
						porPagina={POR_PAGINA}
						onmudar={(p: number) => {
							pagina = p;
							carregarExecucoes();
						}}
					/>
				{/if}
			</section>
		</div>

		<!-- parâmetros -->
		<aside class="min-w-0">
			{#if dono && cfg}
				<form
					class="card card-pad space-y-3 lg:sticky lg:top-4"
					onsubmit={(e) => {
						e.preventDefault();
						salvar();
					}}
				>
					<h2 class="text-[14px] font-semibold">Parâmetros</h2>
					<Field
						label="Instruções para a IA"
						hint="Em português, como falaria com um funcionário. Ex.: “priorize itens até R$ 100, evite roupas, poste mais casa e cozinha à noite”."
					>
						<textarea
							class="input min-h-[96px]"
							maxlength="2000"
							bind:value={cfg.agente_instrucoes}
							placeholder="Opcional"></textarea>
					</Field>
					<Field
						label="Modelo do agente (opcional)"
						hint={`Vazio = o mesmo das legendas (${sit?.modelo_legendas || 'padrão'}). Útil para deixar as legendas num modelo barato e o agente num mais forte. Precisa ser do mesmo provedor (${PROVEDOR[sit?.provedor || ''] || 'configurado em Configurações'}).`}
					>
						<input
							class="input mono"
							list="sugestoes-modelo-agente"
							maxlength="200"
							bind:value={cfg.agente_modelo}
							placeholder={sit?.modelo_legendas || 'mesmo das legendas'}
						/>
						<datalist id="sugestoes-modelo-agente">
							{#each SUGESTOES[sit?.provedor || ''] || [] as m (m)}
								<option value={m}></option>
							{/each}
						</datalist>
					</Field>
					<div class="grid grid-cols-2 gap-3">
						<Field label="Rodar a cada (h)">
							<input
								class="input"
								type="number"
								min="1"
								max="24"
								bind:value={cfg.agente_intervalo_horas}
							/>
						</Field>
						<Field label="Fila mínima (h)" hint="Por canal">
							<input
								class="input"
								type="number"
								min="2"
								max="72"
								bind:value={cfg.agente_horizonte_horas}
							/>
						</Field>
						<Field label="Máx. posts por vez">
							<input
								class="input"
								type="number"
								min="1"
								max="200"
								bind:value={cfg.agente_max_posts}
							/>
						</Field>
						<Field label="Máx. buscas por vez" hint="0 = só usa a base">
							<input
								class="input"
								type="number"
								min="0"
								max="20"
								bind:value={cfg.agente_max_buscas}
							/>
						</Field>
						<Field label="Desconto mínimo (%)">
							<input
								class="input"
								type="number"
								min="0"
								max="99"
								bind:value={cfg.agente_desconto_min}
							/>
						</Field>
						<Field label="Comissão mínima (%)" hint="Shopee">
							<input
								class="input"
								type="number"
								min="0"
								max="99"
								step="0.5"
								bind:value={cfg.agente_comissao_min}
							/>
						</Field>
					</div>
					<Field
						label="Não repetir no mesmo canal por (dias)"
						hint="0 = pode repetir (a trava de duplicados da Programação continua valendo)"
					>
						<input
							class="input"
							type="number"
							min="0"
							max="90"
							bind:value={cfg.agente_repetir_dias}
						/>
					</Field>
					<Field label="Modo">
						<select class="input" bind:value={cfg.agente_modo}>
							<option value="executar">Executar (agenda de verdade)</option>
							<option value="simular">Só simular (mostra no diário, não grava)</option>
						</select>
					</Field>
					<label class="flex items-start gap-2 text-[13px]">
						<input type="checkbox" class="mt-0.5" bind:checked={cfg.agente_texto_ia} />
						<span>
							Escrever o texto de cada post com IA
							<span class="block text-[11px] text-fg-dim">
								Usa o texto com IA da configuração (gasta mais). Desligado: usa o modelo de post.
							</span>
						</span>
					</label>
					<button class="btn w-full" disabled={salvando}>
						{salvando ? 'Salvando…' : 'Salvar parâmetros'}
					</button>
				</form>
			{:else}
				<div class="card card-pad text-[13px] text-fg-dim">
					Só o dono da conta altera os parâmetros do agente.
				</div>
			{/if}
		</aside>
	</div>
{/if}
