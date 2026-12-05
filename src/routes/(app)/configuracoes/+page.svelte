<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import Ajuda from '$lib/components/ui/Ajuda.svelte';
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, noPlano, carregarPlataformas } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg, dataHoraBR } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';

	let cfg = $state<any>(null);
	let temSecret = $state(false);
	let novoSecret = $state('');
	let temToken = $state(false);
	let temChaveIa = $state(false);
	let novaChaveIa = $state('');
	let temChaveGemini = $state(false);
	let novaChaveGemini = $state('');
	let modelosGemini = $state<{ id: string; nome: string; descricao: string }[]>([]);
	let temChaveOpenai = $state(false);
	let novaChaveOpenai = $state('');
	let modelosOpenai = $state<{ id: string; nome: string; descricao: string }[]>([]);
	async function carregarModelosOpenai() {
		carregandoModelos = true;
		try {
			if (novaChaveOpenai.trim()) {
				await api('segredos', { openai_key: novaChaveOpenai.trim() });
				novaChaveOpenai = '';
				temChaveOpenai = true;
			}
			modelosOpenai = await api('ia/modelos-openai');
			if (!modelosOpenai.length)
				toast('A chave não tem modelos de texto da OpenAI liberados.', 'warning');
			else toast(`${modelosOpenai.length} modelo(s) da OpenAI disponíveis.`, 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			carregandoModelos = false;
		}
	}
	let carregandoModelos = $state(false);
	let temChaveOpenrouter = $state(false);
	let novaChaveOpenrouter = $state('');
	let modelosOpenrouter = $state<{ id: string; nome: string; descricao: string }[]>([]);
	async function carregarModelosOpenrouter() {
		carregandoModelos = true;
		try {
			if (novaChaveOpenrouter.trim()) {
				await api('segredos', { openrouter_key: novaChaveOpenrouter.trim() });
				novaChaveOpenrouter = '';
				temChaveOpenrouter = true;
			}
			modelosOpenrouter = await api('ia/modelos-openrouter');
			toast(
				`${modelosOpenrouter.length} modelo(s) no OpenRouter — digite no campo para filtrar.`,
				'success'
			);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			carregandoModelos = false;
		}
	}
	async function carregarModelosGemini() {
		carregandoModelos = true;
		try {
			if (novaChaveGemini.trim()) {
				await api('segredos', { gemini_key: novaChaveGemini.trim() });
				novaChaveGemini = '';
				temChaveGemini = true;
			}
			modelosGemini = await api('ia/modelos-gemini');
			if (!modelosGemini.length)
				toast('A chave não tem modelos de texto do Gemini liberados.', 'warning');
			else toast(`${modelosGemini.length} modelo(s) do Gemini disponíveis.`, 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			carregandoModelos = false;
		}
	}
	let novoToken = $state('');
	let testandoNtfy = $state(false);
	let salvando = $state(false);
	let testando = $state(false);
	let rodando = $state(false);
	let google = $state<{
		client_id: string;
		configurado: boolean;
		redirect: string;
		origem: string;
	} | null>(null);
	let googleId = $state('');
	let googleSecret = $state('');
	let salvandoGoogle = $state(false);
	let conferindo = $state(false);
	let ml = $state<any>(null);
	let novoSecretMl = $state('');
	let linkEtiqueta = $state('');
	let conectandoMl = $state(false);
	let testandoMl = $state(false);
	let temSecretAmazon = $state(false);
	let novoSecretAmazon = $state('');
	let testandoAmazon = $state(false);
	const amazonPronta = $derived(!!appState.plataformas.find((p) => p.id === 'amazon')?.configurada);

	const ABAS_CFG = [
		['lojas', 'Lojas'],
		['busca', 'Automação clássica'],
		['envio', 'Envio'],
		['textos', 'Textos e IA'],
		['marca', 'Marca, vitrine e alertas'],
		['avisos', 'Avisos no celular']
	] as const;
	let aba = $state<string>('lojas');
	function irPara(id: string) {
		aba = id;
		const u = new URL(location.href);
		u.searchParams.set('aba', id);
		history.replaceState(null, '', u.pathname + u.search);
	}

	onMount(async () => {
		cfg = await pb.collection('configuracoes').getFirstListItem('');
		const seg = await api('segredos');
		temSecret = seg.shopee_secret;
		temToken = seg.ntfy_token;
		temChaveIa = seg.ia_key;
		temChaveGemini = seg.gemini_key;
		temChaveOpenai = seg.openai_key;
		temChaveOpenrouter = seg.openrouter_key;
		temSecretAmazon = seg.amazon_secret;
		carregarGoogle();
		carregarMl();
		// volta da autorização do Mercado Livre
		const q = new URLSearchParams(location.search);
		if (ABAS_CFG.some(([id]) => id === q.get('aba'))) aba = q.get('aba')!;
		if (q.get('ml')) {
			aba = 'lojas';
			const r = q.get('ml');
			if (r === 'ok') toast('Conta do Mercado Livre conectada.', 'success');
			else if (r === 'recusado') toast('A conexão com o Mercado Livre foi cancelada.', 'error');
			else toast(q.get('msg') || 'Não foi possível conectar o Mercado Livre.', 'error');
			history.replaceState(null, '', location.pathname + '?aba=lojas');
		}
	});

	async function carregarMl() {
		try {
			ml = await api('ml');
		} catch {
			ml = null;
		}
	}
	async function conectarMl() {
		conectandoMl = true;
		try {
			await pb
				.collection('configuracoes')
				.update(cfg.id, { ml_client_id: (cfg.ml_client_id || '').trim() });
			if (novoSecretMl.trim()) {
				await api('segredos', { ml_client_secret: novoSecretMl.trim() });
				novoSecretMl = '';
			}
			const r = await api('ml/conectar', {});
			location.href = r.url;
		} catch (e) {
			toast(erroMsg(e), 'error');
			conectandoMl = false;
		}
	}
	async function desconectarMl() {
		if (!confirm('Desconectar a conta do Mercado Livre? As ofertas do ML param de atualizar.'))
			return;
		await api('ml/desconectar', {});
		await carregarMl();
		carregarPlataformas();
	}
	async function testarMl() {
		testandoMl = true;
		try {
			const r = await api('plataformas/mercadolivre/testar', {});
			toast(r.exemplo, 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			testandoMl = false;
		}
	}
	async function salvarEtiqueta() {
		try {
			const r = await api('ml/etiqueta', { link: linkEtiqueta.trim() });
			linkEtiqueta = '';
			await carregarMl();
			carregarPlataformas();
			toast(`Etiqueta salva: ${r.matt_word}`, 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function carregarGoogle() {
		try {
			google = await api('google');
			googleId = google?.client_id || '';
		} catch {
			google = null;
		}
	}
	async function salvarGoogle() {
		salvandoGoogle = true;
		try {
			await api('google', { client_id: googleId.trim(), client_secret: googleSecret.trim() });
			googleSecret = '';
			await carregarGoogle();
			toast(
				googleId.trim() ? 'Login com Google ligado.' : 'Login com Google desligado.',
				'success'
			);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			salvandoGoogle = false;
		}
	}
	async function conferirAgora() {
		conferindo = true;
		try {
			const r = await api('alertas/verificar', {});
			toast(
				`${r.conferidos} produto(s) conferido(s), ${r.avisados} aviso(s) enviado(s).`,
				'success'
			);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			conferindo = false;
		}
	}

	/** Campos salvos pelo botão Salvar (os segredos vão à parte). */
	const CAMPOS = [
		'auto_ativo',
		'auto_desconto_min',
		'auto_comissao_min',
		'auto_so_queda',
		'auto_max_dia',
		'ntfy_ativo',
		'ntfy_url',
		'ntfy_topico',
		'ntfy_whatsapp',
		'ntfy_erros',
		'ntfy_vendas',
		'nome_empresa',
		'link_base',
		'shopee_app_id',
		'busca_ativa',
		'busca_palavras',
		'busca_desconto_min',
		'busca_comissao_min',
		'busca_intervalo_horas',
		'busca_ordem',
		'envio_inicio',
		'envio_fim',
		'envio_intervalo_min',
		'envio_pausa_min_seg',
		'envio_pausa_max_seg',
		'duplicata_horas',
		'envio_validar',
		'envio_tolerancia_pct',
		'busca_avaliacao_min',
		'busca_vendas_min',
		'busca_so_oficiais',
		'bloqueio_lojas',
		'bloqueio_palavras',
		'auto_score_min',
		'envio_max_dia',
		'envio_horarios',
		'busca_paginas',
		'busca_so_categorias',
		'parcelas_auto',
		'parcelas_max',
		'parcela_minima',
		'parcelas_sem_juros',
		'parcela_formato',
		'shopee_pix_desconto',
		'envio_intervalo_max',
		'envio_formato',
		'ia_ativa',
		'ia_modelo',
		'ia_provedor',
		'ia_modelo_gemini',
		'ia_modelo_openai',
		'ia_modelo_openrouter',
		'ia_tom',
		'ia_limite_mes',
		'cor_marca',
		'vitrine_ativa',
		'vitrine_titulo',
		'vitrine_texto',
		'aquecimento_ativo',
		'aquecimento_inicial',
		'aquecimento_passo',
		'ml_client_id',
		'busca_ml',
		'busca_amazon',
		'amazon_credential_id',
		'amazon_versao',
		'amazon_tag',
		'alertas_ativo',
		'alerta_queda_min',
		'alerta_max_cliente',
		'alerta_mensagem'
	];

	const retrato = (c: any) => (c ? JSON.stringify(CAMPOS.map((k) => c[k] ?? null)) : '');
	let salvo = $state('');
	const segredosNovos = $derived(
		[
			novaChaveGemini,
			novaChaveOpenai,
			novaChaveOpenrouter,
			novaChaveIa,
			novoToken,
			novoSecretAmazon,
			novoSecret
		].some((x) => x.trim())
	);
	/** Tem alteração que ainda não foi salva? */
	const sujo = $derived(!!cfg && (retrato(cfg) !== salvo || segredosNovos));
	$effect(() => {
		if (cfg && !salvo) salvo = retrato(cfg);
	});
	async function descartar() {
		cfg = await pb.collection('configuracoes').getFirstListItem('');
		salvo = retrato(cfg);
		novaChaveGemini = novaChaveOpenai = novaChaveOpenrouter = novaChaveIa = '';
		novoToken = novoSecretAmazon = novoSecret = '';
	}
	beforeNavigate((nav) => {
		if (sujo && !confirm('Há alterações não salvas nas Configurações. Sair mesmo assim?'))
			nav.cancel();
	});

	async function salvar() {
		salvando = true;
		try {
			const dados: Record<string, unknown> = {};
			for (const c of CAMPOS) dados[c] = cfg[c];
			if (Number(dados.envio_pausa_max_seg) < Number(dados.envio_pausa_min_seg))
				dados.envio_pausa_max_seg = dados.envio_pausa_min_seg;
			cfg = await pb.collection('configuracoes').update(cfg.id, dados);
			salvo = retrato(cfg);
			appState.config = cfg;
			if (novaChaveGemini.trim()) {
				await api('segredos', { gemini_key: novaChaveGemini.trim() });
				novaChaveGemini = '';
				temChaveGemini = true;
			}
			if (novaChaveOpenai.trim()) {
				await api('segredos', { openai_key: novaChaveOpenai.trim() });
				novaChaveOpenai = '';
				temChaveOpenai = true;
			}
			if (novaChaveOpenrouter.trim()) {
				await api('segredos', { openrouter_key: novaChaveOpenrouter.trim() });
				novaChaveOpenrouter = '';
				temChaveOpenrouter = true;
			}
			if (novaChaveIa.trim()) {
				await api('segredos', { ia_key: novaChaveIa.trim() });
				novaChaveIa = '';
				temChaveIa = true;
			}
			if (novoToken.trim()) {
				await api('segredos', { ntfy_token: novoToken.trim() });
				novoToken = '';
				temToken = true;
			}
			if (novoSecretAmazon.trim()) {
				await api('segredos', { amazon_secret: novoSecretAmazon.trim() });
				novoSecretAmazon = '';
				temSecretAmazon = true;
			}
			if (novoSecret.trim()) {
				await api('segredos', { shopee_secret: novoSecret.trim() });
				novoSecret = '';
				temSecret = true;
			}
			toast('Configurações salvas.', 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			salvando = false;
		}
	}

	async function enviarLogo(ev: Event) {
		const arq = (ev.currentTarget as HTMLInputElement).files?.[0];
		if (!arq) return;
		try {
			const fd = new FormData();
			fd.append('logo', arq);
			cfg = await pb.collection('configuracoes').update(cfg.id, fd);
			appState.config = cfg;
			toast('Logo atualizada.', 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	async function removerLogo() {
		cfg = await pb.collection('configuracoes').update(cfg.id, { logo: null });
		appState.config = cfg;
	}

	function gerarTopico() {
		const a = 'abcdefghijkmnpqrstuvwxyz23456789';
		const buf = new Uint32Array(14);
		crypto.getRandomValues(buf);
		cfg.ntfy_topico = 'ofertas-' + Array.from(buf, (n) => a[n % a.length]).join('');
	}

	async function testarNtfy() {
		testandoNtfy = true;
		try {
			await salvar();
			await api('ntfy/testar', {});
			toast('Aviso de teste enviado — confira o app ntfy.', 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			testandoNtfy = false;
		}
	}

	async function testar() {
		testando = true;
		try {
			await salvar();
			const r = await api('plataformas/shopee/testar', {});
			carregarPlataformas();
			toast(`Shopee OK${r.exemplo ? ` — exemplo: ${r.exemplo.slice(0, 50)}` : ''}`, 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			testando = false;
		}
	}

	async function testarAmazon() {
		testandoAmazon = true;
		try {
			await salvar();
			await carregarPlataformas();
			const r = await api('plataformas/amazon/testar', {});
			toast(`Amazon OK — ${r.exemplo.slice(0, 80)}`, 'success');
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			testandoAmazon = false;
		}
	}

	async function rodarBusca() {
		rodando = true;
		try {
			await salvar();
			const r = await api('busca-automatica/rodar', {});
			toast(r.mensagem, r.erros?.length ? 'warning' : 'success');
			cfg = await pb.collection('configuracoes').getOne(cfg.id);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			rodando = false;
		}
	}
</script>

<svelte:window
	onbeforeunload={(e) => {
		if (sujo) e.preventDefault();
	}}
/>

<PageHeader title="Configurações" subtitle="Lojas, busca automática, regras de envio e vitrine">
	{#snippet actions()}<button class="btn" disabled={salvando || !sujo} onclick={salvar}>
			{salvando ? 'Salvando…' : sujo ? 'Salvar' : 'Salvo'}
		</button>{/snippet}
</PageHeader>

{#if sujo}
	<div class="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-64">
		<div
			class="card flex items-center gap-3 px-4 py-2.5 shadow-2xl"
			style="background: var(--surface)"
			role="status"
		>
			<span class="h-2 w-2 shrink-0 rounded-full bg-[var(--yellow,#d97706)]"></span>
			<span class="text-[13px] font-semibold whitespace-nowrap">Alterações não salvas</span>
			<button class="btn btn-ghost btn-sm" disabled={salvando} onclick={descartar}>
				Descartar
			</button>
			<button class="btn btn-sm" disabled={salvando} onclick={salvar}>
				{salvando ? 'Salvando…' : 'Salvar'}
			</button>
		</div>
	</div>
{/if}

{#if appState.plano?.nome || appState.plano?.max_canais || appState.plano?.max_usuarios || appState.plano?.max_posts_dia}
	<section class="card mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 px-5 py-3 text-[13px]">
		<span class="font-semibold">Plano {appState.plano?.nome || 'contratado'}</span>
		{#if appState.plano?.max_canais}<span class="text-fg-dim">
				até {appState.plano.max_canais} canal(is)
			</span>{/if}
		{#if appState.plano?.max_usuarios}<span class="text-fg-dim">
				até {appState.plano.max_usuarios} usuário(s)
			</span>{/if}
		{#if appState.plano?.max_posts_dia}<span class="text-fg-dim">
				até {appState.plano.max_posts_dia} posts/dia
			</span>{/if}
		{#if !noPlano('automatico')}<span class="text-fg-dim">sem modo automático</span>{/if}
		{#if !noPlano('vendas')}<span class="text-fg-dim">sem relatório de vendas</span>{/if}
		{#if !noPlano('reserva')}<span class="text-fg-dim">sem número reserva</span>{/if}
	</section>
{/if}

{#if cfg}
	<nav
		class="-mx-4 mb-4 flex [scrollbar-width:none] gap-1 overflow-x-auto border-b border-line-soft px-4 sm:mx-0 sm:px-0"
		aria-label="Seções das configurações"
	>
		{#each ABAS_CFG as [id, rotulo] (id)}
			<button
				class="-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[13.5px] font-semibold whitespace-nowrap {aba ===
				id
					? 'border-accent text-accent'
					: 'border-transparent text-fg-muted hover:text-fg'}"
				onclick={() => irPara(id)}
			>
				{rotulo}
			</button>
		{/each}
	</nav>
	{#if aba === 'lojas'}
		<div class="grid items-start gap-4 lg:grid-cols-2">
			<section class="card card-pad space-y-3">
				<div class="flex items-center gap-2">
					<h2 class="section-title flex items-center gap-2">
						<PlataformaBadge id="shopee" curto /> Shopee
						<span class="text-[12px] font-normal text-fg-dim">Open API de afiliados</span>
						<Ajuda>
							No painel de afiliados da Shopee, menu Open API, peça o acesso e copie o App ID e o
							Secret.
						</Ajuda>
					</h2>
					{#if cfg.shopee_app_id && temSecret}<span class="text-teal">
							<Icon nome="circle-check" size={16} />
						</span>{/if}
				</div>

				<Field label="App ID">
					<input class="input mono" bind:value={cfg.shopee_app_id} autocomplete="off" />
				</Field>
				<Field
					label="Secret"
					hint={temSecret
						? 'Já configurado — preencha só para trocar.'
						: 'Fica guardado só no servidor; não aparece de novo.'}
				>
					<input
						class="input mono"
						type="password"
						bind:value={novoSecret}
						autocomplete="new-password"
						placeholder={temSecret ? '••••••••••••' : ''}
					/>
				</Field>
				<button class="btn btn-ghost" disabled={testando} onclick={testar}>
					<Icon nome="check" size={15} />
					{testando ? 'Testando…' : 'Salvar e testar conexão'}
				</button>
			</section>
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between">
					<h2 class="section-title flex items-center gap-2">
						<PlataformaBadge id="mercadolivre" curto /> Mercado Livre
						<Ajuda>
							Os dados (título, foto, preço e desconto) vêm da API oficial do Mercado Livre, que
							exige um app conectado à conta. O link de afiliado usa a sua etiqueta do Programa de
							Afiliados — o ML não tem API de afiliados nem Sub ID por canal (vendas só no portal
							deles).
						</Ajuda>
					</h2>
					{#if ml?.conectado && ml?.matt_word}<span class="text-teal">
							<Icon nome="check" size={16} />
						</span>{/if}
				</div>

				<details
					class="rounded-lg border border-line-soft px-3 py-2"
					open={!(ml?.conectado && ml?.matt_word)}
				>
					<summary class="cursor-pointer text-[12.5px] font-semibold text-fg-muted">
						Como configurar
					</summary>
					<ol class="mt-2 list-decimal space-y-1 pl-5 text-[12.5px] text-fg-muted">
						<li>
							Em <a
								href="https://developers.mercadolivre.com.br/devcenter"
								target="_blank"
								rel="noopener"
							>
								developers.mercadolivre.com.br → Minhas aplicações
							</a>, crie uma aplicação com a URI de redirect:
							<code class="mono break-all">
								{ml?.redirect || 'preencha o Endereço público em Geral'}
							</code>
						</li>
						<li>Cole o App ID e o Secret Key abaixo e clique em Conectar conta.</li>
						<li>
							No <a
								href="https://www.mercadolivre.com.br/afiliados/linkbuilder"
								target="_blank"
								rel="noopener"
							>
								Gerador de links
							</a> do portal de afiliados, gere um link de qualquer produto e cole em “Etiqueta”.
						</li>
					</ol>
				</details>
				<div class="grid gap-3 sm:grid-cols-2">
					<Field label="App ID">
						<input class="input mono" bind:value={cfg.ml_client_id} autocomplete="off" />
					</Field>
					<Field
						label="Secret Key"
						hint={ml?.tem_secret ? 'Já configurado — preencha só para trocar.' : ''}
					>
						<input
							class="input mono"
							type="password"
							bind:value={novoSecretMl}
							autocomplete="new-password"
							placeholder={ml?.tem_secret ? '••••••••••••' : ''}
						/>
					</Field>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					{#if ml?.conectado}
						<span class="text-[13px]">Conectado como <b>{ml.usuario || 'conta do ML'}</b></span>
						<button class="btn btn-ghost btn-sm" onclick={testarMl} disabled={testandoMl}>
							{testandoMl ? 'Testando…' : 'Testar'}
						</button>
						<button class="btn btn-ghost btn-sm" onclick={desconectarMl}>Desconectar</button>
					{:else}
						<button class="btn btn-sm" onclick={conectarMl} disabled={conectandoMl}>
							{conectandoMl ? 'Abrindo…' : 'Salvar e conectar conta'}
						</button>
					{/if}
				</div>
				<div class="space-y-2 border-t border-line-soft pt-3">
					<Field
						label="Etiqueta de afiliado"
						hint={ml?.matt_word
							? `Atual: ${ml.matt_word}${ml.matt_tool ? ' · ' + ml.matt_tool : ''}. Cole outro link para trocar.`
							: 'Cole um link gerado no Gerador de links (meli.la/… ou o link completo).'}
					>
						<div class="flex gap-2">
							<input
								class="input min-w-0 flex-1"
								bind:value={linkEtiqueta}
								placeholder="https://meli.la/…"
							/>
							<button class="btn btn-sm" onclick={salvarEtiqueta} disabled={!linkEtiqueta.trim()}>
								Salvar
							</button>
						</div>
					</Field>
					<p class="text-[12px] text-fg-dim">
						Para a busca automática também procurar no Mercado Livre, marque em
						<button class="text-accent underline" onclick={() => irPara('busca')}>
							Automação clássica
						</button>.
					</p>
				</div>
			</section>
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between">
					<h2 class="section-title flex items-center gap-2">
						<PlataformaBadge id="amazon" curto /> Amazon
						<Ajuda>
							Dados (título, foto, preço, desconto e nota) pela Creators API, a API oficial do
							Associados Amazon (substituiu a PA-API). O link leva a sua tag de associado. A Amazon
							só libera a API para contas com vendas qualificadas recentes, não informa comissão nem
							vendas, e não tem Sub ID por canal.
						</Ajuda>
					</h2>
					{#if amazonPronta}<span class="text-teal"><Icon nome="check" size={16} /></span>{/if}
				</div>

				<details class="rounded-lg border border-line-soft px-3 py-2" open={!amazonPronta}>
					<summary class="cursor-pointer text-[12.5px] font-semibold text-fg-muted">
						Como configurar
					</summary>
					<ol class="mt-2 list-decimal space-y-1 pl-5 text-[12.5px] text-fg-muted">
						<li>
							No <a href="https://associados.amazon.com.br" target="_blank" rel="noopener">
								Associados Amazon
							</a>, vá em Ferramentas → Creators API e crie uma credencial.
						</li>
						<li>
							Copie o Credential ID, o Secret (aparece uma vez só) e a versão da credencial (ex.:
							3.1).
						</li>
						<li>Informe a sua tag de associado do Brasil (termina em -20).</li>
					</ol>
				</details>
				<div class="grid gap-3 sm:grid-cols-2">
					<Field label="Credential ID">
						<input class="input mono" bind:value={cfg.amazon_credential_id} autocomplete="off" />
					</Field>
					<Field
						label="Credential Secret"
						hint={temSecretAmazon ? 'Já configurado — preencha só para trocar.' : ''}
					>
						<input
							class="input mono"
							type="password"
							bind:value={novoSecretAmazon}
							autocomplete="new-password"
							placeholder={temSecretAmazon ? '••••••••••••' : ''}
						/>
					</Field>
					<Field label="Versão da credencial" hint="Aparece junto da credencial no painel.">
						<select class="input" bind:value={cfg.amazon_versao}>
							{#each ['3.1', '2.1', '3.2', '3.3', '2.2', '2.3'] as v (v)}
								<option value={v}>{v}</option>
							{/each}
						</select>
					</Field>
					<Field label="Tag de associado">
						<input
							class="input mono"
							bind:value={cfg.amazon_tag}
							placeholder="minhaloja-20"
							autocomplete="off"
						/>
					</Field>
				</div>
				<button class="btn btn-sm" onclick={testarAmazon} disabled={testandoAmazon}>
					<Icon nome="check" size={15} />
					{testandoAmazon ? 'Testando…' : 'Salvar e testar conexão'}
				</button>
			</section>
		</div>
	{/if}
	{#if aba === 'busca'}
		<div
			class="card mb-4 flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center"
			style="border-color: rgba(var(--accent-rgb), .35)"
		>
			<span class="text-accent"><Icon nome="robo" size={20} /></span>
			<p class="min-w-0 flex-1 text-[13px] text-fg-muted">
				{#if cfg.agente_ativo}
					<b class="text-fg">O Agente de IA está ligado</b> e cuida da busca e do agendamento: as opções
					abaixo ficam paradas enquanto ele estiver ligado (os filtros de qualidade continuam valendo).
				{:else}
					<b class="text-fg">Prefira o Agente de IA.</b> Ele busca, categoriza e agenda para a fila de
					cada canal nunca ficar vazia — com ou sem chave de IA. Esta é a automação antiga, por regras
					fixas.
				{/if}
			</p>
			<a class="btn btn-sm shrink-0" href="/agente">
				{cfg.agente_ativo ? 'Ver o agente' : 'Conhecer o agente'}
			</a>
		</div>
		<div class="grid items-start gap-4 lg:grid-cols-2 {cfg.agente_ativo ? 'opacity-60' : ''}">
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between">
					<h2 class="section-title">Busca automática</h2>
					<label class="flex items-center gap-2 text-[13.5px]">
						<input type="checkbox" bind:checked={cfg.busca_ativa} /> Ligada
					</label>
				</div>
				<Field
					label="Palavras-chave"
					hint="Uma por linha (até 15). Vazio = ofertas em destaque da Shopee (o Mercado Livre só busca com palavra)."
				>
					<textarea
						class="input"
						bind:value={cfg.busca_palavras}
						placeholder={'fone bluetooth\nair fryer\nkit skincare'}></textarea>
				</Field>
				<Field label="Onde buscar">
					<div class="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]">
						<label class="flex items-center gap-2">
							<input type="checkbox" checked disabled /> Shopee
						</label>
						<label
							class="flex items-center gap-2"
							title={ml?.conectado ? '' : 'Conecte o Mercado Livre na aba Lojas'}
						>
							<input type="checkbox" bind:checked={cfg.busca_ml} disabled={!ml?.conectado} />
							Mercado Livre
							{#if !ml?.conectado}<span class="text-[11.5px] text-fg-dim">
									(não conectado)
								</span>{/if}
						</label>
						<label
							class="flex items-center gap-2"
							title={amazonPronta ? '' : 'Configure a Amazon na aba Lojas'}
						>
							<input type="checkbox" bind:checked={cfg.busca_amazon} disabled={!amazonPronta} />
							Amazon
							{#if !amazonPronta}<span class="text-[11.5px] text-fg-dim">
									(não configurada)
								</span>{/if}
						</label>
					</div>
				</Field>
				<div class="grid grid-cols-2 gap-3">
					<Field label="Desconto mínimo (%)">
						<input
							class="input"
							type="number"
							min="0"
							max="99"
							bind:value={cfg.busca_desconto_min}
						/>
					</Field>
					<Field
						label="Comissão mínima (%)"
						hint={cfg.busca_ml || cfg.busca_amazon ? 'Só Shopee (ML e Amazon não informam).' : ''}
					>
						<input
							class="input"
							type="number"
							min="0"
							max="99"
							step="0.5"
							bind:value={cfg.busca_comissao_min}
						/>
					</Field>
					<Field label="A cada (horas)">
						<input
							class="input"
							type="number"
							min="1"
							max="168"
							bind:value={cfg.busca_intervalo_horas}
						/>
					</Field>
					<Field label="Ordenar por">
						<select class="input" bind:value={cfg.busca_ordem}>
							<option value="mais_vendidos">Mais vendidos</option>
							<option value="maior_comissao">Maior comissão</option>
							<option value="relevancia">Relevância</option>
							<option value="menor_preco">Menor preço</option>
						</select>
					</Field>
					<Field label="Avaliação mínima" hint={cfg.busca_ml ? 'Só Shopee.' : ''}>
						<input
							class="input"
							type="number"
							min="0"
							max="5"
							step="0.1"
							bind:value={cfg.busca_avaliacao_min}
						/>
					</Field>
					<Field label="Vendas mínimas" hint={cfg.busca_ml || cfg.busca_amazon ? 'Só Shopee.' : ''}>
						<input class="input" type="number" min="0" bind:value={cfg.busca_vendas_min} />
					</Field>
				</div>
				<label class="flex items-center gap-2 text-[13px]">
					<input type="checkbox" bind:checked={cfg.busca_so_oficiais} /> Só lojas oficiais
				</label>
				<label class="flex items-center gap-2 text-[13px]">
					<input type="checkbox" bind:checked={cfg.busca_so_categorias} /> Só categorias específicas (oferta
					que não se encaixa em nenhuma categoria não entra)
				</label>
				<Field
					label="Páginas por palavra"
					hint="Cada página traz até 50 ofertas da Shopee. Mais páginas = mais ofertas (e mais tempo de busca)."
				>
					<input class="input w-24" type="number" min="1" max="10" bind:value={cfg.busca_paginas} />
				</Field>
				<Field
					label="Palavras bloqueadas"
					hint="Separadas por vírgula. Oferta com uma delas no título não entra (ex.: réplica)."
				>
					<textarea class="input min-h-[60px]" bind:value={cfg.bloqueio_palavras}></textarea>
				</Field>
				<Field label="Lojas bloqueadas" hint="Separadas por vírgula (parte do nome da loja).">
					<textarea class="input min-h-[60px]" bind:value={cfg.bloqueio_lojas}></textarea>
				</Field>
				<div class="flex flex-wrap items-center gap-3">
					<button class="btn btn-ghost" disabled={rodando} onclick={rodarBusca}>
						<Icon nome="search" size={15} />
						{rodando ? 'Buscando…' : 'Buscar agora'}
					</button>
					{#if cfg.busca_ultima}<span class="text-[12px] text-fg-dim">
							Última: {dataHoraBR(cfg.busca_ultima)} — {cfg.busca_ultima_msg}
						</span>{/if}
				</div>
				<p class="text-[12px] text-fg-dim">
					As ofertas encontradas entram como “Novas” para a equipe aprovar — nada é enviado sem
					alguém agendar.
				</p>
			</section>
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between">
					<h2 class="section-title">Modo automático</h2>
					<label class="flex items-center gap-2 text-[13.5px]">
						<input
							type="checkbox"
							bind:checked={cfg.auto_ativo}
							disabled={!noPlano('automatico')}
						/>
						{noPlano('automatico') ? 'Ligado' : 'Fora do plano'}
					</label>
				</div>
				<p class="text-[12.5px] text-fg-dim">
					Depois de cada busca automática, as ofertas que passarem nestes filtros e tiverem
					categoria com canal entram sozinhas na fila do canal da categoria, no próximo horário
					livre. Sem isso, nada sai sem alguém agendar.
				</p>
				<div class="grid grid-cols-2 gap-3">
					<Field label="Desconto mínimo (%)">
						<input
							class="input"
							type="number"
							min="0"
							max="99"
							bind:value={cfg.auto_desconto_min}
						/>
					</Field>
					<Field
						label="Comissão mínima (%)"
						hint={ml?.conectado ? 'Não vale para o Mercado Livre.' : ''}
					>
						<input
							class="input"
							type="number"
							min="0"
							max="99"
							step="0.5"
							bind:value={cfg.auto_comissao_min}
						/>
					</Field>
					<Field label="Máximo por canal por dia">
						<input class="input" type="number" min="1" max="200" bind:value={cfg.auto_max_dia} />
					</Field>
					<Field label="Nota mínima (0–100)" hint="As de nota maior entram primeiro.">
						<input class="input" type="number" min="0" max="100" bind:value={cfg.auto_score_min} />
					</Field>
					<label class="mt-6 flex items-center gap-2 text-[13px]">
						<input type="checkbox" bind:checked={cfg.auto_so_queda} /> Só se o preço caiu
					</label>
				</div>
				<p class="text-[12px] text-fg-dim">
					Respeita a janela de envio, o intervalo de cada canal e a trava de não repetir oferta.
				</p>
			</section>
		</div>
	{/if}
	{#if aba === 'envio'}
		<div class="grid items-start gap-4 lg:grid-cols-2">
			<section class="card card-pad space-y-3">
				<h2 class="section-title">Envio</h2>
				<div class="grid grid-cols-2 gap-3">
					<Field label="Enviar a partir de">
						<input class="input" type="time" bind:value={cfg.envio_inicio} />
					</Field>
					<Field label="Até"><input class="input" type="time" bind:value={cfg.envio_fim} /></Field>
					<div class="col-span-2">
						<Field
							label="Horários de pico (opcional)"
							hint="Ex.: 08:00, 12:00, 19:00, 21:00 — cada canal recebe um post por horário (o canal pode ter os seus em WhatsApp e grupos). Vazio = janela + intervalo abaixo. Relatórios sugere os horários pelos cliques."
						>
							<input
								class="input"
								bind:value={cfg.envio_horarios}
								placeholder="08:00, 12:00, 19:00, 21:00"
							/>
						</Field>
					</div>
					<Field
						label="Intervalo entre posts — mín. (min)"
						hint="Para todos os canais (cada canal pode ter o seu em WhatsApp e grupos)."
					>
						<input
							class="input"
							type="number"
							min="1"
							max="1440"
							bind:value={cfg.envio_intervalo_min}
						/>
					</Field>
					<Field
						label="Intervalo — máx. (min)"
						hint="Cada post sorteia um tempo entre o mín. e o máx. — ex.: 15 e 25. Igual = fixo."
					>
						<input
							class="input"
							type="number"
							min="1"
							max="1440"
							bind:value={cfg.envio_intervalo_max}
						/>
					</Field>
					<div class="col-span-2">
						<span class="field-label">Formato do post</span>
						<div class="flex flex-wrap gap-2">
							{#each [['link_grande', 'Link com foto grande'], ['imagem', 'Foto + texto na legenda'], ['previa', 'Só texto (prévia pequena)']] as [v, rotulo] (v)}
								<label class="chip {(cfg.envio_formato || 'link_grande') === v ? 'on' : ''}">
									<input
										type="radio"
										class="sr-only"
										value={v}
										bind:group={cfg.envio_formato}
									/>{rotulo}
								</label>
							{/each}
						</div>
						<p class="field-hint">
							“Link com foto grande” mostra o cartão do produto com a foto em alta qualidade em cima
							do título e preço, como nos canais de ofertas conhecidos (precisa do WAHA com motor
							GOWS ou NOWEB; se não der, vai como texto com prévia comum). “Foto + legenda” manda a
							imagem como foto; texto acima de 1.000 caracteres vai como texto.
						</p>
					</div>
					<Field label="Não repetir oferta no grupo por (h)" hint="0 = sem trava.">
						<input class="input" type="number" min="0" max="720" bind:value={cfg.duplicata_horas} />
					</Field>
					<Field label="Pausa entre envios — mín. (s)">
						<input
							class="input"
							type="number"
							min="0"
							max="600"
							bind:value={cfg.envio_pausa_min_seg}
						/>
					</Field>
					<Field label="Pausa entre envios — máx. (s)">
						<input
							class="input"
							type="number"
							min="0"
							max="600"
							bind:value={cfg.envio_pausa_max_seg}
						/>
					</Field>
				</div>
				<p class="text-[12px] text-fg-dim">
					Um envio por vez, com “digitando…” e pausa aleatória entre um e outro — reduz o risco de o
					WhatsApp bloquear o número.
				</p>
				<div class="rounded-lg border border-line p-3">
					<span class="field-label">Proteção do número</span>
					<div class="grid grid-cols-2 gap-3">
						<Field
							label="Máximo de posts por dia"
							hint="Por número (0 = sem limite). Passou disso, o resto vai para amanhã."
						>
							<input
								class="input"
								type="number"
								min="0"
								max="2000"
								bind:value={cfg.envio_max_dia}
							/>
						</Field>
						<label class="mt-6 flex items-center gap-2 text-[13px]">
							<input type="checkbox" bind:checked={cfg.aquecimento_ativo} /> Aquecer número novo
						</label>
						{#if cfg.aquecimento_ativo}
							<Field label="Começa com (posts/dia)">
								<input
									class="input"
									type="number"
									min="1"
									max="500"
									bind:value={cfg.aquecimento_inicial}
								/>
							</Field>
							<Field label="Sobe por dia">
								<input
									class="input"
									type="number"
									min="1"
									max="500"
									bind:value={cfg.aquecimento_passo}
								/>
							</Field>
						{/if}
					</div>
					{#if cfg.aquecimento_ativo && cfg.aquecimento_inicio}
						<p class="field-hint">
							Número atual conectado em {dataHoraBR(cfg.aquecimento_inicio)}: hoje pode até {Math.min(
								cfg.envio_max_dia || 9999,
								(cfg.aquecimento_inicial || 10) +
									Math.floor(
										(Date.now() - new Date(cfg.aquecimento_inicio.replace(' ', 'T')).getTime()) /
											86400000
									) *
										(cfg.aquecimento_passo || 10)
							)} posts.
						</p>
					{:else if cfg.aquecimento_ativo}
						<p class="field-hint">
							O aquecimento começa sozinho quando um número novo é conectado.
						</p>
					{/if}
				</div>
				<div class="rounded-lg border border-line p-3">
					<label class="flex items-center gap-2 text-[13.5px] font-semibold">
						<input type="checkbox" bind:checked={cfg.envio_validar} /> Conferir o preço na loja antes
						de enviar
					</label>
					<p class="field-hint">
						Segundos antes de cada post: se o produto sumiu, a promoção acabou ou o preço subiu mais
						que a tolerância, o post não sai (e avisa). Se o preço caiu, o texto é atualizado.
					</p>
					<div class="mt-2 flex items-center gap-2 text-[13px]">
						Tolerância de alta <input
							class="input w-20 py-1"
							type="number"
							min="0"
							max="100"
							bind:value={cfg.envio_tolerancia_pct}
						/> %
					</div>
				</div>
			</section>
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between">
					<h2 class="section-title">Preço parcelado e Pix</h2>
					<label class="flex items-center gap-2 text-[13.5px]">
						<input type="checkbox" bind:checked={cfg.parcelas_auto} /> Automático
					</label>
				</div>
				<p class="text-[12.5px] text-fg-dim">
					As lojas não informam as parcelas pela API. Ligado, o sistema calcula para as ofertas sem
					parcelamento informado: até o máximo de parcelas, sem deixar a parcela abaixo do valor
					mínimo. Pode ser ajustado em cada oferta ao agendar.
				</p>
				<div class="grid grid-cols-2 gap-3">
					<Field label="Máximo de parcelas">
						<input class="input" type="number" min="2" max="24" bind:value={cfg.parcelas_max} />
					</Field>
					<Field label="Parcela mínima (R$)">
						<input class="input" type="number" min="0" step="1" bind:value={cfg.parcela_minima} />
					</Field>
				</div>
				<label class="flex items-center gap-2 text-[13px]">
					<input type="checkbox" bind:checked={cfg.parcelas_sem_juros} /> Sem juros
				</label>
				<div>
					<span class="field-label">Como aparece no post ({'{parcelamento}'})</span>
					<div class="flex flex-wrap gap-2">
						<label
							class="chip {cfg.parcela_formato === 'completo' || !cfg.parcela_formato ? 'on' : ''}"
						>
							<input
								type="radio"
								class="sr-only"
								value="completo"
								bind:group={cfg.parcela_formato}
							/>10x de R$ 29,90 sem juros
						</label>
						<label class="chip {cfg.parcela_formato === 'curto' ? 'on' : ''}">
							<input
								type="radio"
								class="sr-only"
								value="curto"
								bind:group={cfg.parcela_formato}
							/>10x R$ 29,90
						</label>
						<label class="chip {cfg.parcela_formato === 'ate' ? 'on' : ''}">
							<input type="radio" class="sr-only" value="ate" bind:group={cfg.parcela_formato} />em
							até 10x sem juros
						</label>
					</div>
				</div>
				<Field
					label="Desconto extra no Pix da Shopee (%)"
					hint={'A API da Shopee só informa o preço normal (o do cartão); o preço “no Pix” do app não vem. Com o %, o campo {preco_pix} mostra o preço no Pix (ex.: 5 → R$ 105,19 vira R$ 99,94). 0 = não mostra. Confira no app: o desconto do Pix pode variar.'}
				>
					<input
						class="input"
						type="number"
						min="0"
						max="30"
						step="0.5"
						bind:value={cfg.shopee_pix_desconto}
					/>
				</Field>
			</section>
		</div>
	{/if}
	{#if aba === 'textos'}
		<div class="grid items-start gap-4 lg:grid-cols-2">
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between">
					<h2 class="section-title">Texto com IA</h2>
					<label class="flex items-center gap-2 text-[13.5px]">
						<input type="checkbox" bind:checked={cfg.ia_ativa} disabled={!noPlano('ia')} />
						{noPlano('ia') ? 'Ligado' : 'Fora do plano'}
					</label>
				</div>
				<p class="text-[12.5px] text-fg-dim">
					Opcional e só no agendamento manual (botão “Gerar com IA”, ou a opção no agendamento em
					lote). O modo automático usa sempre os modelos prontos. A IA escreve com os campos ({'{preco}'},
					{'{cupom}'}, {'{link}'}…): preço, cupom e link são sempre preenchidos pelo sistema. O
					texto gerado fica guardado na oferta e é reaproveitado.
				</p>
				<Field label="IA usada">
					<div class="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
						{#each [['claude', 'Claude', 'Anthropic'], ['gemini', 'Gemini', 'Google'], ['openai', 'ChatGPT', 'OpenAI'], ['openrouter', 'OpenRouter', 'Vários modelos']] as [id, nome, empresa] (id)}
							<button
								class="rounded-lg border px-3 py-2 text-left {(cfg.ia_provedor || 'claude') === id
									? 'border-accent bg-accent-soft text-accent'
									: 'border-line text-fg-muted'}"
								onclick={() => (cfg.ia_provedor = id)}
							>
								<div class="text-[13.5px] font-semibold">{nome}</div>
								<div class="text-[11.5px] opacity-80">{empresa}</div>
							</button>
						{/each}
					</div>
				</Field>
				{#if (cfg.ia_provedor || 'claude') === 'gemini'}
					<Field
						label="Chave da API do Gemini"
						hint={temChaveGemini
							? 'Já configurada — preencha só para trocar.'
							: 'Crie em aistudio.google.com → Get API key. Fica guardada só no servidor.'}
					>
						<input
							class="input mono"
							type="password"
							bind:value={novaChaveGemini}
							autocomplete="new-password"
							placeholder={temChaveGemini ? '••••••••••••' : 'AIza...'}
						/>
					</Field>
				{:else if cfg.ia_provedor === 'openai'}
					<Field
						label="Chave da API da OpenAI (ChatGPT)"
						hint={temChaveOpenai
							? 'Já configurada — preencha só para trocar.'
							: 'Crie em platform.openai.com → API keys (precisa de crédito em Billing; a assinatura do ChatGPT Plus não vale para a API). Fica guardada só no servidor.'}
					>
						<input
							class="input mono"
							type="password"
							bind:value={novaChaveOpenai}
							autocomplete="new-password"
							placeholder={temChaveOpenai ? '••••••••••••' : 'sk-...'}
						/>
					</Field>
				{:else if cfg.ia_provedor === 'openrouter'}
					<Field
						label="Chave do OpenRouter"
						hint={temChaveOpenrouter
							? 'Já configurada — preencha só para trocar.'
							: 'Crie em openrouter.ai → Keys. Uma chave só dá acesso a GPT, Claude, Gemini, Llama, DeepSeek e outros (crédito pré-pago; os modelos “:free” não cobram). Fica guardada só no servidor.'}
					>
						<input
							class="input mono"
							type="password"
							bind:value={novaChaveOpenrouter}
							autocomplete="new-password"
							placeholder={temChaveOpenrouter ? '••••••••••••' : 'sk-or-...'}
						/>
					</Field>
				{:else}
					<Field
						label="Chave da API do Claude"
						hint={temChaveIa
							? 'Já configurada — preencha só para trocar.'
							: 'Crie em console.anthropic.com → API Keys. Fica guardada só no servidor.'}
					>
						<input
							class="input mono"
							type="password"
							bind:value={novaChaveIa}
							autocomplete="new-password"
							placeholder={temChaveIa ? '••••••••••••' : 'sk-ant-...'}
						/>
					</Field>
				{/if}
				<div class="grid gap-3 sm:grid-cols-2">
					{#if (cfg.ia_provedor || 'claude') === 'gemini'}
						<Field
							label="Modelo"
							hint={modelosGemini.length
								? 'Modelos liberados para a sua chave.'
								: 'Padrão: gemini-flash-latest (sempre o Flash mais novo).'}
						>
							{#if modelosGemini.length}
								<select class="input" bind:value={cfg.ia_modelo_gemini}>
									{#if cfg.ia_modelo_gemini && !modelosGemini.some((m) => m.id === cfg.ia_modelo_gemini)}
										<option value={cfg.ia_modelo_gemini}>{cfg.ia_modelo_gemini}</option>
									{/if}
									{#each modelosGemini as m (m.id)}
										<option value={m.id} title={m.descricao}>{m.nome} ({m.id})</option>
									{/each}
								</select>
							{:else}
								<input
									class="input mono"
									bind:value={cfg.ia_modelo_gemini}
									placeholder="gemini-flash-latest"
								/>
							{/if}
							<button
								class="btn btn-ghost btn-sm mt-1.5"
								disabled={carregandoModelos || (!temChaveGemini && !novaChaveGemini.trim())}
								onclick={carregarModelosGemini}
							>
								<Icon nome="refresh" size={13} />
								{carregandoModelos ? 'Carregando…' : 'Carregar modelos da conta'}
							</button>
						</Field>
					{:else if cfg.ia_provedor === 'openai'}
						<Field
							label="Modelo"
							hint={modelosOpenai.length
								? 'Modelos liberados para a sua chave (mais novos primeiro).'
								: 'Vazio = automático: usa o modelo mini mais recente liberado para a sua chave.'}
						>
							{#if modelosOpenai.length}
								<select class="input" bind:value={cfg.ia_modelo_openai}>
									<option value="">Automático (mini mais recente)</option>
									{#if cfg.ia_modelo_openai && !modelosOpenai.some((m) => m.id === cfg.ia_modelo_openai)}
										<option value={cfg.ia_modelo_openai}>{cfg.ia_modelo_openai}</option>
									{/if}
									{#each modelosOpenai as m (m.id)}
										<option value={m.id}>{m.nome}</option>
									{/each}
								</select>
							{:else}
								<input
									class="input mono"
									bind:value={cfg.ia_modelo_openai}
									placeholder="automático"
								/>
							{/if}
							<button
								class="btn btn-ghost btn-sm mt-1.5"
								disabled={carregandoModelos || (!temChaveOpenai && !novaChaveOpenai.trim())}
								onclick={carregarModelosOpenai}
							>
								<Icon nome="refresh" size={13} />
								{carregandoModelos ? 'Carregando…' : 'Carregar modelos da conta'}
							</button>
						</Field>
					{:else if cfg.ia_provedor === 'openrouter'}
						<Field
							label="Modelo"
							hint={modelosOpenrouter.length
								? 'Digite para filtrar (ex.: gpt, claude, gemini, free).'
								: 'Padrão: openrouter/auto (o OpenRouter escolhe). Ou um código como openai/gpt-5-mini.'}
						>
							<input
								class="input mono"
								list="modelos-openrouter"
								bind:value={cfg.ia_modelo_openrouter}
								placeholder="openrouter/auto"
							/>
							<datalist id="modelos-openrouter">
								{#each modelosOpenrouter as m (m.id)}
									<option value={m.id}>{m.nome}{m.descricao ? ` — ${m.descricao}` : ''}</option>
								{/each}
							</datalist>
							<button
								class="btn btn-ghost btn-sm mt-1.5"
								disabled={carregandoModelos}
								onclick={carregarModelosOpenrouter}
							>
								<Icon nome="refresh" size={13} />
								{carregandoModelos ? 'Carregando…' : 'Carregar modelos'}
							</button>
						</Field>
					{:else}
						<Field label="Modelo">
							<select class="input" bind:value={cfg.ia_modelo}>
								<option value="claude-opus-5-5">Claude Opus 5.5 — melhor texto (padrão)</option>
								<option value="claude-sonnet-5-5">Claude Sonnet 5.5 — equilibrado</option>
								<option value="claude-haiku-5-5">Claude Haiku 5.5 — mais barato e rápido</option>
							</select>
						</Field>
					{/if}
					<Field
						label="Limite de textos por mês"
						hint={`Usados este mês: ${cfg.ia_mes === new Date().toISOString().slice(0, 7) ? cfg.ia_uso_mes || 0 : 0}. 0 = sem limite.`}
					>
						<input class="input" type="number" min="0" bind:value={cfg.ia_limite_mes} />
					</Field>
				</div>
				<Field
					label="Tom de voz"
					hint="Como a IA deve escrever (ela também segue o estilo dos seus modelos de post)."
				>
					<textarea class="input min-h-[60px]" bind:value={cfg.ia_tom} maxlength="1500"></textarea>
				</Field>
			</section>
		</div>
	{/if}
	{#if aba === 'marca'}
		<div class="grid items-start gap-4 lg:grid-cols-2">
			<section class="card card-pad space-y-3">
				<h2 class="section-title">Geral</h2>
				<Field label="Nome que aparece no painel">
					<input class="input" bind:value={cfg.nome_empresa} />
				</Field>
				<Field
					label="Endereço dos links curtos"
					hint="Domínio deste painel. Os posts usam {cfg.link_base ||
						'https://…'}/r/código para contar cliques."
				>
					<input
						class="input"
						type="url"
						bind:value={cfg.link_base}
						placeholder="https://ofertas.seudominio.com.br"
					/>
				</Field>
			</section>
			<section class="card card-pad space-y-3">
				<h2 class="section-title">Marca e vitrine</h2>
				<div class="flex items-center gap-3">
					{#if cfg.logo}
						<img
							src={pb.files.getURL(cfg, cfg.logo)}
							alt="Logo"
							class="h-14 w-14 rounded-lg border border-line object-contain"
						/>
					{:else}
						<div
							class="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-line text-[11px] text-fg-dim"
						>
							logo
						</div>
					{/if}
					<div class="flex flex-col gap-1.5">
						<label class="btn btn-ghost btn-sm cursor-pointer">
							<Icon nome="plus" size={13} />
							{cfg.logo ? 'Trocar logo' : 'Enviar logo'}
							<input
								type="file"
								accept="image/png,image/jpeg,image/webp,image/svg+xml"
								class="sr-only"
								onchange={enviarLogo}
							/>
						</label>
						{#if cfg.logo}<button class="btn btn-ghost btn-sm" onclick={removerLogo}>
								Remover
							</button>{/if}
					</div>
					<label class="ml-auto flex items-center gap-2 text-[13px]">
						Cor da marca
						<input
							type="color"
							class="h-9 w-12 cursor-pointer rounded border border-line"
							value={cfg.cor_marca || '#1f6feb'}
							oninput={(e) => (cfg.cor_marca = (e.currentTarget as HTMLInputElement).value)}
						/>
						{#if cfg.cor_marca}<button
								class="btn btn-ghost btn-sm"
								onclick={() => (cfg.cor_marca = '')}
							>
								Padrão
							</button>{/if}
					</label>
				</div>
				<p class="text-[12px] text-fg-dim">
					Aparecem no painel, no login e na vitrine (PNG, JPG, WebP ou SVG até 2 MB).
				</p>
				<div class="border-t border-line-soft pt-3">
					<label class="flex items-center gap-2 text-[13.5px] font-semibold">
						<input type="checkbox" bind:checked={cfg.vitrine_ativa} /> Vitrine pública ligada
					</label>
					<p class="field-hint">
						Página aberta (sem login) com as ofertas das últimas 72 h e os botões para entrar nos
						canais — para link na bio.
						{#if cfg.vitrine_ativa}Endereço: <a href="/vitrine" target="_blank">
								{(cfg.link_base || '').replace(/\/+$/, '')}/vitrine
							</a>{/if}
					</p>
					{#if cfg.vitrine_ativa}
						<div class="mt-2 grid gap-3">
							<Field label="Título">
								<input
									class="input"
									bind:value={cfg.vitrine_titulo}
									maxlength="120"
									placeholder="Ofertas do dia"
								/>
							</Field>
							<Field label="Texto de apresentação">
								<textarea
									class="input min-h-[60px]"
									bind:value={cfg.vitrine_texto}
									maxlength="500"
									placeholder="Os melhores achados da Shopee, todo dia."></textarea>
							</Field>
						</div>
						<p class="field-hint">
							Os botões dos canais usam o link de convite de cada canal (WhatsApp e grupos →
							Ajustes).
						</p>
					{/if}
				</div>
			</section>
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between gap-3">
					<h2 class="section-title">Alertas de preço na vitrine</h2>
					<label class="flex items-center gap-2 text-[13.5px]">
						<input
							type="checkbox"
							bind:checked={cfg.alertas_ativo}
							disabled={!noPlano('alertas')}
						/> Ligado
					</label>
				</div>
				{#if !noPlano('alertas')}
					<p class="text-[12.5px] text-yellow">Não faz parte do seu plano.</p>
				{/if}
				<p class="text-[12.5px] text-fg-dim">
					O visitante da vitrine entra com o Google, confirma o WhatsApp com um código e cola o link
					de um produto. De hora em hora o sistema confere o preço; quando baixar, manda o
					<b>seu link de afiliado</b> no WhatsApp dele (Sub ID “alerta” nos relatórios). Os avisos saem
					do número conectado, dentro do horário de envio. Precisa da vitrine ligada.
				</p>
				<div class="grid grid-cols-2 gap-3">
					<Field
						label="Avisar quando cair (%)"
						hint="Em relação ao preço de quando começou a observar."
					>
						<input class="input" type="number" min="1" max="90" bind:value={cfg.alerta_queda_min} />
					</Field>
					<Field label="Produtos por pessoa">
						<input
							class="input"
							type="number"
							min="1"
							max="100"
							bind:value={cfg.alerta_max_cliente}
						/>
					</Field>
				</div>
				<Field
					label="Mensagem do aviso"
					hint={'Vazio = padrão. Campos: {nome} {titulo} {preco} {preco_antes} {queda} {link} {vitrine}'}
				>
					<textarea
						class="input min-h-[110px]"
						bind:value={cfg.alerta_mensagem}
						maxlength="2000"
						placeholder={'🔔 Oi, {nome}! O produto que você está de olho baixou de preço:\n\n*{titulo}*\n\nDe ~{preco_antes}~ por *{preco}* ({queda}% a menos)\n\n👉 {link}'}
					></textarea>
				</Field>

				<div class="space-y-2 border-t border-line-soft pt-3">
					<div class="flex items-center gap-2 text-[13.5px] font-semibold">
						Login com Google
						{#if google?.configurado}<span class="text-[12px] text-teal-text">
								● ligado
							</span>{:else}<span class="text-[12px] text-fg-dim">● desligado</span>{/if}
					</div>
					<p class="field-hint">
						No <a
							href="https://console.cloud.google.com/apis/credentials"
							target="_blank"
							rel="noopener"
						>
							Google Cloud → Credenciais
						</a>, crie um “ID do cliente OAuth” do tipo <b>Aplicativo da Web</b>. Em “URIs de
						redirecionamento autorizados” coloque:
						<code class="mono break-all">{google?.redirect || '/api/oauth2-redirect'}</code>
						{#if !google?.origem}<br /><span class="text-yellow">
								Preencha o “Endereço público” (link base) acima para saber o endereço completo.
							</span>{/if}
					</p>
					<div class="grid gap-3 sm:grid-cols-2">
						<Field label="Client ID">
							<input
								class="input"
								bind:value={googleId}
								placeholder="…apps.googleusercontent.com"
							/>
						</Field>
						<Field
							label="Client Secret"
							hint={google?.configurado ? 'Deixe vazio para manter o atual.' : ''}
						>
							<input class="input" type="password" bind:value={googleSecret} autocomplete="off" />
						</Field>
					</div>
					<div class="flex flex-wrap gap-2">
						<button class="btn btn-sm" onclick={salvarGoogle} disabled={salvandoGoogle}>
							{salvandoGoogle ? 'Salvando…' : 'Salvar login com Google'}
						</button>
						<button class="btn btn-ghost btn-sm" onclick={conferirAgora} disabled={conferindo}>
							{conferindo ? 'Conferindo…' : 'Conferir preços agora'}
						</button>
						<a class="btn btn-ghost btn-sm" href="/alertas">Ver clientes e alertas</a>
					</div>
				</div>
			</section>
		</div>
	{/if}
	{#if aba === 'avisos'}
		<div class="grid items-start gap-4 lg:grid-cols-2">
			<section class="card card-pad space-y-3">
				<div class="flex items-center justify-between">
					<h2 class="section-title">Avisos no celular (ntfy)</h2>
					<label class="flex items-center gap-2 text-[13.5px]">
						<input type="checkbox" bind:checked={cfg.ntfy_ativo} /> Ligado
					</label>
				</div>
				<p class="text-[12.5px] text-fg-dim">
					Instale o app <b>ntfy</b> (Android/iPhone), toque em “+” e assine o mesmo tópico abaixo. No
					ntfy.sh público, quem souber o tópico lê os avisos — use um nome difícil (botão gerar).
				</p>
				<div class="grid gap-3 sm:grid-cols-2">
					<Field label="Servidor">
						<input
							class="input"
							type="url"
							bind:value={cfg.ntfy_url}
							placeholder="https://ntfy.sh"
						/>
					</Field>
					<Field label="Tópico">
						<div class="flex gap-2">
							<input class="input mono" bind:value={cfg.ntfy_topico} placeholder="ofertas-…" />
							<button class="btn btn-ghost shrink-0" type="button" onclick={gerarTopico}>
								Gerar
							</button>
						</div>
					</Field>
				</div>
				<Field
					label="Token (opcional)"
					hint={temToken
						? 'Já configurado — preencha só para trocar.'
						: 'Só para tópico protegido em servidor próprio.'}
				>
					<input
						class="input mono"
						type="password"
						bind:value={novoToken}
						autocomplete="new-password"
						placeholder={temToken ? '••••••••' : ''}
					/>
				</Field>
				<div class="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
					<label class="flex items-center gap-2">
						<input type="checkbox" bind:checked={cfg.ntfy_whatsapp} /> WhatsApp caiu / voltou
					</label>
					<label class="flex items-center gap-2">
						<input type="checkbox" bind:checked={cfg.ntfy_erros} /> Post que não saiu e busca com erro
					</label>
					<label class="flex items-center gap-2">
						<input type="checkbox" bind:checked={cfg.ntfy_vendas} /> Vendas novas
					</label>
				</div>
				<button
					class="btn btn-ghost"
					disabled={testandoNtfy || !cfg.ntfy_topico}
					onclick={testarNtfy}
				>
					<Icon nome="send" size={15} />
					{testandoNtfy ? 'Enviando…' : 'Salvar e enviar teste'}
				</button>
			</section>
		</div>
	{/if}
{/if}
