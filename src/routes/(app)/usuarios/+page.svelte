<script lang="ts">
	import { onMount } from 'svelte';
	import { pb } from '$lib/pocketbase';
	import { appState } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg, relativo } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	const PAPEIS = [
		{ id: 'dono', nome: 'Dono', desc: 'Tudo: credenciais, WhatsApp, equipe e configurações.' },
		{ id: 'editor', nome: 'Editor', desc: 'Aprova ofertas, edita textos, agenda e envia.' },
		{ id: 'analista', nome: 'Analista', desc: 'Só vê ofertas, programação e relatórios.' }
	];

	let usuarios = $state<any[]>([]);
	let aberto = $state(false);
	let form = $state({ id: '', name: '', email: '', username: '', role: 'editor' });
	let senhaGerada = $state('');
	let salvando = $state(false);
	let remover = $state<any>(null);
	let removerAberto = $state(false);

	async function carregar() {
		usuarios = await pb.collection('users').getFullList({ sort: 'role,name' });
	}
	onMount(carregar);

	function gerarSenha() {
		const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
		const buf = new Uint32Array(12);
		crypto.getRandomValues(buf);
		return Array.from(buf, (n) => a[n % a.length]).join('');
	}

	function novo() {
		form = { id: '', name: '', email: '', username: '', role: 'editor' };
		senhaGerada = '';
		aberto = true;
	}
	function editar(u: any) {
		form = { id: u.id, name: u.name, email: u.email, username: u.username || '', role: u.role };
		senhaGerada = '';
		aberto = true;
	}

	// nome de usuário: minúsculo, sem espaço nem acento
	function usuarioLimpo() {
		return form.username.trim().toLowerCase();
	}
	const usuarioValido = $derived(
		!form.username.trim() || /^[a-z0-9._-]{3,40}$/.test(usuarioLimpo())
	);

	async function salvar() {
		salvando = true;
		try {
			if (form.id) {
				await pb.collection('users').update(form.id, {
					name: form.name,
					username: usuarioLimpo(),
					role: form.role
				});
				aberto = false;
				toast('Acesso atualizado.', 'success');
			} else {
				const senha = gerarSenha();
				await pb.collection('users').create({
					name: form.name,
					email: form.email.trim(),
					username: usuarioLimpo(),
					emailVisibility: true,
					role: form.role,
					ativo: true,
					password: senha,
					passwordConfirm: senha
				});
				senhaGerada = senha;
			}
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			salvando = false;
		}
	}

	async function redefinirSenha(u: any) {
		const senha = gerarSenha();
		try {
			await pb.collection('users').update(u.id, { password: senha, passwordConfirm: senha });
			form = { id: u.id, name: u.name, email: u.email, username: u.username || '', role: u.role };
			senhaGerada = senha;
			aberto = true;
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function alternarAtivo(u: any) {
		try {
			await pb.collection('users').update(u.id, { ativo: !u.ativo });
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function confirmarRemover() {
		try {
			await pb.collection('users').delete(remover.id);
			removerAberto = false;
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	const mensagem = $derived(
		`Seu acesso ao painel de ofertas:\n${location.origin}\n${form.username ? `Usuário: ${form.username} (ou o e-mail ${form.email})` : `E-mail: ${form.email}`}\nSenha: ${senhaGerada}`
	);
	function copiar() {
		navigator.clipboard.writeText(mensagem).then(() => toast('Copiado.', 'success'));
	}
</script>

<PageHeader title="Equipe" subtitle="Quem administra as ofertas e o que cada um pode fazer">
	{#snippet actions()}<button class="btn" onclick={novo}>
			<Icon nome="plus" size={15} /> Convidar
		</button>{/snippet}
</PageHeader>

<details class="mb-4 sm:hidden">
	<summary class="cursor-pointer text-[13px] font-semibold text-fg-muted">
		O que cada papel pode fazer
	</summary>
	<div class="mt-2 grid gap-2">
		{#each PAPEIS as p (p.id)}
			<div class="card px-4 py-3">
				<StatusBadge status={p.id} />
				<p class="mt-1.5 text-[12.5px] text-fg-dim">{p.desc}</p>
			</div>
		{/each}
	</div>
</details>
<div class="mb-4 hidden gap-2 sm:grid sm:grid-cols-3">
	{#each PAPEIS as p (p.id)}
		<div class="card px-4 py-3">
			<StatusBadge status={p.id} />
			<p class="mt-1.5 text-[12.5px] text-fg-dim">{p.desc}</p>
		</div>
	{/each}
</div>

<div class="card divide-y divide-[var(--border-soft)]">
	{#each usuarios as u (u.id)}
		<div class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
			<div class="min-w-0 flex-1">
				<div class="truncate text-[13.5px] font-semibold">
					{u.name || '—'}
					{#if u.id === appState.usuario?.id}<span class="text-[11.5px] font-normal text-fg-dim">
							(você)
						</span>{/if}
				</div>
				<div class="truncate text-[12px] text-fg-dim">
					{u.username ? `@${u.username} · ` : ''}{u.email} · desde {relativo(u.created)}
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-1.5">
				<StatusBadge status={u.role} />
				{#if !u.ativo}<StatusBadge status="inativo" />{/if}
				<button class="btn btn-ghost btn-icon" title="Editar papel" onclick={() => editar(u)}>
					<Icon nome="pencil" size={15} />
				</button>
				{#if u.id !== appState.usuario?.id}
					<button class="btn btn-ghost btn-sm" onclick={() => redefinirSenha(u)}>Nova senha</button>
					<button class="btn btn-ghost btn-sm" onclick={() => alternarAtivo(u)}>
						{u.ativo ? 'Desativar' : 'Reativar'}
					</button>
					<button
						class="btn btn-ghost btn-icon"
						title="Remover"
						onclick={() => {
							remover = u;
							removerAberto = true;
						}}
					>
						<Icon nome="trash" size={15} />
					</button>
				{/if}
			</div>
		</div>
	{/each}
</div>

<Modal
	bind:open={aberto}
	title={senhaGerada ? 'Acesso pronto' : form.id ? 'Editar acesso' : 'Convidar pessoa'}
	size="sm"
>
	{#if senhaGerada}
		<p class="mb-2 text-[13.5px] text-fg-muted">Envie para a pessoa. A senha só aparece agora.</p>
		<pre class="rounded-lg bg-surface-3 p-3 text-[13px] whitespace-pre-wrap">{mensagem}</pre>
	{:else}
		<div class="space-y-3">
			<Field label="Nome"><input class="input" bind:value={form.name} /></Field>
			<Field label="E-mail" required>
				<input class="input" type="email" bind:value={form.email} disabled={!!form.id} />
			</Field>
			<Field
				label="Usuário (opcional)"
				hint="Para entrar sem digitar o e-mail. De 3 a 40 letras minúsculas, números, ponto, hífen ou _."
			>
				<input
					class="input"
					bind:value={form.username}
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
					placeholder="ex.: erika"
				/>
				{#if !usuarioValido}<span class="mt-1 block text-[12px] text-red">
						Use só letras minúsculas sem acento, números, ponto, hífen ou _ (mínimo 3).
					</span>{/if}
			</Field>
			<div>
				<span class="field-label">Papel</span>
				<div class="space-y-1.5">
					{#each PAPEIS as p (p.id)}
						<label
							class="flex cursor-pointer items-start gap-2 rounded-lg border border-line px-3 py-2 {form.role ===
							p.id
								? 'border-accent'
								: ''}"
						>
							<input type="radio" class="mt-1" value={p.id} bind:group={form.role} />
							<span>
								<b class="text-[13.5px]">{p.nome}</b><br /><span class="text-[12px] text-fg-dim">
									{p.desc}
								</span>
							</span>
						</label>
					{/each}
				</div>
			</div>
		</div>
	{/if}
	{#snippet footer()}
		{#if senhaGerada}
			<button class="btn btn-ghost" onclick={copiar}>
				<Icon nome="copy" size={14} /> Copiar mensagem
			</button>
			<button class="btn" onclick={() => (aberto = false)}>Pronto</button>
		{:else}
			<button class="btn btn-ghost" onclick={() => (aberto = false)}>Cancelar</button>
			<button
				class="btn"
				disabled={salvando || !usuarioValido || (!form.id && !form.email.trim())}
				onclick={salvar}
			>
				{form.id ? 'Salvar' : 'Criar acesso'}
			</button>
		{/if}
	{/snippet}
</Modal>

<ConfirmDialog
	bind:open={removerAberto}
	title="Remover acesso?"
	text={`${remover?.email} perde o acesso. O histórico do que essa pessoa fez continua.`}
	confirmLabel="Remover"
	danger
	onconfirm={confirmarRemover}
/>
