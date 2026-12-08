<script lang="ts">
	import LimiteDialog from '$lib/components/LimiteDialog.svelte';
	import MinhaConta from '$lib/components/MinhaConta.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { pb } from '$lib/pocketbase';
	import {
		appState,
		ehDono,
		podeEditar,
		carregarPlataformas,
		variasLojas
	} from '$lib/state.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';
	import { iniciais } from '$lib/format';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import { aplicarCorDaMarca, theme, toggleMode } from '$lib/theme.svelte';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';

	let { children } = $props();
	let pronto = $state(false);
	let menuAberto = $state(false);

	type Item = {
		href: string;
		label: string;
		icon: string;
		dono?: boolean;
		edita?: boolean;
		loja?: string;
		grupo: string;
		/** abre fora do painel (nova aba) */
		externo?: boolean;
	};
	// menu em grupos: operação do dia a dia em cima, administração embaixo
	const NAV: Item[] = [
		{ href: '/', label: 'Painel', icon: 'painel', grupo: '' },
		{ href: '/ofertas', label: 'Ofertas', icon: 'ofertas', grupo: '' },
		{ href: '/fila', label: 'Programação', icon: 'fila', grupo: 'Publicação' },
		{ href: '/categorias', label: 'Categorias', icon: 'tag', grupo: 'Publicação' },
		{ href: '/modelos', label: 'Modelos de post', icon: 'modelos', grupo: 'Publicação' },
		{ href: '/whatsapp', label: 'WhatsApp e canais', icon: 'whatsapp', grupo: 'Publicação' },
		{ href: '/agente', label: 'Agente de IA', icon: 'robo', grupo: 'Automação' },
		{ href: '/ia-pessoal', label: 'IA pessoal', icon: 'ia', grupo: 'Automação' },
		{ href: '/relatorios', label: 'Relatórios', icon: 'relatorios', grupo: 'Resultados' },
		{ href: '/alertas', label: 'Alertas da vitrine', icon: 'sino', grupo: 'Resultados' },
		{
			href: '/vitrine',
			label: 'Abrir a vitrine',
			icon: 'loja',
			grupo: 'Resultados',
			externo: true
		},
		{ href: '/configuracoes', label: 'Configurações', icon: 'config', dono: true, grupo: 'Conta' },
		{ href: '/usuarios', label: 'Equipe', icon: 'usuarios', dono: true, grupo: 'Conta' },
		{ href: '/historico', label: 'Histórico', icon: 'historico', dono: true, grupo: 'Conta' }
	];
	const BOTTOM = ['/', '/ofertas', '/fila', '/relatorios'];

	const itens = $derived(
		NAV.filter(
			(i) =>
				(!i.dono || ehDono()) &&
				(!i.edita || podeEditar()) &&
				// tela de uma loja só some quando a loja não está ligada (e outra está)
				(!i.loja ||
					!appState.plataformas.some((p) => p.configurada) ||
					appState.plataformas.some((p) => p.id === i.loja && p.configurada))
		)
	);
	const ativo = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);

	onMount(() => {
		if (!pb.authStore.isValid) {
			// volta para onde estava depois do login (ex.: produto compartilhado do app da Shopee)
			const volta = page.url.pathname + page.url.search;
			goto(volta && volta !== '/' ? `/login?volta=${encodeURIComponent(volta)}` : '/login', {
				replaceState: true
			});
			return;
		}
		appState.usuario = pb.authStore.record;
		const off = pb.authStore.onChange(() => {
			appState.usuario = pb.authStore.record;
			if (!pb.authStore.isValid) goto('/login', { replaceState: true });
		});
		pb.collection('users')
			.authRefresh()
			.catch((e) => {
				// só derruba a sessão se o servidor recusou o login (não em queda de rede/aba recarregando)
				if (e?.status === 401 || e?.status === 403) pb.authStore.clear();
			});
		carregarMarca();
		carregarPlataformas();
		pb.send('/api/app/info', {})
			.then((i) => {
				appState.demo = !!i.demo;
				appState.plano = i.plano || null;
				appState.ia = !!i.ia;
			})
			.catch(() => {});
		pb.collection('configuracoes')
			.getFirstListItem('')
			.then((c) => (appState.config = c))
			.catch(() => {});
		pronto = true;
		return off;
	});

	// telas só do dono: quem não é dono volta para o painel
	$effect(() => {
		const item = NAV.find((i) => i.dono && page.url.pathname.startsWith(i.href));
		if (pronto && item && appState.usuario && !ehDono()) goto('/', { replaceState: true });
	});

	function carregarMarca() {
		fetch('/api/app/publico')
			.then((r) => r.json())
			.then((m) => {
				appState.marca = m;
				aplicarCorDaMarca(m.cor);
			})
			.catch(() => {});
	}
	// ao trocar claro/escuro, reaplica a cor da marca no modo novo
	$effect(() => {
		void theme.mode;
		if (appState.marca?.cor) aplicarCorDaMarca(appState.marca.cor);
	});

	// instalar no celular (PWA): o navegador avisa quando dá para instalar
	let pedidoInstalar = $state<any>(null);
	onMount(() => {
		const h = (e: Event) => {
			e.preventDefault();
			pedidoInstalar = e;
		};
		window.addEventListener('beforeinstallprompt', h);
		return () => window.removeEventListener('beforeinstallprompt', h);
	});
	async function instalar() {
		if (!pedidoInstalar) return;
		pedidoInstalar.prompt();
		await pedidoInstalar.userChoice.catch(() => null);
		pedidoInstalar = null;
	}

	function sair() {
		pb.authStore.clear();
	}
	let contaAberta = $state(false);
