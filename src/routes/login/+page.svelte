<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { pb, SESSAO_EXPIRADA_KEY } from '$lib/pocketbase';
	import { erroMsg } from '$lib/format';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import { aplicarCorDaMarca } from '$lib/theme.svelte';

	let marca = $state<{ nome: string; logo: string; cor: string } | null>(null);

	let identidade = $state('');
	let senha = $state('');
	let carregando = $state(false);
	let erro = $state('');
	let aviso = $state('');

	onMount(() => {
		if (pb.authStore.isValid) goto(destino(), { replaceState: true });
		fetch('/api/app/publico')
			.then((r) => r.json())
			.then((m) => {
				marca = m;
				aplicarCorDaMarca(m.cor);
			})
			.catch(() => {});
		try {
			if (sessionStorage.getItem(SESSAO_EXPIRADA_KEY)) {
				aviso = 'Sua sessão expirou. Entre de novo.';
				sessionStorage.removeItem(SESSAO_EXPIRADA_KEY);
			}
		} catch {
			/* sem storage */
		}
	});

	// para onde voltar depois do login (só caminhos internos)
	function destino(): string {
		const v = new URLSearchParams(location.search).get('volta') || '/';
		return v.startsWith('/') && !v.startsWith('//') ? v : '/';
	}

	async function entrar(ev: SubmitEvent) {
		ev.preventDefault();
		erro = '';
		carregando = true;
		try {
			// usuário é sempre minúsculo; o e-mail vai como foi digitado
			const id = identidade.trim();
			await pb
				.collection('users')
				.authWithPassword(id.includes('@') ? id : id.toLowerCase(), senha);
			goto(destino(), { replaceState: true });
		} catch (e: any) {
			erro = e?.status === 400 ? 'Usuário/e-mail ou senha incorretos.' : erroMsg(e);
		} finally {
			carregando = false;
		}
	}
</script>

<svelte:head><title>Entrar · Afiliados Hub</title></svelte:head>

<main class="flex min-h-dvh items-center justify-center px-4 py-10">
	<div class="w-full max-w-sm">
		<div class="mb-7 flex items-center gap-3">
			{#if marca?.logo}
				<img src={marca.logo} alt="" class="h-11 w-11 rounded-lg object-contain" />
			{:else}
				<div
					class="flex h-11 w-11 items-center justify-center rounded-lg"
					style="background: var(--accent); color: var(--accent-ink)"
				>
					<Icon nome="sacola" size={22} />
				</div>
			{/if}
			<div>
				<h1 class="heading text-[22px] leading-tight font-bold">
					{marca?.nome || 'Afiliados Hub'}
				</h1>
				<p class="text-[13px] text-fg-dim">Ofertas no WhatsApp no piloto automático</p>
			</div>
		</div>

		<form class="card card-pad space-y-4" onsubmit={entrar}>
			{#if aviso}<p
					class="rounded-lg px-3 py-2 text-[13px]"
					style="background: var(--yellow-soft); color: var(--yellow)"
				>
					{aviso}
				</p>{/if}
			<label class="block">
				<span class="field-label">E-mail ou usuário</span>
				<input
					class="input"
					type="text"
					autocapitalize="none"
					spellcheck="false"
					autocomplete="username"
					bind:value={identidade}
					required
				/>
			</label>
			<label class="block">
				<span class="field-label">Senha</span>
				<input
					class="input"
					type="password"
					autocomplete="current-password"
					bind:value={senha}
					required
				/>
			</label>
			{#if erro}<p class="text-[13px] text-red">{erro}</p>{/if}
			<button class="btn w-full" disabled={carregando}>
				{carregando ? 'Entrando…' : 'Entrar'}
			</button>
		</form>
	</div>
</main>
