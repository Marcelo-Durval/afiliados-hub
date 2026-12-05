<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api } from '$lib/pocketbase';
	import { podeEditar, algumaTem, appState } from '$lib/state.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Abas from '$lib/components/ui/Abas.svelte';
	import Base from '$lib/components/ofertas/Base.svelte';
	import BuscarLojas from '$lib/components/ofertas/BuscarLojas.svelte';
	import Relampago from '$lib/components/ofertas/Relampago.svelte';
	import FontesOfertas from '$lib/components/FontesOfertas.svelte';

	/**
	 * Ofertas: um lugar só para tudo que entra na base —
	 * a base em si, a busca nas lojas (sem gravar), o Relâmpago e as fontes (canais seguidos).
	 */
	const SUBTITULO: Record<string, string> = {
		base: 'Aprove, ajuste o texto e agende nos canais',
		buscar: 'Consulte as lojas sem gravar nada e importe só o que escolher',
		relampago: 'Promoções com fim marcado: escolha e agende antes de acabar',
		fontes: 'Canais de outros afiliados que viram ofertas com o seu link'
	};

	const abas = $derived(
		[
			{ id: 'base', label: 'Minha base', icone: 'ofertas' },
			podeEditar() ? { id: 'buscar', label: 'Buscar nas lojas', icone: 'pesquisa' } : null,
			podeEditar() && (algumaTem('relampago') || !appState.plataformas.some((p) => p.configurada))
				? { id: 'relampago', label: 'Relâmpago', icone: 'raio' }
				: null,
			{ id: 'fontes', label: 'Fontes', icone: 'fonte' }
		].filter((a) => a !== null) as { id: string; label: string; icone: string }[]
	);

	let aba = $state(page.url.searchParams.get('aba') || 'base');
	// as abas já abertas ficam montadas (não perdem filtros e resultados ao trocar)
	let abertas = $state<string[]>([]);
	$effect(() => {
		if (!abas.some((a) => a.id === aba)) aba = 'base';
		if (!abertas.includes(aba)) abertas = [...abertas, aba];
	});

	function mudar(id: string) {
		const u = new URL(page.url);
		if (id === 'base') u.searchParams.delete('aba');
		else u.searchParams.set('aba', id);
		goto(u.pathname + u.search, { replaceState: true, noScroll: true, keepFocus: true });
	}

	let waConectado = $state(false);
	onMount(() => {
		api<any>('whatsapp/status')
			.then((w) => (waConectado = w?.status === 'WORKING'))
			.catch(() => {});
	});
</script>

<PageHeader title="Ofertas" subtitle={SUBTITULO[aba] || ''} />

<Abas {abas} bind:valor={aba} onmudar={mudar} />

<div class:hidden={aba !== 'base'}><Base /></div>
{#if abertas.includes('buscar')}<div class:hidden={aba !== 'buscar'}><BuscarLojas /></div>{/if}
{#if abertas.includes('relampago')}<div class:hidden={aba !== 'relampago'}><Relampago /></div>{/if}
{#if abertas.includes('fontes')}<div class:hidden={aba !== 'fontes'}>
		<FontesOfertas conectado={waConectado} />
	</div>{/if}
