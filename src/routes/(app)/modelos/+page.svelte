<script lang="ts">
	import { formatarWhatsApp } from '$lib/whatsapp';
	import { onMount } from 'svelte';
	import { pb } from '$lib/pocketbase';
	import { podeEditar } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg } from '$lib/format';
	import { CAMPOS, EXEMPLO, renderizar } from '$lib/modelo';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	let modelos = $state<any[]>([]);
	let categorias = $state<any[]>([]);

	let aberto = $state(false);
	let form = $state<{
		id: string;
		nome: string;
		padrao: boolean;
		categoria: string;
		variacoes: string[];
	}>({ id: '', nome: '', padrao: false, categoria: '', variacoes: [''] });
	let ativa = $state(0);
	let salvando = $state(false);
	let apagar = $state<any>(null);
	let apagarAberto = $state(false);

	let catAberto = $state(false);
	let catForm = $state({ id: '', nome: '', palavras: '' });

	async function carregar() {
		[modelos, categorias] = await Promise.all([
			pb.collection('modelos').getFullList({ sort: '-padrao,nome', expand: 'categoria' }),
			pb.collection('categorias').getFullList({ sort: 'nome' })
		]);
	}
	onMount(carregar);

	function novo() {
		form = {
			id: '',
			nome: '',
			padrao: false,
			categoria: '',
			variacoes: [
				'🔥 *{titulo}*\n\n~De {preco_de}~\n💰 *Por {preco}* ({desconto} OFF)\n🎟️ Cupom: *{cupom}*\n\n👉 {link}'
			]
		};
		ativa = 0;
		aberto = true;
	}
	function editar(m: any) {
		form = {
			id: m.id,
			nome: m.nome,
			padrao: m.padrao,
			categoria: m.categoria || '',
			variacoes: m.variacoes?.length ? [...m.variacoes] : ['']
		};
		ativa = 0;
		aberto = true;
	}

	function inserir(campo: string) {
		const atual = form.variacoes[ativa] || '';
		form.variacoes[ativa] =
			`${atual}${atual && !atual.endsWith('\n') && !atual.endsWith(' ') ? ' ' : ''}{${campo}}`;
	}

	async function salvar() {
		const variacoes = form.variacoes.map((v) => v.trim()).filter(Boolean);
		if (!form.nome.trim()) return toast('Dê um nome ao modelo.', 'warning');
		if (!variacoes.length) return toast('Escreva ao menos um texto.', 'warning');
		salvando = true;
		try {
			const dados = {
				nome: form.nome.trim(),
				padrao: form.padrao,
				categoria: form.categoria,
				variacoes
			};
			const r = form.id
				? await pb.collection('modelos').update(form.id, dados)
				: await pb.collection('modelos').create(dados);
			if (form.padrao) {
				for (const m of modelos.filter((x) => x.padrao && x.id !== r.id))
					await pb.collection('modelos').update(m.id, { padrao: false });
			}
			aberto = false;
			toast('Modelo salvo.', 'success');
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			salvando = false;
		}
	}

	async function confirmarApagar() {
		try {
			await pb.collection('modelos').delete(apagar.id);
			apagarAberto = false;
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	function editarCat(c?: any) {
		catForm = c
			? { id: c.id, nome: c.nome, palavras: c.palavras || '' }
			: { id: '', nome: '', palavras: '' };
		catAberto = true;
	}
	async function salvarCat() {
		try {
			const d = { nome: catForm.nome.trim(), palavras: catForm.palavras };
			if (catForm.id) await pb.collection('categorias').update(catForm.id, d);
			else await pb.collection('categorias').create(d);
			catAberto = false;
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
	async function apagarCat() {
		try {
			await pb.collection('categorias').delete(catForm.id);
			catAberto = false;
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}
</script>

<PageHeader
	title="Modelos de post"
	subtitle="Textos prontos — o sistema só troca os campos. Sem IA, sem custo."
>
	{#snippet actions()}
		{#if podeEditar()}<button class="btn" onclick={novo}>
				<Icon nome="plus" size={15} /> Novo modelo
			</button>{/if}
	{/snippet}
</PageHeader>

{#if !modelos.length}
	<div class="card">
		<EmptyState
			icon="modelos"
			title="Nenhum modelo"
			text="Crie um texto com campos como {'{titulo}'} e {'{preco}'}."
		/>
	</div>
{:else}
	<div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
		{#each modelos as m (m.id)}
			<article class="card flex flex-col">
				<div class="flex items-center gap-2 border-b border-line-soft px-4 py-3">
					<h3 class="heading min-w-0 flex-1 truncate font-bold">{m.nome}</h3>
					{#if m.padrao}<span
							class="chip"
							style="cursor:default; padding: 2px 8px; font-size: 11px"
						>
							padrão
						</span>{/if}
					{#if m.expand?.categoria}<span class="text-[11.5px] text-fg-dim">
							{m.expand.categoria.nome}
						</span>{/if}
				</div>
				<pre
					class="m-3 flex-1 rounded-xl p-3 text-[12.5px] leading-snug break-words whitespace-pre-wrap"
					style="background:#0b141a; color:#e9edef; font-family: var(--font-body)">{@html formatarWhatsApp(
						renderizar(m.variacoes?.[0] || '', EXEMPLO)
					)}</pre>
				<div
					class="flex items-center gap-2 border-t border-line-soft px-4 py-2.5 text-[12px] text-fg-dim"
				>
					<Icon nome="shuffle" size={13} />
					{m.variacoes?.length || 0} variação(ões)
					<span class="flex-1"></span>
					{#if podeEditar()}
						<button
							class="btn btn-ghost btn-icon"
							title="Apagar"
							onclick={() => {
								apagar = m;
								apagarAberto = true;
							}}
						>
							<Icon nome="trash" size={15} />
						</button>
						<button class="btn btn-ghost btn-sm" onclick={() => editar(m)}>
							<Icon nome="pencil" size={13} /> Editar
						</button>
					{/if}
				</div>
			</article>
		{/each}
	</div>
{/if}

<section class="card mt-6">
	<div class="flex items-center justify-between border-b border-line-soft px-5 py-3.5">
		<div>
			<h2 class="section-title">Categorias</h2>
			<p class="text-[12.5px] text-fg-dim">
				Ofertas novas ganham a categoria pelas palavras do título. Grupos podem receber só certas
				categorias.
			</p>
		</div>
		{#if podeEditar()}<button class="btn btn-ghost btn-sm" onclick={() => editarCat()}>
				<Icon nome="plus" size={13} /> Categoria
			</button>{/if}
	</div>
	<div class="flex flex-wrap gap-2 p-4">
		{#each categorias as c (c.id)}
			<button class="chip" disabled={!podeEditar()} onclick={() => editarCat(c)} title={c.palavras}>
				{c.nome}
			</button>
		{/each}
	</div>
</section>

<Modal bind:open={aberto} title={form.id ? 'Editar modelo' : 'Novo modelo'} size="xl">
	<div class="grid gap-5 lg:grid-cols-2">
		<div class="space-y-3">
			<Field label="Nome" required>
				<input class="input" bind:value={form.nome} maxlength="80" />
			</Field>
			<div class="grid grid-cols-2 gap-3">
				<Field label="Usar para a categoria" hint="Opcional">
					<select class="input" bind:value={form.categoria}>
						<option value="">Qualquer</option>
						{#each categorias as c (c.id)}<option value={c.id}>{c.nome}</option>{/each}
					</select>
				</Field>
				<label class="mt-6 flex items-center gap-2 text-[13.5px]">
					<input type="checkbox" bind:checked={form.padrao} /> Modelo padrão
				</label>
			</div>
			<div>
				<div class="mb-1.5 flex flex-wrap items-center gap-1.5">
					<span class="field-label mb-0">Variações</span>
					{#each form.variacoes as _, i (i)}
						<button
							class="chip {ativa === i ? 'on' : ''}"
							style="padding: 3px 10px"
							onclick={() => (ativa = i)}
						>
							{i + 1}
						</button>
					{/each}
					<button
						class="chip"
						style="padding: 3px 10px"
						title="Nova variação"
						onclick={() => {
							form.variacoes.push(form.variacoes[ativa] || '');
							ativa = form.variacoes.length - 1;
						}}
					>
						<Icon nome="plus" size={12} />
					</button>
					{#if form.variacoes.length > 1}
						<button
							class="chip"
							style="padding: 3px 10px"
							title="Remover esta variação"
							onclick={() => {
								form.variacoes.splice(ativa, 1);
								ativa = 0;
							}}
						>
							<Icon nome="trash" size={12} />
						</button>
					{/if}
				</div>
				<textarea class="input mono min-h-[220px] text-[13px]" bind:value={form.variacoes[ativa]}
				></textarea>
				<p class="field-hint">
					Várias variações = o sistema sorteia uma a cada envio (mensagens menos repetidas).
					*negrito*, _itálico_, ~riscado~ como no WhatsApp.
				</p>
			</div>
			<div class="flex flex-wrap gap-1.5">
				{#each CAMPOS as c (c.nome)}
					<button class="btn btn-ghost btn-sm" title={c.descricao} onclick={() => inserir(c.nome)}>
						{'{' + c.nome + '}'}
					</button>
				{/each}
			</div>
		</div>
		<div>
			<span class="field-label">Prévia com um produto de exemplo (sem cupom)</span>
			<div class="rounded-2xl p-3" style="background:#0b141a">
				<div
					class="ml-auto max-w-[95%] rounded-xl rounded-tr-sm px-3 py-2 text-[13.5px] leading-snug break-words whitespace-pre-wrap"
					style="background:#005c4b; color:#e9edef"
				>
					{@html formatarWhatsApp(renderizar(form.variacoes[ativa] || '', EXEMPLO) || '…')}
				</div>
			</div>
			<p class="field-hint">A linha do cupom some porque o exemplo não tem cupom.</p>
		</div>
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (aberto = false)}>Cancelar</button>
		<button class="btn" disabled={salvando} onclick={salvar}>Salvar modelo</button>
	{/snippet}
</Modal>

<Modal bind:open={catAberto} title={catForm.id ? 'Editar categoria' : 'Nova categoria'} size="sm">
	<div class="space-y-3">
		<Field label="Nome" required>
			<input class="input" bind:value={catForm.nome} maxlength="60" />
		</Field>
		<Field
			label="Palavras do título"
			hint="Separadas por vírgula. Ex.: panela, cozinha, organizador"
		>
			<textarea class="input" bind:value={catForm.palavras}></textarea>
		</Field>
	</div>
	{#snippet footer()}
		{#if catForm.id}<button class="btn btn-danger mr-auto" onclick={apagarCat}>Apagar</button>{/if}
		<button class="btn btn-ghost" onclick={() => (catAberto = false)}>Cancelar</button>
		<button class="btn" disabled={!catForm.nome.trim()} onclick={salvarCat}>Salvar</button>
	{/snippet}
</Modal>

<ConfirmDialog
	bind:open={apagarAberto}
	title="Apagar modelo?"
	text={`"${apagar?.nome}" deixa de existir. Posts já agendados não mudam.`}
	confirmLabel="Apagar"
	danger
	onconfirm={confirmarApagar}
/>
