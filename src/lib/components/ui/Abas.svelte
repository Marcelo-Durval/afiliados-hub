<script lang="ts">
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/** Abas sublinhadas de uma tela. `contagem` aparece como número ao lado do nome. */
	type Aba = { id: string; label: string; icone?: string; contagem?: number | string };
	let {
		abas,
		valor = $bindable(''),
		onmudar
	}: { abas: Aba[]; valor?: string; onmudar?: (id: string) => void } = $props();
</script>

<div class="abas" role="tablist">
	{#each abas as a (a.id)}
		<button
			class="aba"
			role="tab"
			aria-selected={valor === a.id}
			onclick={() => {
				valor = a.id;
				onmudar?.(a.id);
			}}
		>
			{#if a.icone}<Icon nome={a.icone} size={15} />{/if}
			{a.label}
			{#if a.contagem !== undefined && a.contagem !== ''}<span class="contagem">
					{a.contagem}
				</span>{/if}
		</button>
	{/each}
</div>
