<script lang="ts">
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, podeEditar, noPlano } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg, relativo, dataHoraBR } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/**
	 * Tokens para a pessoa ligar a própria IA (Claude, ChatGPT, Gemini) ao sistema
	 * e operar conversando: buscar, categorizar, agendar, ver a fila…
	 */
	type Token = {
		id: string;
		nome: string;
		prefixo: string;
		ultimo_uso: string;
		usos: number;
		created: string;
	};

	let tokens = $state<Token[]>([]);
	let nome = $state('');
	let criando = $state(false);
	/** token recém-criado: aparece uma vez só */
	let novo = $state<{ token: string; nome: string } | null>(null);
	let ia = $state<'claude' | 'chatgpt' | 'gemini' | 'outra'>('claude');
	const base = $derived(typeof location !== 'undefined' ? location.origin : '');
	const tk = $derived(novo?.token || 'SEU_TOKEN');

	async function carregar() {
		try {
			tokens = await pb
				.collection('api_tokens')
				.getFullList<Token>({ sort: '-created', filter: `usuario = "${pb.authStore.record?.id}"` });
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	onMount(carregar);

	async function criar() {
		criando = true;
		try {
			const r = await api('api-tokens', { nome: nome.trim() || nomePadrao() });
			novo = { token: r.token, nome: r.nome };
			nome = '';
			await carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			criando = false;
		}
	}
	function nomePadrao() {
		return { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', outra: 'Minha IA' }[ia];
	}
	async function revogar(t: Token) {
		if (!confirm(`Revogar o token "${t.nome}"? A IA que usa ele perde o acesso na hora.`)) return;
		try {
			await pb.collection('api_tokens').delete(t.id);
			toast('Token revogado.', 'success');
			if (novo && novo.token.startsWith(t.prefixo)) novo = null;
			await carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	async function copiar(txt: string, oque = 'Copiado') {
		try {
			await navigator.clipboard.writeText(txt);
			toast(`${oque}.`, 'success');
		} catch {
			toast('Não deu para copiar — selecione e copie à mão.', 'warning');
		}
	}

	const geminiJson = $derived(
		JSON.stringify(
			{
				mcpServers: {
					'afiliados-hub': { httpUrl: `${base}/mcp`, headers: { Authorization: `Bearer ${tk}` } }
				}
			},
			null,
			2
		)
	);
	const ABAS = [
		['claude', 'Claude'],
		['chatgpt', 'ChatGPT'],
		['gemini', 'Gemini'],
		['outra', 'Outra / API']
	] as const;
</script>

<PageHeader
	title="IA pessoal"
	subtitle="Ligue o seu Claude, ChatGPT ou Gemini ao sistema e opere conversando"
/>

{#if !noPlano('api')}
	<section class="card card-pad text-[13.5px]">
		A API para IA pessoal não faz parte do seu plano. Fale com quem vendeu para fazer upgrade.
	</section>
{:else}
	<!-- min-w-0: os endereços longos quebram/rolam dentro do cartão em vez de esticar a página -->
	<div
		class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1.1fr_1fr] [&_p_code]:break-all [&>*]:min-w-0"
	>
		<div class="space-y-4">
			<section class="card card-pad space-y-3">
				<h2 class="section-title">Como funciona</h2>
				<p class="text-[13px] text-fg-muted">
					Você cria um <b>token</b> aqui e cola na sua IA. A partir daí é só pedir em português, por exemplo:
				</p>
				<ul class="space-y-1 text-[13px] text-fg-muted">
					<li>“Busca fones bluetooth com mais de 40% de desconto e me mostra os 5 melhores.”</li>
					<li>“Coloca as ofertas sem categoria nas categorias certas.”</li>
					<li>“Agenda essas 3 para hoje à noite no canal de eletrônicos.”</li>
					<li>“O que vai sair amanhã de manhã? Cancela o post da air fryer.”</li>
				</ul>
				<p class="text-[12.5px] text-fg-dim">
					A IA age <b>com o seu usuário e o seu perfil</b>
					{#if !podeEditar()}— como o seu perfil é de consulta, ela só consegue ver, não agendar nem
						alterar{/if}. Tudo que ela faz fica no histórico como feito por você. Cada token pode
					ser revogado a qualquer momento.
				</p>
			</section>

			<section class="card card-pad space-y-3">
				<h2 class="section-title">1. Crie um token</h2>
				<div class="flex flex-wrap gap-2">
					<input
						class="input min-w-0 flex-1"
						placeholder={`Nome (ex.: ${nomePadrao()} do celular)`}
						bind:value={nome}
						maxlength="80"
						onkeydown={(e) => e.key === 'Enter' && criar()}
					/>
					<button class="btn" disabled={criando} onclick={criar}>
						<Icon nome="plus" size={15} />
						{criando ? 'Criando…' : 'Criar token'}
					</button>
				</div>
				{#if novo}
					<div class="space-y-2 rounded-lg border border-accent/40 bg-accent/5 p-3">
						<p class="text-[12.5px] font-semibold">
							Token “{novo.nome}” — copie agora, ele não aparece de novo:
						</p>
						<div class="flex items-center gap-2">
							<code
								class="min-w-0 flex-1 truncate rounded bg-[var(--surface)] px-2 py-1.5 text-[12.5px]"
							>
								{novo.token}
							</code>
							<button class="btn btn-sm" onclick={() => copiar(novo!.token, 'Token copiado')}>
								<Icon nome="copy" size={14} /> Copiar
							</button>
						</div>
						<p class="text-[12px] text-fg-dim">
							Trate como uma senha: quem tiver o token opera o sistema no seu nome.
						</p>
					</div>
				{/if}

				{#if tokens.length}
					<ul class="divide-y divide-line-soft text-[13px]">
						{#each tokens as t (t.id)}
							<li class="flex items-center gap-3 py-2">
								<div class="min-w-0 flex-1">
									<div class="truncate font-semibold">{t.nome}</div>
									<div class="text-[12px] text-fg-dim">
										<code>{t.prefixo}…</code> · criado {dataHoraBR(t.created)} ·
										{t.ultimo_uso ? `usado ${relativo(t.ultimo_uso)}` : 'nunca usado'}
									</div>
								</div>
								<button
									class="btn btn-ghost btn-sm text-[var(--red,#dc2626)]"
									onclick={() => revogar(t)}
								>
									<Icon nome="trash" size={14} /> Revogar
								</button>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-[12.5px] text-fg-dim">Nenhum token ainda.</p>
				{/if}
			</section>
		</div>

		<section class="card card-pad space-y-3">
			<h2 class="section-title">2. Conecte na sua IA</h2>
			<nav class="flex flex-wrap gap-1" aria-label="Qual IA">
				{#each ABAS as [id, rotulo] (id)}
					<button
						class="rounded-full px-3 py-1 text-[13px] font-semibold {ia === id
							? 'bg-accent text-white'
							: 'bg-[var(--surface-2,transparent)] text-fg-muted hover:text-fg'}"
						onclick={() => (ia = id)}
					>
						{rotulo}
					</button>
				{/each}
			</nav>

			{#if ia === 'claude'}
				<ol class="list-decimal space-y-2 pl-5 text-[13px] text-fg-muted">
					<li>
						No <b>claude.ai</b> (ou no app do Claude), abra <b>Configurações → Conectores</b> e
						toque em
						<b>Adicionar conector personalizado</b>.
					</li>
					<li>
						Dê um nome (ex.: Afiliados Hub) e cole este endereço:
						<div class="mt-1 flex items-center gap-2">
							<code
								class="min-w-0 flex-1 truncate rounded bg-[var(--surface)] px-2 py-1 text-[12px]"
							>
								{base}/mcp/{tk}
							</code>
							<button
								class="btn btn-ghost btn-sm"
								disabled={!novo}
								title={novo ? '' : 'Crie um token primeiro'}
								onclick={() => copiar(`${base}/mcp/${tk}`, 'Endereço copiado')}
							>
								<Icon nome="copy" size={14} />
							</button>
						</div>
					</li>
					<li>Numa conversa, ative o conector no botão de ferramentas e peça o que quiser.</li>
				</ol>
				<p class="text-[12px] text-fg-dim">
					No Claude Desktop ou Claude Code também funciona: use o endereço <code>{base}/mcp</code>
					com o cabeçalho <code>Authorization: Bearer {tk}</code>.
				</p>
			{:else if ia === 'chatgpt'}
				<p class="text-[13px] font-semibold">Opção A — conector (modo desenvolvedor)</p>
				<ol class="list-decimal space-y-2 pl-5 text-[13px] text-fg-muted">
					<li>
						No ChatGPT, vá em <b>Configurações → Apps e conectores → Avançado</b> e ligue o
						<b>modo desenvolvedor</b>.
					</li>
					<li>
						Em <b>Criar conector</b>, use autenticação <b>Nenhuma</b> e este endereço:
						<div class="mt-1 flex items-center gap-2">
							<code
								class="min-w-0 flex-1 truncate rounded bg-[var(--surface)] px-2 py-1 text-[12px]"
							>
								{base}/mcp/{tk}
							</code>
							<button
								class="btn btn-ghost btn-sm"
								disabled={!novo}
								onclick={() => copiar(`${base}/mcp/${tk}`, 'Endereço copiado')}
							>
								<Icon nome="copy" size={14} />
							</button>
						</div>
					</li>
				</ol>
				<p class="text-[13px] font-semibold">Opção B — GPT personalizado (Ações)</p>
				<ol class="list-decimal space-y-2 pl-5 text-[13px] text-fg-muted">
					<li>Em <b>Explorar GPTs → Criar → Configurar → Criar nova ação</b>.</li>
					<li>
						Em <b>Importar de URL</b>, cole:
						<div class="mt-1 flex items-center gap-2">
							<code
								class="min-w-0 flex-1 truncate rounded bg-[var(--surface)] px-2 py-1 text-[12px]"
							>
								{base}/api/ia/openapi.json
							</code>
							<button
								class="btn btn-ghost btn-sm"
								onclick={() => copiar(`${base}/api/ia/openapi.json`, 'Endereço copiado')}
							>
								<Icon nome="copy" size={14} />
							</button>
						</div>
					</li>
					<li>
						Em <b>Autenticação</b>, escolha <b>Chave de API → Bearer</b> e cole o token.
					</li>
				</ol>
			{:else if ia === 'gemini'}
				<p class="text-[13px] text-fg-muted">
					No <b>Gemini CLI</b> (e no Gemini Code Assist), coloque no arquivo
					<code>~/.gemini/settings.json</code>:
				</p>
				<div class="relative">
					<pre
						class="overflow-x-auto rounded bg-[var(--surface)] p-3 text-[12px]">{geminiJson}</pre>
					<button
						class="btn btn-ghost btn-sm absolute top-1 right-1"
						disabled={!novo}
						onclick={() => copiar(geminiJson, 'Configuração copiada')}
					>
						<Icon nome="copy" size={14} />
					</button>
				</div>
				<p class="text-[12px] text-fg-dim">
					O app do Gemini (gemini.google.com) ainda não aceita conectores próprios; quando aceitar,
					o endereço é o mesmo do Claude.
				</p>
			{:else}
				<p class="text-[13px] text-fg-muted">
					Qualquer IA ou automação que fale <b>MCP</b> usa <code>{base}/mcp</code> com o cabeçalho
					<code>Authorization: Bearer {tk}</code> (ou o token no endereço:
					<code>{base}/mcp/{tk}</code>).
				</p>
				<p class="text-[13px] text-fg-muted">
					Também dá para chamar cada função direto (n8n, Make, scripts):
				</p>
				<pre
					class="overflow-x-auto rounded bg-[var(--surface)] p-3 text-[12px]">curl -X POST {base}/api/ia/listar_ofertas \
  -H "Authorization: Bearer {tk}" \
  -H "Content-Type: application/json" \
  -d '{JSON.stringify({ limite: 5, ordem: 'desconto' })}'</pre>
				<p class="text-[12px] text-fg-dim">
					Lista completa das funções e parâmetros:
					<a class="text-accent underline" href="{base}/api/ia/openapi.json" target="_blank">
						openapi.json
					</a>.
				</p>
			{/if}
		</section>
	</div>
{/if}
