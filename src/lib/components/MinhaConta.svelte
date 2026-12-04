<script lang="ts">
	import { pb } from '$lib/pocketbase';
	import { appState } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg } from '$lib/format';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Field from '$lib/components/ui/Field.svelte';

	/** Troca da própria senha (pede a atual). Depois entra de novo com a nova, sem derrubar a sessão. */
	let { open = $bindable(false) }: { open?: boolean } = $props();

	let atual = $state('');
	let nova = $state('');
	let confirma = $state('');
	let mostrar = $state(false);
	let salvando = $state(false);
	let erro = $state('');

	$effect(() => {
		if (open) {
			atual = nova = confirma = erro = '';
			mostrar = false;
		}
	});

	const problema = $derived(
		!nova
			? ''
			: nova.length < 8
				? 'A nova senha precisa ter pelo menos 8 caracteres.'
				: nova === atual
					? 'A nova senha precisa ser diferente da atual.'
					: confirma && confirma !== nova
						? 'A confirmação não bate com a nova senha.'
						: ''
	);
	const pode = $derived(!!atual && nova.length >= 8 && confirma === nova && !problema);

	async function salvar(ev: SubmitEvent) {
		ev.preventDefault();
		if (!pode || !appState.usuario) return;
		salvando = true;
		erro = '';
		const email = appState.usuario.email;
		try {
			await pb.collection('users').update(appState.usuario.id, {
				oldPassword: atual,
				password: nova,
				passwordConfirm: confirma
			});
		} catch (e: any) {
			const d = e?.response?.data || {};
			erro = d.oldPassword ? 'Senha atual incorreta.' : erroMsg(e);
			salvando = false;
			return;
		}
		// trocar a senha invalida o login atual: entra de novo com a senha nova
		try {
			await pb.collection('users').authWithPassword(email, nova);
		} catch {
			toast('Senha trocada. Entre de novo com a senha nova.', 'success');
			pb.authStore.clear();
			return;
		}
		salvando = false;
		open = false;
		toast('Senha trocada.', 'success');
	}
</script>

<Modal bind:open title="Minha conta" subtitle={appState.usuario?.email} size="sm">
	<form id="form-senha" class="space-y-3" onsubmit={salvar}>
		<input
			type="email"
			class="hidden"
			autocomplete="username"
			value={appState.usuario?.email || ''}
			readonly
		/>
		<Field label="Senha atual">
			<input
				class="input"
				type={mostrar ? 'text' : 'password'}
				autocomplete="current-password"
				bind:value={atual}
			/>
		</Field>
		<Field label="Nova senha" hint="Pelo menos 8 caracteres.">
			<input
				class="input"
				type={mostrar ? 'text' : 'password'}
				autocomplete="new-password"
				bind:value={nova}
			/>
		</Field>
		<Field label="Confirmar nova senha">
			<input
				class="input"
				type={mostrar ? 'text' : 'password'}
				autocomplete="new-password"
				bind:value={confirma}
			/>
		</Field>
		<label class="flex items-center gap-2 text-[12.5px] text-fg-muted">
			<input type="checkbox" bind:checked={mostrar} /> Mostrar senhas
		</label>
		{#if problema || erro}<p class="text-[12.5px] text-red">{erro || problema}</p>{/if}
		{#if appState.usuario?.role !== 'dono'}<p class="text-[11.5px] text-fg-dim">
				Esqueceu a senha atual? Peça ao dono da conta uma senha nova em Equipe.
			</p>{/if}
	</form>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (open = false)}>Cancelar</button>
		<button class="btn" type="submit" form="form-senha" disabled={!pode || salvando}>
			{salvando ? 'Salvando…' : 'Trocar senha'}
		</button>
	{/snippet}
</Modal>
