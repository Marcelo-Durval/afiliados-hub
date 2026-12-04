<script lang="ts">
	import { onMount } from 'svelte';
	import { pbVitrine, apiVitrine } from '$lib/vitrine';
	import { brl, erroMsg } from '$lib/format';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import { painelAlertas } from '$lib/vitrineAlerta.svelte';

	/**
	 * "Me avise quando baixar": login com Google → confirma o WhatsApp →
	 * cola o link do produto. O sistema avisa no WhatsApp quando o preço cair.
	 */
	let { comMl = false, class: cls = 'card mb-5 p-4' }: { comMl?: boolean; class?: string } =
		$props();
	let alvoItem = $state('');
	const lojas = $derived(comMl ? 'da Shopee ou do Mercado Livre' : 'da Shopee');
	let eu = $state<any>(null);
	let alertas = $state<any[]>([]);
	let erro = $state('');
	let ocupado = $state(false);

	let numero = $state('');
	let aceite = $state(false);
	let codigoEnviado = $state('');
	let codigo = $state('');

	let link = $state('');
	let alvo = $state('');

	onMount(async () => {
		if (pbVitrine.authStore.isValid) await carregar();
	});

	async function carregar() {
		try {
			eu = await apiVitrine('eu');
			if (eu.whatsapp_verificado) {
				alertas = await pbVitrine.collection('alertas').getFullList({ sort: '-created' });
			}
		} catch (e: any) {
			if (e?.status === 401 || e?.status === 403) pbVitrine.authStore.clear();
			eu = null;
		}
	}

	async function acao(fn: () => Promise<void>) {
		erro = '';
		ocupado = true;
		try {
			await fn();
		} catch (e) {
			erro = erroMsg(e);
		} finally {
			ocupado = false;
		}
	}

	// abre a janela já no clique (Safari/celular bloqueiam pop-up aberto depois de esperar a rede)
	function entrar() {
		const janela = window.open('', 'login-google', 'width=480,height=640');
		acao(async () => {
			try {
				await pbVitrine.collection('clientes').authWithOAuth2({
					provider: 'google',
					urlCallback: (url) => {
						if (janela && !janela.closed) janela.location.href = url;
						else window.open(url, 'login-google', 'width=480,height=640');
					}
				});
			} catch (e: any) {
				janela?.close();
				if (e?.isAbort || /cancel|closed|abort/i.test(String(e?.message || '')))
					throw new Error('Login cancelado. Tente de novo.');
				throw e;
			}
			await carregar();
		});
	}

	function sair() {
		pbVitrine.authStore.clear();
		eu = null;
		alertas = [];
	}

	const pedirCodigo = () =>
		acao(async () => {
			const r = await apiVitrine('whatsapp', { numero, aceite });
			codigoEnviado = r.numero;
			codigo = '';
		});

	const confirmar = () =>
		acao(async () => {
			eu = await apiVitrine('whatsapp/confirmar', { codigo });
			codigoEnviado = '';
			await carregar();
		});

	const observar = () =>
		acao(async () => {
			const a = await apiVitrine('alertas', {
				url: link.trim(),
				preco_alvo: Number(String(alvo).replace(',', '.')) || 0
			});
			alertas = [a, ...alertas];
			link = '';
			alvo = '';
		});

	/** Produto escolhido no detalhe da vitrine (sem colar link). */
	const observarItem = () =>
		acao(async () => {
			const it = painelAlertas.item;
			if (!it) return;
			const a = await apiVitrine('alertas', {
				plataforma: it.plataforma,
				item_id: it.item_id,
				shop_id: it.shop_id,
				preco_alvo: Number(String(alvoItem).replace(',', '.')) || 0
			});
			alertas = [a, ...alertas];
			painelAlertas.item = null;
			alvoItem = '';
		});

	const remover = (a: any) =>
		acao(async () => {
			await pbVitrine.collection('alertas').delete(a.id);
			alertas = alertas.filter((x) => x.id !== a.id);
		});

	const trocarNumero = () => {
		eu = { ...eu, whatsapp_verificado: false };
		alertas = [];
	};
