<script lang="ts">
	import { onMount } from 'svelte';
	import { brl } from '$lib/format';
	import { aplicarCorDaMarca } from '$lib/theme.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import VitrineAlertas from '$lib/components/VitrineAlertas.svelte';

	/**
	 * Vitrine pública (sem login): ofertas do dia + convites dos canais.
	 * Para link na bio do Instagram/TikTok e captação de membros.
	 */
	let dados = $state<any>(null);
	let erro = $state('');
	let categoria = $state('');

	onMount(async () => {
		try {
			const r = await fetch('/api/app/vitrine');
			if (!r.ok)
				throw new Error(
					r.status === 404 ? 'Vitrine desligada.' : 'Não foi possível carregar as ofertas.'
				);
			dados = await r.json();
			aplicarCorDaMarca(dados.cor);
			document.title = `${dados.titulo} · ${dados.nome}`;
		} catch (e: any) {
			erro = e.message;
		}
	});

	const categorias = $derived.by(() => {
		const m = new Map<string, any>();
		for (const o of dados?.ofertas || []) if (o.categoria) m.set(o.categoria.nome, o.categoria);
		return [...m.values()];
	});
	const lista = $derived(
		(dados?.ofertas || []).filter((o: any) => !categoria || o.categoria?.nome === categoria)
	);
</script>

<svelte:head>
	<title>Ofertas do dia</title>
	<meta name="robots" content="index, follow" />
</svelte:head>

<main class="mx-auto min-h-dvh w-full max-w-5xl px-4 py-6 sm:px-6">
	{#if erro}
		<p class="py-20 text-center text-fg-dim">{erro}</p>
	{:else if !dados}
		<p class="py-20 text-center text-fg-dim">Carregando ofertas…</p>
	{:else}
		<header class="mb-5 flex items-center gap-3">
			{#if dados.logo}
				<img src={dados.logo} alt="" class="h-12 w-12 rounded-xl object-contain" />
			{:else}
				<div
					class="flex h-12 w-12 items-center justify-center rounded-xl"
					style="background: var(--accent); color: var(--accent-ink)"
				>
					<Icon nome="sacola" size={24} />
				</div>
			{/if}
			<div class="min-w-0">
				<h1 class="heading truncate text-[20px] font-bold">{dados.nome}</h1>
				<p class="text-[13px] text-fg-dim">{dados.titulo}</p>
			</div>
		</header>

		{#if dados.texto}<p class="mb-4 text-[14px] text-fg-muted">{dados.texto}</p>{/if}

		{#if dados.alertas}<VitrineAlertas comMl={dados.alertas_ml} />{/if}

		{#if dados.canais.length}
			<section class="card mb-5 p-4">
				<p class="mb-2 text-[13.5px] font-semibold">Receba as ofertas no WhatsApp</p>
				<div class="flex flex-wrap gap-2">
					{#each dados.canais as c (c.convite)}
						<a href={c.convite} target="_blank" rel="noopener" class="btn btn-sm">
							<Icon nome="canal" size={14} />
							{c.nome}
						</a>
					{/each}
				</div>
			</section>
		{/if}

		{#if categorias.length > 1}
			<div class="mb-4 flex flex-wrap gap-1.5">
				<button class="chip {categoria === '' ? 'on' : ''}" onclick={() => (categoria = '')}>
					Todas
				</button>
				{#each categorias as c (c.nome)}
					<button
						class="chip {categoria === c.nome ? 'on' : ''}"
						onclick={() => (categoria = c.nome)}
					>
						<span class="h-2 w-2 rounded-full" style="background: {c.cor || 'var(--accent)'}"
						></span>{c.nome}
					</button>
				{/each}
			</div>
		{/if}

		{#if !lista.length}
			<p class="py-16 text-center text-fg-dim">Nenhuma oferta agora. Volte mais tarde!</p>
		{:else}
			<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
				{#each lista as o (o.id)}
					<a
						href={o.url}
						target="_blank"
						rel="noopener sponsored"
						class="card flex flex-col overflow-hidden text-fg transition hover:border-[rgba(var(--accent-rgb),.45)]"
					>
						<Thumb src={o.imagem} class="aspect-square w-full object-cover" />
						<div class="flex flex-1 flex-col p-3">
							<h2 class="line-clamp-2 text-[13px] leading-snug font-semibold">{o.titulo}</h2>
							<div class="mt-auto pt-2">
								{#if o.preco_de > o.preco}<div class="text-[11.5px] text-fg-dim line-through">
										{brl(o.preco_de)}
									</div>{/if}
								<div class="flex items-baseline gap-1.5">
									<span class="num text-[16px] font-bold">{brl(o.preco)}</span>
									{#if o.desconto > 0 && o.preco_de > o.preco}<span
											class="text-[11.5px] font-semibold text-teal-text"
										>
											-{Math.round(o.desconto)}%
										</span>{/if}
								</div>
								<span class="btn btn-sm mt-2 w-full">Ver oferta</span>
							</div>
						</div>
					</a>
				{/each}
			</div>
		{/if}
		<p class="mt-8 text-center text-[11.5px] text-fg-dim">
			Links de afiliado: podemos ganhar uma comissão nas compras, sem custo extra para você. Preços
			e estoque sujeitos a alteração pela loja.
		</p>
	{/if}
</main>
