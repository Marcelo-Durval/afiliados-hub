<script lang="ts">
	/**
	 * Estado de carregamento de listas.
	 * - `linhas`: esqueleto no lugar da lista (troca de aba/filtro, 1ª carga)
	 * - sem `linhas`: só a barrinha animada no topo (atualizando o que já está na tela)
	 */
	let {
		linhas = 0,
		tipo = 'lista',
		texto = 'Carregando…'
	}: { linhas?: number; tipo?: 'lista' | 'cards'; texto?: string } = $props();
</script>

{#if linhas}
	<div class="sr-only" role="status">{texto}</div>
	{#if tipo === 'cards'}
		<div class="grid gap-3 md:grid-cols-2" aria-hidden="true">
			{#each Array(linhas) as _, i (i)}
				<div class="card flex gap-3 p-4">
					<div class="esq h-20 w-20 shrink-0 rounded-lg"></div>
					<div class="flex-1 space-y-2 pt-1">
						<div class="esq h-3.5 w-4/5 rounded"></div>
						<div class="esq h-3.5 w-2/5 rounded"></div>
						<div class="esq h-3 w-3/5 rounded"></div>
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="card divide-y divide-[var(--border-soft)]" aria-hidden="true">
			{#each Array(linhas) as _, i (i)}
				<div class="flex items-center gap-3 px-4 py-3.5">
					<div class="esq h-4 w-11 rounded"></div>
					<div class="esq h-11 w-11 shrink-0 rounded-lg"></div>
					<div class="flex-1 space-y-2">
						<div class="esq h-3.5 rounded" style="width: {70 - (i % 3) * 12}%"></div>
						<div class="esq h-3 w-1/3 rounded"></div>
					</div>
					<div class="esq hidden h-6 w-20 rounded-full sm:block"></div>
				</div>
			{/each}
		</div>
	{/if}
{:else}
	<div class="barra" role="status" aria-label={texto}><span></span></div>
{/if}

<style>
	.esq {
		background: linear-gradient(
			90deg,
			var(--surface-4) 0%,
			var(--border) 50%,
			var(--surface-4) 100%
		);
		background-size: 200% 100%;
		animation: brilho 1.2s ease-in-out infinite;
	}
	@keyframes brilho {
		0% {
			background-position: 100% 0;
		}
		100% {
			background-position: -100% 0;
		}
	}
	.barra {
		position: relative;
		height: 3px;
		overflow: hidden;
		border-radius: 3px;
		background: rgba(var(--accent-rgb, 37, 99, 235), 0.15);
	}
	.barra span {
		position: absolute;
		inset: 0 auto 0 0;
		width: 35%;
		border-radius: 3px;
		background: var(--accent);
		animation: corre 1s ease-in-out infinite;
	}
	@keyframes corre {
		0% {
			left: -35%;
		}
		100% {
			left: 100%;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.esq,
		.barra span {
			animation: none;
		}
	}
</style>