</script>

<section class={cls}>
	<div class="mb-1 flex items-center gap-2">
		<Icon nome="sino" size={17} />
		<p class="text-[14.5px] font-bold">Me avise quando baixar</p>
		{#if eu}
			<button class="ml-auto text-[12px] text-fg-dim underline" onclick={sair}>Sair</button>
		{/if}
	</div>

	{#if painelAlertas.item && (!eu || !eu.whatsapp_verificado)}
		<div class="mb-3 flex items-center gap-3 rounded-lg border border-line-soft bg-surface-2 p-2.5">
			<Thumb
				src={painelAlertas.item.imagem}
				class="h-11 w-11 shrink-0 rounded-md bg-white object-contain"
			/>
			<div class="min-w-0 text-[12.5px]">
				<div class="line-clamp-1 font-semibold">{painelAlertas.item.titulo}</div>
				<div class="text-fg-dim">
					Agora {brl(painelAlertas.item.preco)} · {eu
						? 'confirme seu WhatsApp para monitorar'
						: 'entre para monitorar'}
				</div>
			</div>
		</div>
	{/if}
	{#if !eu}
		<p class="mb-3 text-[13px] text-fg-muted">
			Cole o link de um produto {lojas} que você quer comprar. A gente fica de olho no preço e te avisa
			no WhatsApp quando entrar em promoção.
		</p>
		<button class="btn" onclick={entrar} disabled={ocupado}>
			<svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
				<path
					fill="#FFC107"
					d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z"
				/><path
					fill="#FF3D00"
					d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
				/><path
					fill="#4CAF50"
					d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
				/><path
					fill="#1976D2"
					d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.3-.4-3.5z"
				/>
			</svg>
			Entrar com Google
		</button>
	{:else if !eu.whatsapp_verificado}
		<p class="mb-3 text-[13px] text-fg-muted">
			Olá, {eu.nome?.split(' ')[0] || 'tudo bem'}! Qual WhatsApp recebe os avisos? Vamos mandar um
			código para confirmar.
		</p>
		{#if !codigoEnviado}
			<div class="flex flex-col gap-2 sm:flex-row">
				<input
					class="input sm:max-w-xs"
					type="tel"
					inputmode="tel"
					autocomplete="tel"
					placeholder="(11) 98765-4321"
					bind:value={numero}
				/>
				<button class="btn" onclick={pedirCodigo} disabled={ocupado || !numero.trim() || !aceite}>
					{ocupado ? 'Enviando…' : 'Enviar código'}
				</button>
			</div>
			<label class="mt-2 flex items-start gap-2 text-[12.5px] text-fg-muted">
				<input type="checkbox" class="mt-0.5" bind:checked={aceite} />
				Aceito receber no WhatsApp avisos de preço dos produtos que eu escolher. Posso parar quando quiser
				removendo os produtos aqui.
			</label>
		{:else}
			<p class="mb-2 text-[12.5px] text-fg-dim">Código enviado para {codigoEnviado}.</p>
			<div class="flex flex-col gap-2 sm:flex-row">
				<input
					class="input mono sm:max-w-[10rem]"
					inputmode="numeric"
					autocomplete="one-time-code"
					maxlength="6"
					placeholder="000000"
					bind:value={codigo}
				/>
				<button class="btn" onclick={confirmar} disabled={ocupado || codigo.length < 6}>
					Confirmar
				</button>
				<button class="btn btn-ghost" onclick={() => (codigoEnviado = '')}>Trocar número</button>
			</div>
		{/if}
	{:else}
		<p class="mb-3 text-[12.5px] text-fg-dim">
			Avisos no WhatsApp {eu.whatsapp} ·
			<button class="underline" onclick={trocarNumero}>trocar</button>
		</p>
		{#if painelAlertas.item}
			<div class="mb-3 rounded-lg border border-[rgba(var(--accent-rgb),.4)] bg-accent-soft p-3">
				<div class="flex items-center gap-3">
					<Thumb
						src={painelAlertas.item.imagem}
						class="h-12 w-12 shrink-0 rounded-md bg-white object-contain"
					/>
					<div class="min-w-0 flex-1 text-[12.5px]">
						<div class="line-clamp-2 font-semibold">{painelAlertas.item.titulo}</div>
						<div class="text-fg-dim">Agora {brl(painelAlertas.item.preco)}</div>
					</div>
					<button
						class="btn btn-ghost btn-icon shrink-0"
						aria-label="Não monitorar"
						onclick={() => (painelAlertas.item = null)}
					>
						<Icon nome="x" size={14} />
					</button>
				</div>
				<div class="mt-2.5 flex flex-col gap-2 sm:flex-row">
					<input
						class="input min-w-0 flex-1"
						inputmode="decimal"
						placeholder="Avisar abaixo de R$ (opcional)"
						bind:value={alvoItem}
					/>
					<button class="btn" onclick={observarItem} disabled={ocupado}>
						<Icon nome="sino" size={14} />
						{ocupado ? 'Salvando…' : 'Monitorar este produto'}
					</button>
				</div>
				<p class="mt-1.5 text-[11.5px] text-fg-dim">
					Sem valor: avisamos em qualquer queda relevante de preço.
				</p>
			</div>
			<p class="mb-1.5 text-[12px] text-fg-dim">Ou cole o link de outro produto:</p>
		{/if}
		<div class="flex flex-col gap-2 sm:flex-row">
			<input
				class="input min-w-0 flex-1"
				type="url"
				inputmode="url"
				placeholder={comMl
					? 'Cole aqui o link do produto (Shopee ou Mercado Livre)'
					: 'Cole aqui o link do produto (Shopee)'}
				bind:value={link}
			/>
			<input
				class="input sm:w-40"
				inputmode="decimal"
				placeholder="Avisar abaixo de R$ (opcional)"
				bind:value={alvo}
			/>
			<button class="btn" onclick={observar} disabled={ocupado || !link.trim()}>
				{ocupado ? 'Buscando…' : 'Ficar de olho'}
			</button>
		</div>
		{#if alertas.length}
			<div class="mt-3 divide-y divide-[var(--border-soft)] rounded-lg border border-line-soft">
				{#each alertas as a (a.id)}
					<div class="flex items-center gap-3 px-3 py-2.5">
						<Thumb src={a.imagem_url} class="h-11 w-11 shrink-0 rounded-md object-cover" />
						<div class="min-w-0 flex-1">
							<div class="line-clamp-1 text-[13px] font-semibold">{a.titulo}</div>
							<div class="text-[12px] text-fg-dim">
								Agora {brl(a.preco_atual)}
								{#if a.preco_atual < a.preco_inicial}<span class="text-teal-text">
										(era {brl(a.preco_inicial)})
									</span>{/if}
								{#if a.preco_alvo > 0}· aviso abaixo de {brl(a.preco_alvo)}{/if}
								{#if a.status === 'indisponivel'}<span class="text-red"> · indisponível</span>{/if}
							</div>
						</div>
						<button
							class="btn btn-ghost btn-icon shrink-0"
							aria-label="Parar de observar"
							title="Parar de observar"
							onclick={() => remover(a)}
						>
							<Icon nome="trash" size={15} />
						</button>
					</div>
				{/each}
			</div>
		{:else}
			<p class="mt-2 text-[12px] text-fg-dim">
				Nenhum produto ainda. No app da loja: produto → Compartilhar → Copiar link.
			</p>
		{/if}
	{/if}
	{#if erro}<p class="mt-2 text-[12.5px] text-red">{erro}</p>{/if}
</section>
