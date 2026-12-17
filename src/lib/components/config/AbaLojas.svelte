<script lang="ts">
	import Ajuda from '$lib/components/ui/Ajuda.svelte';
	import { pb, api } from '$lib/pocketbase';
	import { carregarPlataformas } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg, dataHoraBR } from '$lib/format';
	import Field from '$lib/components/ui/Field.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';

	/** Aba "Lojas": credenciais e teste de conexão de cada loja (Shopee, Mercado Livre, Amazon). */
	let {
		cfg = $bindable(),
		ml = $bindable(),
		novoSecret = $bindable(),
		novoSecretAmazon = $bindable(),
		temSecret,
		temSecretAmazon,
		amazonPronta,
		salvar,
		carregarMl,
		irPara
	}: {
		cfg: any;
		ml: any;
		novoSecret: string;
		novoSecretAmazon: string;
		temSecret: boolean;
		temSecretAmazon: boolean;
		amazonPronta: boolean;
		salvar: () => Promise<void>;
		carregarMl: () => Promise<void>;
		irPara: (id: string) => void;
	} = $props();

	let novoSecretMl = $state('');
	let linkEtiqueta = $state('');
	let conectandoMl = $state(false);
	let testandoMl = $state(false);
	/** Resultado do último “Testar” do ML: um item por etapa (conta, busca, preço, etiqueta). */
	let passosMl = $state<{ nome: string; ok: boolean; detalhe: string }[]>([]);
	let erroTesteMl = $state('');
	let testando = $state(false);
	let testandoAmazon = $state(false);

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
			erroTesteMl = '';
			const r = await api('plataformas/mercadolivre/testar', {});
			passosMl = r.passos || [];
			toast(
				r.ok ? 'Mercado Livre OK' : 'O teste achou um problema — veja abaixo.',
				r.ok ? 'success' : 'error'
			);
		} catch (e) {
			passosMl = [];
			erroTesteMl = erroMsg(e);
			toast(erroTesteMl, 'error');
		} finally {
			testandoMl = false;
		}
	}
	async function copiarRedirect() {
		try {
			await navigator.clipboard.writeText(ml?.redirect || '');
			toast('URL copiada.', 'success');
		} catch {
			toast('Não consegui copiar — selecione e copie à mão.', 'error');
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
</script>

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
					Os dados (título, foto, preço e desconto) vêm da API oficial do Mercado Livre, que exige
					um app conectado à conta. O link de afiliado usa a sua etiqueta do Programa de Afiliados —
					o ML não tem API de afiliados nem Sub ID por canal (vendas só no portal deles).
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
		{#if !ml?.conectado && ml?.ultimo_erro?.msg}
			<div class="rounded-lg border border-red bg-red-soft px-3 py-2 text-[12.5px] text-red">
				<b>Última tentativa de conexão falhou</b>
				{#if ml.ultimo_erro.quando}<span class="text-fg-dim">
						({dataHoraBR(ml.ultimo_erro.quando)})
					</span>{/if}:
				<span class="break-words">{ml.ultimo_erro.msg}</span>
			</div>
		{/if}
		{#if ml?.redirect}
			<Field
				label="URL de redirecionamento (cadastre exatamente esta no app do Mercado Livre)"
				hint="Precisa ser idêntica, com https e sem barra no final."
			>
				<div class="flex gap-2">
					<input class="input mono min-w-0 flex-1" readonly value={ml.redirect} />
					<button class="btn btn-ghost btn-sm" type="button" onclick={copiarRedirect}>
						Copiar
					</button>
				</div>
			</Field>
		{/if}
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
				<span class="text-[12px] text-fg-dim">
					Clique uma vez só e conclua a autorização em até 15 minutos.
				</span>
			{/if}
		</div>
		{#if passosMl.length || erroTesteMl}
			<ul class="space-y-1 rounded-lg border border-line-soft px-3 py-2 text-[12.5px]">
				{#each passosMl as p (p.nome)}
					<li class={p.ok ? '' : 'text-red'}>
						<b>{p.ok ? '✓' : '✗'} {p.nome}:</b>
						<span class="break-words">{p.detalhe}</span>
					</li>
				{/each}
				{#if erroTesteMl}<li class="break-words text-red">{erroTesteMl}</li>{/if}
			</ul>
		{/if}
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
					Associados Amazon (substituiu a PA-API). O link leva a sua tag de associado. A Amazon só
					libera a API para contas com vendas qualificadas recentes, não informa comissão nem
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
					Copie o Credential ID, o Secret (aparece uma vez só) e a versão da credencial (ex.: 3.1).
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
