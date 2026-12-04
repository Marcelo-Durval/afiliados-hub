<script lang="ts">
	/** Navegação por páginas: « Anterior · Página X de Y · Próxima ». */
	let {
		pagina,
		total,
		porPagina,
		carregando = false,
		onmudar
	}: {
		pagina: number;
		total: number;
		porPagina: number;
		carregando?: boolean;
		onmudar: (p: number) => void;
	} = $props();
	const paginas = $derived(Math.max(1, Math.ceil(total / porPagina)));
	const de = $derived(total ? (pagina - 1) * porPagina + 1 : 0);
	const ate = $derived(Math.min(total, pagina * porPagina));
</script>

{#if total > 0}
	<nav
		class="mt-4 flex flex-col items-center gap-2 text-[12.5px] text-fg-dim sm:flex-row sm:justify-between"
		aria-label="Páginas"
	>
		<span>{de}–{ate} de {total}</span>
		{#if paginas > 1}
			<div class="flex items-center gap-1.5">
				<button
					class="btn btn-ghost btn-sm"
					disabled={carregando || pagina <= 1}
					onclick={() => onmudar(1)}
					aria-label="Primeira página"
				>
					«
				</button>
				<button
					class="btn btn-ghost btn-sm"
					disabled={carregando || pagina <= 1}
					onclick={() => onmudar(pagina - 1)}
				>
					Anterior
				</button>
				<span class="px-1.5 whitespace-nowrap">Página {pagina} de {paginas}</span>
				<button
					class="btn btn-ghost btn-sm"
					disabled={carregando || pagina >= paginas}
					onclick={() => onmudar(pagina + 1)}
				>
					Próxima
				</button>
				<button
					class="btn btn-ghost btn-sm"
					disabled={carregando || pagina >= paginas}
					onclick={() => onmudar(paginas)}
					aria-label="Última página"
				>
					»
				</button>
			</div>
		{/if}
	</nav>
{/if}
