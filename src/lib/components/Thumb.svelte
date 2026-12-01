<script lang="ts">
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	let { src = '', class: cls = '' }: { src?: string; class?: string } = $props();
	let falhou = $state(false);
	$effect(() => {
		void src;
		falhou = false;
	});
</script>

{#if src && !falhou}
	<img
		{src}
		alt=""
		class={cls}
		loading="lazy"
		referrerpolicy="no-referrer"
		onerror={() => (falhou = true)}
	/>
{:else}
	<div class="flex items-center justify-center bg-surface-5 text-fg-dim {cls}">
		<Icon nome="package" size={16} />
	</div>
{/if}
