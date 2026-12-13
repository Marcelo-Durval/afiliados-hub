<script lang="ts">
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { ehDono } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	// legíveis no tema claro e no escuro
	const CORES = [
		'#1f6feb',
		'#15803d',
		'#b45309',
		'#dc2626',
		'#7c3aed',
		'#0891b2',
		'#db2777',
		'#4b5563'
	];

	let categorias = $state<any[]>([]);
	let destinos = $state<any[]>([]);
	let modelos = $state<any[]>([]);
	let contagem = $state<Record<string, number>>({});

	let aberto = $state(false);
	let form = $state({
		id: '',
		nome: '',
		palavras: '',
		busca_palavras: '',
		aprendidas: 0,
		shopee_cats: [] as string[],
		destinos: [] as string[],
		modelo: '',
		ativa: true,
		cor: CORES[0]
	});
	let salvando = $state(false);
	let apagarAberto = $state(false);

	async function carregar() {
		const [c, g, m] = await Promise.all([
			pb.collection('categorias').getFullList({ sort: 'nome', expand: 'destinos,modelo' }),
			pb.collection('grupos').getFullList({ sort: 'tipo,nome' }),
			pb.collection('modelos').getFullList({ sort: 'nome' })
		]);
		categorias = c;
		destinos = g;
		modelos = m;
		// ofertas novas por categoria
		const novas = await pb
			.collection('ofertas')
			.getFullList({ filter: "status = 'nova'", fields: 'categoria' });
		const cont: Record<string, number> = {};
		for (const o of novas) cont[o.categoria || ''] = (cont[o.categoria || ''] || 0) + 1;
		contagem = cont;
	}
	onMount(carregar);

	function abrir(c?: any) {
		form = c
			? {
					id: c.id,
					nome: c.nome,
					palavras: c.palavras || '',
					busca_palavras: c.busca_palavras || '',
					aprendidas: (c.shopee_cats || []).length,
					shopee_cats: [...(c.shopee_cats || [])].map(String),
					destinos: [...(c.destinos || [])],
					modelo: c.modelo || '',
					ativa: c.ativa !== false,
					cor: c.cor || CORES[0]
				}
			: {
					id: '',
					nome: '',
					palavras: '',
					busca_palavras: '',
					aprendidas: 0,
					shopee_cats: [] as string[],
					destinos: [],
					modelo: '',
					ativa: true,
					cor: CORES[categorias.length % CORES.length]
				};
		aprendidasLista = null;
		esquecidas = [];
		aberto = true;
	}

	// categorias da Shopee aprendidas: a equipe confere e esquece as erradas
	let aprendidasLista = $state<any[] | null>(null);
	let esquecidas = $state<string[]>([]);
	let carregandoAprendidas = $state(false);
	async function verAprendidas() {
		carregandoAprendidas = true;
		try {
			aprendidasLista = (await api(`categorias/${form.id}/aprendidas`)).itens;
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			carregandoAprendidas = false;
		}
	}

	async function salvar() {
		salvando = true;
		try {
			const dados = {
				nome: form.nome.trim(),
				palavras: form.palavras,
				busca_palavras: form.busca_palavras,
				destinos: form.destinos,
				modelo: form.modelo,
				ativa: form.ativa,
				cor: form.cor
			} as Record<string, any>;
			if (esquecidas.length)
				dados.shopee_cats = form.shopee_cats.filter((x) => !esquecidas.includes(x));
			if (form.id) await pb.collection('categorias').update(form.id, dados);
			else await pb.collection('categorias').create(dados);
			aberto = false;
			toast('Categoria salva.', 'success');
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			salvando = false;
		}
	}

	async function apagar() {
		try {
			await pb.collection('categorias').delete(form.id);
			apagarAberto = false;
			aberto = false;
			carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	const semDestino = $derived(categorias.filter((c) => c.ativa !== false && !c.destinos?.length));
</script>

<PageHeader
	title="Categorias"
	subtitle="Cada categoria classifica a oferta e diz em qual canal ela é publicada"
>
	{#snippet actions()}
		{#if ehDono()}<button class="btn" onclick={() => abrir()}>
				<Icon nome="plus" size={15} /> Nova categoria
			</button>{/if}
	{/snippet}
</PageHeader>

{#if semDestino.length}
	<p
		class="card mb-4 flex items-start gap-2 px-4 py-3 text-[13px]"
		style="border-color: rgba(var(--yellow-rgb), .4); color: var(--yellow)"
	>
		<Icon nome="alert" size={16} class="mt-0.5 shrink-0" />
		<span>
			Sem canal de destino: <b>{semDestino.map((c) => c.nome).join(', ')}</b>. Ofertas dessas
			categorias não podem ser agendadas até escolher o canal.
		</span>
	</p>
{/if}
{#if contagem['']}
	<a
		href="/ofertas?sem_categoria=1"
		class="card mb-4 flex items-center gap-2 px-4 py-3 text-[13px] text-fg-muted"
	>
		<Icon nome="info" size={16} />
		<span>
			<b class="text-fg">{contagem['']}</b> oferta(s) nova(s) sem categoria — classifique na tela Ofertas.
		</span>
	</a>
{/if}

{#if !categorias.length}
	<div class="card">
		<EmptyState
			icon="tag"
			title="Nenhuma categoria"
			text="Crie uma categoria para cada canal (ex.: Casa → canal Achadinhos Casa)."
		/>
	</div>
{:else}
	<div class="card overflow-hidden">
		<table class="tabela-m table">
			<thead>
				<tr>
					<th>Categoria</th>
					<th>Publica em</th>
					<th class="w-40">Modelo de post</th>
					<th class="w-28 text-right">Palavras</th>
					<th class="w-28 text-right">Novas</th>
					<th class="w-12"><span class="sr-only">Editar</span></th>
				</tr>
			</thead>
			<tbody>
				{#each categorias as c (c.id)}
					<tr
						class="{ehDono() ? 'click' : ''} {c.ativa === false ? 'opacity-60' : ''}"
						onclick={() => ehDono() && abrir(c)}
					>
						<td class="m-titulo">
							<span class="inline-flex items-center gap-2">
								<span
									class="h-2.5 w-2.5 shrink-0 rounded-full"
									style="background: {c.cor || 'var(--accent)'}"
								></span>
								<span class="font-semibold">{c.nome}</span>
								{#if c.ativa === false}<span class="selo">desativada</span>{/if}
							</span>
						</td>
						<td class="m-info">
							{#if c.expand?.destinos?.length}
								<span class="inline-flex flex-wrap gap-x-3 gap-y-1">
									{#each c.expand.destinos as d (d.id)}
										<span class="inline-flex items-center gap-1.5" class:text-red={!d.ativo}>
											<Icon
												nome={d.tipo === 'canal' ? 'canal' : 'whatsapp'}
												size={13}
											/>{d.nome}{#if !d.ativo}<span class="text-[11px]"> (desativado) </span>{/if}
										</span>
									{/each}
								</span>
							{:else}
								<span class="inline-flex items-center gap-1.5 font-semibold text-yellow">
									<Icon nome="alert" size={13} /> Nenhum canal
								</span>
							{/if}
						</td>
						<td class="m-oculto text-fg-muted">{c.expand?.modelo?.nome || 'Padrão'}</td>
						<td class="m-oculto num text-right text-fg-muted">
							{c.palavras ? c.palavras.split(',').filter((x: string) => x.trim()).length : 0}
						</td>
						<td class="m-fim num text-right">
							{#if contagem[c.id]}<a
									href="/ofertas"
									class="selo selo-borda"
									onclick={(e) => e.stopPropagation()}
								>
									{contagem[c.id]} nova(s)
								</a>{:else}<span class="text-fg-dim">—</span>{/if}
						</td>
						<td class="m-oculto text-right text-fg-dim">
							{#if ehDono()}<Icon nome="pencil" size={14} />{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<Modal bind:open={aberto} title={form.id ? 'Editar categoria' : 'Nova categoria'}>
	<div class="space-y-4">
		<div class="flex gap-3">
			<div class="flex-1">
				<Field label="Nome" required>
					<input
						class="input"
						bind:value={form.nome}
						maxlength="60"
						placeholder="Ex.: Casa e cozinha"
					/>
				</Field>
			</div>
			<div>
				<span class="field-label">Cor</span>
				<div class="flex flex-wrap gap-1.5 pt-2">
					{#each CORES as cor (cor)}
						<button
							type="button"
							aria-label="Cor {cor}"
							class="h-6 w-6 rounded-full border-2"
							style="background:{cor}; border-color: {form.cor === cor
								? 'var(--text)'
								: 'transparent'}"
							onclick={() => (form.cor = cor)}
						></button>
					{/each}
				</div>
			</div>
		</div>
		<div>
			<span class="field-label">Canal de destino <span class="text-red">*</span></span>
			{#if !destinos.length}
				<p class="text-[13px] text-fg-dim">
					Nenhum canal ainda. Adicione em <a href="/whatsapp">WhatsApp e grupos</a>.
				</p>
			{:else}
				<div class="flex flex-wrap gap-1.5">
					{#each destinos as d (d.id)}
						<label
							class="chip {form.destinos.includes(d.id) ? 'on' : ''}"
							style={d.ativo ? '' : 'opacity:.6'}
						>
							<input type="checkbox" class="sr-only" value={d.id} bind:group={form.destinos} />
							<Icon nome={d.tipo === 'canal' ? 'canal' : 'whatsapp'} size={13} />{d.nome}
						</label>
					{/each}
				</div>
				<p class="field-hint">
					Normalmente um canal por categoria. Pode marcar mais de um (ex.: o canal da categoria + um
					canal geral).
				</p>
			{/if}
		</div>
		<Field
			label="Palavras para classificar sozinho"
			hint="Separadas por vírgula. Oferta nova com uma dessas palavras no título já entra nesta categoria."
		>
			<textarea
				class="input"
				bind:value={form.palavras}
				placeholder="panela, air fryer, organizador, jogo de cama"></textarea>
		</Field>
		{#if form.aprendidas}
			<div class="-mt-2 text-[12px] text-fg-dim">
				Já reconhece {form.aprendidas - esquecidas.length} categoria(s) da Shopee — aprendidas quando
				alguém classificou uma oferta nesta categoria.
				{#if !aprendidasLista}
					<button
						type="button"
						class="underline"
						disabled={carregandoAprendidas}
						onclick={verAprendidas}
					>
						{carregandoAprendidas ? 'Carregando…' : 'Ver e corrigir'}
					</button>
				{/if}
			</div>
			{#if aprendidasLista}
				<ul
					class="-mt-1 divide-y divide-line-soft rounded-xl border border-line-soft text-[12.5px]"
				>
					{#each aprendidasLista as a (a.id)}
						{@const fora = esquecidas.includes(a.id)}
						<li class="flex items-center gap-2 px-3 py-2" class:opacity-40={fora}>
							<div class="min-w-0 flex-1">
								<div class="truncate font-medium" class:line-through={fora}>
									{a.nome || `Categoria da Shopee nº ${a.id}`}
								</div>
								{#if a.exemplo}<div class="truncate text-fg-dim">Ex.: {a.exemplo}</div>{/if}
							</div>
							<button
								type="button"
								class="btn btn-ghost btn-sm shrink-0"
								onclick={() =>
									(esquecidas = fora
										? esquecidas.filter((x) => x !== a.id)
										: [...esquecidas, a.id])}
							>
								{fora ? 'Desfazer' : 'Esquecer'}
							</button>
						</li>
					{/each}
				</ul>
				{#if esquecidas.length}
					<p class="-mt-1 text-[12px] text-fg-dim">
						Ao salvar, novas ofertas dessas categorias da Shopee deixam de cair aqui (as que já
						estão aqui não mudam).
					</p>
				{/if}
			{/if}
		{/if}
		<Field
			label="Buscar ofertas desta categoria (busca automática)"
			hint="Uma por linha. A busca automática procura estas palavras e as ofertas já entram nesta categoria (e vão para o canal dela)."
		>
			<textarea
				class="input min-h-[70px]"
				bind:value={form.busca_palavras}
				placeholder={'air fryer\npanela elétrica\norganizador'}></textarea>
		</Field>
		<div class="grid grid-cols-2 gap-3">
			<Field label="Modelo de post">
				<select class="input" bind:value={form.modelo}>
					<option value="">Padrão</option>
					{#each modelos as m (m.id)}<option value={m.id}>{m.nome}</option>{/each}
				</select>
			</Field>
			<label class="mt-6 flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={form.ativa} /> Ativa
			</label>
		</div>
	</div>
	{#snippet footer()}
		{#if form.id}<button class="btn btn-danger mr-auto" onclick={() => (apagarAberto = true)}>
				Apagar
			</button>{/if}
		<button class="btn btn-ghost" onclick={() => (aberto = false)}>Cancelar</button>
		<button class="btn" disabled={salvando || !form.nome.trim()} onclick={salvar}>Salvar</button>
	{/snippet}
</Modal>

<ConfirmDialog
	bind:open={apagarAberto}
	title="Apagar categoria?"
	text={`As ofertas de "${form.nome}" ficam sem categoria (e sem destino) até serem classificadas de novo.`}
	confirmLabel="Apagar"
	danger
	onconfirm={apagar}
/>