</script>

{#if pronto && appState.usuario}
	<div class="flex min-h-dvh">
		<!-- barra lateral (desktop) / gaveta (celular) -->
		{#if menuAberto}
			<button
				class="fixed inset-0 z-40 bg-black/50 lg:hidden"
				aria-label="Fechar menu"
				onclick={() => (menuAberto = false)}
			></button>
		{/if}
		<aside
			class="fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line-soft transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 {menuAberto
				? 'translate-x-0'
				: '-translate-x-full'}"
			style="background: var(--surface-2)"
		>
			<div class="flex items-center gap-2.5 px-5 pt-5 pb-4">
				{#if appState.marca?.logo}
					<img
						src={appState.marca.logo}
						alt=""
						class="h-9 w-9 shrink-0 rounded-lg object-contain"
					/>
				{:else}
					<div
						class="flex h-9 w-9 items-center justify-center rounded-lg"
						style="background: var(--accent); color: var(--accent-ink)"
					>
						<Icon nome="sacola" size={18} />
					</div>
				{/if}
				<div class="min-w-0">
					<div class="heading truncate text-[15px] font-bold">
						{appState.config?.nome_empresa || 'Afiliados Hub'}
					</div>
					<div class="text-[11px] text-fg-dim">Afiliados Hub</div>
				</div>
			</div>
			<nav class="flex-1 space-y-0.5 overflow-y-auto px-3">
				{#each itens as i, k (i.href)}
					{#if i.grupo && i.grupo !== itens[k - 1]?.grupo}
						<div class="label-caps px-3 pt-4 pb-1 text-[10.5px]">{i.grupo}</div>
					{/if}
					<a
						href={i.href}
						target={i.externo ? '_blank' : undefined}
						rel={i.externo ? 'noopener' : undefined}
						onclick={() => (menuAberto = false)}
						class="flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-semibold transition {ativo(
							i.href
						)
							? 'bg-accent-soft text-accent'
							: 'text-fg-muted hover:bg-surface-5 hover:text-fg'}"
					>
						<Icon nome={i.icon} size={17} />
						{i.label}
						{#if i.externo}<span class="ml-auto opacity-60">
								<Icon nome="externo" size={13} />
							</span>{/if}
						{#if i.loja && variasLojas()}<span class="ml-auto">
								<PlataformaBadge id={i.loja} curto />
							</span>{/if}
					</a>
				{/each}
			</nav>
			{#if pedidoInstalar}
				<div class="px-3 pb-2">
					<button class="btn btn-ghost w-full" onclick={instalar}>
						<Icon nome="sacola" size={15} /> Instalar no celular
					</button>
					<p class="mt-1 px-1 text-[11px] text-fg-dim">
						Vira um app e aparece em “Compartilhar” nos apps da Shopee e do Mercado Livre.
					</p>
				</div>
			{/if}
			<!-- rodapé do menu: conta numa linha (nome inteiro), ações com texto na de baixo -->
			<div class="border-t border-line-soft p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
				<button
					class="conta flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left"
					onclick={() => (contaAberta = true)}
					title="Minha conta · trocar senha"
					aria-label="Minha conta e troca de senha"
				>
					<div
						class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-bold"
						style="background: var(--avatar-bg); color: var(--avatar-text)"
					>
						{iniciais(appState.usuario.name || appState.usuario.email)}
					</div>
					<div class="min-w-0 flex-1">
						<div class="truncate text-[13.5px] font-semibold">
							{appState.usuario.name || appState.usuario.email}
						</div>
						<div class="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-fg-dim">
							<StatusBadge status={appState.usuario.role} />
							<span class="truncate">Minha conta</span>
						</div>
					</div>
					<span class="shrink-0 text-fg-dim"><Icon nome="lock" size={15} /></span>
				</button>
				<div class="mt-2 grid grid-cols-2 gap-2">
					<button class="btn btn-ghost btn-sm" onclick={toggleMode}>
						<Icon nome={theme.mode === 'dark' ? 'sun' : 'moon'} size={15} />
						{theme.mode === 'dark' ? 'Tema claro' : 'Tema escuro'}
					</button>
					<button class="btn btn-ghost btn-sm" onclick={sair}>
						<Icon nome="sair" size={15} /> Sair
					</button>
				</div>
			</div>
		</aside>

		<div class="flex min-w-0 flex-1 flex-col">
			<header
				class="sticky top-0 z-30 flex items-center gap-3 border-b border-line-soft px-4 py-3 backdrop-blur lg:hidden"
				style="background: rgba(var(--bg-rgb), .85)"
			>
				<button
					class="btn btn-ghost btn-icon"
					onclick={() => (menuAberto = true)}
					aria-label="Abrir menu"
				>
					<Icon nome="menu" size={18} />
				</button>
				<span class="heading truncate font-bold">
					{appState.config?.nome_empresa || 'Afiliados Hub'}
				</span>
			</header>
			{#if appState.demo}
				<div
					class="flex items-center justify-center gap-2 border-b border-line-soft px-4 py-1.5 text-[12px] text-fg-muted"
				>
					<span class="selo selo-borda">Demonstração</span>
					Lojas e WhatsApp simulados: nada é enviado de verdade.
				</div>
			{/if}
			<main class="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-28 sm:px-6 lg:pt-8 lg:pb-10">
				{@render children()}
				<LimiteDialog />
				<MinhaConta bind:open={contaAberta} />
			</main>
		</div>

		<!-- navegação inferior (celular) -->
		<nav
			class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line-soft pb-[env(safe-area-inset-bottom)] lg:hidden"
			style="background: var(--surface-2)"
		>
			{#each NAV.filter((i) => BOTTOM.includes(i.href)) as i (i.href)}
				<a
					href={i.href}
					class="flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold {ativo(i.href)
						? 'text-accent'
						: 'text-fg-dim'}"
				>
					<Icon nome={i.icon} size={19} />
					{i.label.split(' ')[0]}
				</a>
			{/each}
			<button
				class="flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold {menuAberto
					? 'text-accent'
					: 'text-fg-dim'}"
				onclick={() => (menuAberto = true)}
			>
				<Icon nome="menu" size={19} />
				Mais
			</button>
		</nav>
	</div>
{/if}

<style>
	.conta:hover {
		background: var(--muted-soft);
	}
</style>
