<script lang="ts">
	import { onMount } from 'svelte';
	import { pb } from '$lib/pocketbase';
	import { ehDono } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { brl, erroMsg, relativo } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Paginacao from '$lib/components/ui/Paginacao.svelte';

	/** Clientes da vitrine (login com Google) e os produtos que cada um observa. */
	let alertas = $state<any[]>([]);
	let clientes = $state<any[]>([]);
	let aba = $state<'alertas' | 'clientes'>('alertas');
	let carregado = $state(false);
	const POR_PAGINA = 30;
	let pagAlertas = $state(1);
	let pagClientes = $state(1);
	const fatia = (l: any[], p: number) => l.slice((p - 1) * POR_PAGINA, p * POR_PAGINA);
	// Se a lista encolheu (remoção), não deixa a página apontar para o vazio.
	$effect(() => {
		const ult = Math.max(1, Math.ceil(alertas.length / POR_PAGINA));
		if (pagAlertas > ult) pagAlertas = ult;
	});
	$effect(() => {
		const ult = Math.max(1, Math.ceil(clientes.length / POR_PAGINA));
		if (pagClientes > ult) pagClientes = ult;
	});

	async function carregar() {
		try {
			[alertas, clientes] = await Promise.all([
				pb.collection('alertas').getFullList({ sort: '-created', expand: 'cliente' }),
				pb.collection('clientes').getFullList({ sort: '-created' })
			]);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			carregado = true;
		}
	}
	onMount(carregar);

	const porCliente = $derived.by(() => {
		const m: Record<string, number> = {};
		for (const a of alertas) m[a.cliente] = (m[a.cliente] || 0) + 1;
		return m;
	});
	const avisados = $derived(alertas.reduce((s, a) => s + (a.avisos || 0), 0));

	async function remover(a: any) {
		if (!confirm(`Parar de observar “${a.titulo}” para ${a.expand?.cliente?.name || 'o cliente'}?`))
			return;
		try {
			await pb.collection('alertas').delete(a.id);
			alertas = alertas.filter((x) => x.id !== a.id);
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	async function removerCliente(c: any) {
		if (!confirm(`Apagar ${c.name || c.email} e todos os alertas dele?`)) return;
		try {
			await pb.collection('clientes').delete(c.id);
			await carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	const queda = (a: any) =>
		a.preco_inicial > 0 && a.preco_atual > 0
			? Math.round((1 - a.preco_atual / a.preco_inicial) * 100)
			: 0;
</script>

<PageHeader
	title="Alertas da vitrine"
	subtitle="Quem entrou com o Google e os produtos que está observando"
>
	{#snippet actions()}
		{#if ehDono()}<a class="btn btn-ghost" href="/configuracoes">
				<Icon nome="config" size={15} /> Configurar
			</a>{/if}
	{/snippet}
</PageHeader>

<div class="mb-4 grid grid-cols-3 gap-3">
	<div class="card card-pad min-w-0">
		<div class="text-[12px] text-fg-dim">Clientes</div>
		<div class="num text-[22px] font-bold">{clientes.length}</div>
	</div>
	<div class="card card-pad min-w-0">
		<div class="text-[12px] text-fg-dim">Produtos observados</div>
		<div class="num text-[22px] font-bold">{alertas.length}</div>
	</div>
	<div class="card card-pad min-w-0">
		<div class="text-[12px] text-fg-dim">Avisos enviados</div>
		<div class="num text-[22px] font-bold">{avisados}</div>
	</div>
</div>

<div class="mb-3 flex gap-1.5">
	<button class="chip {aba === 'alertas' ? 'on' : ''}" onclick={() => (aba = 'alertas')}>
		Produtos
	</button>
	<button class="chip {aba === 'clientes' ? 'on' : ''}" onclick={() => (aba = 'clientes')}>
		Clientes
	</button>
</div>

{#if carregado && aba === 'alertas'}
	{#if !alertas.length}
		<div class="card">
			<EmptyState
				icon="sino"
				title="Ninguém observando produtos ainda"
				text="Ligue os alertas em Configurações e divulgue a vitrine."
			/>
		</div>
	{:else}
		<div class="card divide-y divide-[var(--border-soft)]">
			{#each fatia(alertas, pagAlertas) as a (a.id)}
				<div class="flex items-center gap-3 px-4 py-3">
					<Thumb src={a.imagem_url} class="h-12 w-12 shrink-0 rounded-lg object-cover" />
					<div class="min-w-0 flex-1">
						<div class="truncate text-[13.5px] font-semibold">{a.titulo}</div>
						<div class="truncate text-[12px] text-fg-dim">
							{a.expand?.cliente?.name || a.expand?.cliente?.email || 'Cliente'}
							· desde {relativo(a.created)}
							{#if a.preco_alvo > 0}· quer por {brl(a.preco_alvo)}{/if}
							{#if a.avisos}· {a.avisos} aviso(s), último {relativo(a.ultimo_aviso)}{/if}
							{#if a.status === 'indisponivel'}<span class="text-red"> · indisponível</span>{/if}
						</div>
					</div>
					<div class="shrink-0 text-right">
						<div class="num text-[14px] font-bold">{brl(a.preco_atual)}</div>
						<div class="text-[11.5px] text-fg-dim">
							era {brl(a.preco_inicial)}{#if queda(a) > 0}<span class="text-teal-text">
									· -{queda(a)}%
								</span>{/if}
						</div>
					</div>
					{#if ehDono()}<button
							class="btn btn-ghost btn-icon shrink-0"
							aria-label="Remover"
							onclick={() => remover(a)}
						>
							<Icon nome="trash" size={15} />
						</button>{/if}
				</div>
			{/each}
		</div>
		<Paginacao
			pagina={pagAlertas}
			total={alertas.length}
			porPagina={POR_PAGINA}
			onmudar={(p) => (pagAlertas = p)}
		/>
	{/if}
{:else if carregado}
	{#if !clientes.length}
		<div class="card"><EmptyState icon="usuarios" title="Nenhum cliente ainda" /></div>
	{:else}
		<div class="card divide-y divide-[var(--border-soft)]">
			{#each fatia(clientes, pagClientes) as c (c.id)}
				<div class="flex items-center gap-3 px-4 py-3">
					{#if c.avatar}<img
							src={c.avatar}
							alt=""
							class="h-9 w-9 shrink-0 rounded-full object-cover"
							referrerpolicy="no-referrer"
						/>{:else}<div class="h-9 w-9 shrink-0 rounded-full bg-surface-5"></div>{/if}
					<div class="min-w-0 flex-1">
						<div class="truncate text-[13.5px] font-semibold">{c.name || c.email}</div>
						<div class="truncate text-[12px] text-fg-dim">
							{c.email}
							· {c.whatsapp_verificado ? `WhatsApp +${c.whatsapp}` : 'WhatsApp não confirmado'}
							· {porCliente[c.id] || 0} produto(s) · desde {relativo(c.created)}
						</div>
					</div>
					{#if ehDono()}<button
							class="btn btn-ghost btn-icon shrink-0"
							aria-label="Apagar cliente"
							onclick={() => removerCliente(c)}
						>
							<Icon nome="trash" size={15} />
						</button>{/if}
				</div>
			{/each}
		</div>
		<Paginacao
			pagina={pagClientes}
			total={clientes.length}
			porPagina={POR_PAGINA}
			onmudar={(p) => (pagClientes = p)}
		/>
	{/if}
{/if}
