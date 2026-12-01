<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { initTheme } from '$lib/theme.svelte';
	import Toasts from '$lib/components/Toasts.svelte';

	let { children } = $props();
	onMount(initTheme);
</script>

<svelte:head><title>Afiliados Hub</title></svelte:head>

{@render children()}
<Toasts />
