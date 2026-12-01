<script lang="ts">
	import { ICONES } from './icones';

	let {
		nome = '',
		size = 18,
		class: className = ''
	}: { nome?: string | null; size?: number; class?: string } = $props();

	const Icone = $derived(nome ? ICONES[nome] : null);
</script>

{#if Icone}
	<Icone {size} class={className} />
{/if}
