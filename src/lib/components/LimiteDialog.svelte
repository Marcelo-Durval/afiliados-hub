<script lang="ts">
	import Modal from '$lib/components/ui/Modal.svelte';
	import { pedidoLimite } from '$lib/limite.svelte';
	import { dataHoraBR } from '$lib/format';

	let aberto = $state(false);
	$effect(() => {
		aberto = !!pedidoLimite.resumo;
	});
	// fechar no X / fora = cancelar
	$effect(() => {
		if (!aberto && pedidoLimite.resumo) pedidoLimite.responder?.(null);
	});
	const r = $derived(pedidoLimite.resumo);
	const responder = (d: 'ajustar' | 'ignorar' | null) => pedidoLimite.responder?.(d);
</script>

<Modal bind:open={aberto} title="Vai passar do limite diário" size="sm">
	{#if r}
		<p class="text-[14px] leading-relaxed text-fg-muted">
			{r.total === 1 ? 'Este post passaria' : `${r.total} post(s) passariam`} do limite de
			<strong>{r.limite} posts por dia</strong> do número{r.aquecendo
				? ' (aquecimento do número novo — o limite sobe a cada dia)'
				: ''}. Se agendar assim, {r.total === 1 ? 'ele não sai' : 'eles não saem'} no horário.
		</p>
		<p class="mt-3 text-[13.5px]">
			<strong>Próximo horário vago:</strong>
			{#if r.total === 1}
				{dataHoraBR(r.itens[0].sugestao)}
			{:else}
				{r.dias.map((d) => `${d.dia} (${d.qtd})`).join(', ')}
			{/if}
		</p>
		{#if r.total > 1}
			<details class="mt-2">
				<summary class="cursor-pointer text-[12.5px] text-fg-dim">Ver posts</summary>
				<ul class="mt-1 max-h-48 space-y-1 overflow-y-auto text-[12.5px] text-fg-muted">
					{#each r.itens as it, i (i)}
						<li>
							<span class="font-semibold">{it.titulo}</span> · {it.grupo}: {dataHoraBR(it.pedido)} →
							{dataHoraBR(it.sugestao)}
						</li>
					{/each}
				</ul>
			</details>
		{/if}
		<p class="mt-3 text-[12px] text-fg-dim">
			Passar do limite aumenta o risco de o WhatsApp restringir ou banir o número.
		</p>
	{/if}
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => responder(null)}>Cancelar</button>
		<button class="btn btn-ghost" onclick={() => responder('ignorar')}>
			Manter o horário (passa do limite)
		</button>
		<button class="btn" onclick={() => responder('ajustar')}>Remarcar para o próximo vago</button>
	{/snippet}
</Modal>
