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
	import AbaAvisos from '$lib/components/config/AbaAvisos.svelte';
	import AbaMarca from '$lib/components/config/AbaMarca.svelte';
	import AbaTextos from '$lib/components/config/AbaTextos.svelte';
	import AbaEnvio from '$lib/components/config/AbaEnvio.svelte';
	import AbaAutomacao from '$lib/components/config/AbaAutomacao.svelte';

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
		<AbaAutomacao bind:cfg {amazonPronta} bind:ml bind:rodando {rodarBusca} />
	{/if}
	{#if aba === 'envio'}
		<AbaEnvio bind:cfg />
	{/if}
	{#if aba === 'textos'}
		<AbaTextos
			bind:cfg
			bind:carregandoModelos
			{carregarModelosGemini}
			{carregarModelosOpenai}
			{carregarModelosOpenrouter}
			bind:modelosGemini
			bind:modelosOpenai
			bind:modelosOpenrouter
			bind:novaChaveGemini
			bind:novaChaveIa
			bind:novaChaveOpenai
			bind:novaChaveOpenrouter
			bind:temChaveGemini
			bind:temChaveIa
			bind:temChaveOpenai
			bind:temChaveOpenrouter
		/>
	{/if}
	{#if aba === 'marca'}
		<AbaMarca
			bind:cfg
			bind:conferindo
			{conferirAgora}
			{enviarLogo}
			bind:google
			bind:googleId
			bind:googleSecret
			{removerLogo}
			bind:salvandoGoogle
			{salvarGoogle}
		/>
	{/if}
	{#if aba === 'avisos'}
		<AbaAvisos bind:cfg {gerarTopico} bind:novoToken bind:temToken bind:testandoNtfy {testarNtfy} />
	{/if}
{/if}
