<script lang="ts">
	import { formatarWhatsApp } from '$lib/whatsapp';
	import { onMount } from 'svelte';
	import { pb } from '$lib/pocketbase';
	import { podeEditar } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg } from '$lib/format';
	import {
		CAMPOS,
		EXEMPLO,
		EXEMPLOS,
		blocosSe,
		descreverCondicoes,
		renderizar,
		revisarCampos,
		normalizarCampos,
		type BlocoSe
	} from '$lib/modelo';
	import SeEntao from '$lib/components/modelos/SeEntao.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	type Cond = {
		queda?: boolean;
		vendas_min?: number;
		avaliacao_min?: number;
		desconto_min?: number;
		loja_oficial?: boolean;
		cupom?: boolean;
		parcelamento?: boolean;
	};
	// o que o texto promete → quando o modelo pode ser usado
	function resumoCond(c: Cond | null | undefined): string[] {
		const r: string[] = [];
		if (!c) return r;
		if (c.queda) r.push('preço caiu');
		if (c.vendas_min) r.push(`${c.vendas_min}+ vendas`);
		if (c.avaliacao_min) r.push(`nota ${String(c.avaliacao_min).replace('.', ',')}+`);
		if (c.desconto_min) r.push(`${c.desconto_min}%+ de desconto`);
		if (c.loja_oficial) r.push('loja oficial');
		if (c.cupom) r.push('com cupom');
		if (c.parcelamento) r.push('com parcelamento');
		return r;
	}

	let modelos = $state<any[]>([]);
	let categorias = $state<any[]>([]);
	let canais = $state<string[]>([]);

	let aberto = $state(false);
	let form = $state<{
		id: string;
		nome: string;
		padrao: boolean;
		categoria: string;
		variacoes: string[];
		sorteio: boolean;
		cond: Cond;
	}>({ id: '', nome: '', padrao: false, categoria: '', variacoes: [''], sorteio: false, cond: {} });
	let ativa = $state(0);
	let salvando = $state(false);
	let apagar = $state<any>(null);
	let apagarAberto = $state(false);

	// trechos "Se… então" do texto aberto: cartões para editar/remover sem mexer na sintaxe
	let textarea = $state<HTMLTextAreaElement | null>(null);
	let seAberto = $state(false);
	let seInicial = $state<BlocoSe | null>(null);
	let seEditando = $state<{ inicio: number; fim: number } | null>(null);
	const regras = $derived(blocosSe(form.variacoes[ativa] || ''));
	// {campos} escritos de outro jeito ({produto}, {preço}…) e os que não existem
	const revisao = $derived(revisarCampos(form.variacoes[ativa] || ''));

	function novoSe() {
		seInicial = null;
		seEditando = null;
		seAberto = true;
	}
	function editarSe(r: { inicio: number; fim: number; bloco: BlocoSe | null }) {
		seInicial = r.bloco;
		seEditando = { inicio: r.inicio, fim: r.fim };
		seAberto = true;
	}
	function salvarSe(bloco: string) {
		const t = form.variacoes[ativa] || '';
		if (seEditando) {
			form.variacoes[ativa] = t.slice(0, seEditando.inicio) + bloco + t.slice(seEditando.fim);
			return;
		}
		// novo: entra numa linha própria onde está o cursor (ou no fim, antes do link)
		let pos =
			textarea && document.activeElement !== null
				? (textarea.selectionStart ?? t.length)
				: t.length;
		if (!textarea || pos > t.length) pos = t.length;
		const iLink = t.lastIndexOf('{link}');
		if (pos === t.length && iLink >= 0) pos = t.lastIndexOf('\n', iLink) + 1;
		const antes = t.slice(0, pos);
		const depois = t.slice(pos);
		const sep1 = antes && !antes.endsWith('\n') ? '\n' : '';
		const sep2 = depois && !depois.startsWith('\n') ? '\n' : '';
		form.variacoes[ativa] = antes + sep1 + bloco + sep2 + depois;
	}
	function removerSe(r: { inicio: number; fim: number }) {
		const t = form.variacoes[ativa] || '';
		let ini = r.inicio;
		let fim = r.fim;
		// a linha que ficaria vazia sai junto
		const iniLinha = t.lastIndexOf('\n', ini - 1) + 1;
		const fimLinha = t.indexOf('\n', fim);
		if (
			!t.slice(iniLinha, ini).trim() &&
			!t.slice(fim, fimLinha < 0 ? t.length : fimLinha).trim()
		) {
			ini = iniLinha;
			fim = fimLinha < 0 ? t.length : fimLinha + 1;
		}
		form.variacoes[ativa] = t.slice(0, ini) + t.slice(fim);
	}

	// prévia: "Ver como" uma oferta de exemplo, numa categoria e num canal
	let exemplo = $state('shopee-sem');
	let previaCategoria = $state('');
	let previaCanal = $state('');
	const varsPrevia = $derived({
		...(EXEMPLOS.find((e) => e.id === exemplo) || EXEMPLOS[0]).vars,
		CATEGORIA: previaCategoria,
		CANAL: previaCanal
	});

	async function carregar() {
		[modelos, categorias] = await Promise.all([
			pb.collection('modelos').getFullList({ sort: '-padrao,nome', expand: 'categoria' }),
			pb.collection('categorias').getFullList({ sort: 'nome' })
		]);
		pb.collection('grupos')
			.getFullList({ sort: 'nome', fields: 'nome' })
			.then((g) => (canais = [...new Set(g.map((x: any) => x.nome).filter(Boolean))] as string[]))
			.catch(() => {});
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
			],
			sorteio: false,
			cond: {}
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
			variacoes: m.variacoes?.length ? [...m.variacoes] : [''],
			sorteio: !!m.sorteio,
			cond: { ...(m.condicoes || {}) }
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
		if (!variacoes.length && !form.sorteio) return toast('Escreva ao menos um texto.', 'warning');
		salvando = true;
		try {
			const dados = {
				nome: form.nome.trim(),
				padrao: form.padrao,
				categoria: form.categoria,
				variacoes,
				sorteio: form.sorteio,
				condicoes: Object.fromEntries(Object.entries(form.cond).filter(([, v]) => v))
			};
			const r = form.id
				? await pb.collection('modelos').update(form.id, dados)
				: await pb.collection('modelos').create(dados);
			if (form.padrao) {
				for (const m of modelos.filter((x) => x.padrao && x.id !== r.id))
					await pb.collection('modelos').update(m.id, { padrao: false });
			}
			aberto = false;
			let naFila = 0;
			if (form.id) {
				try {
					naFila = (
						await pb.collection('posts').getList(1, 1, {
							filter: pb.filter(
								"modelo = {:m} && texto_base != '' && (status = 'agendado' || status = 'erro')",
								{ m: r.id }
							),
							fields: 'id'
						})
					).totalItems;
				} catch {
					/* só para a mensagem */
				}
			}
			toast(
				naFila
					? `Modelo salvo — ${naFila} post(s) agendado(s) com ele já estão com o texto novo.`
					: 'Modelo salvo.',
				'success'
			);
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
				{#if m.sorteio}
					<div
						class="m-3 flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-surface-4 p-5 text-center text-[13px] text-fg-muted"
					>
						<Icon nome="shuffle" size={20} />
						Sorteia, para cada post, um dos modelos cuja promessa a oferta cumpre.
					</div>
				{:else}
					<pre
						class="m-3 flex-1 rounded-xl p-3 text-[12.5px] leading-snug break-words whitespace-pre-wrap"
						style="background:#0b141a; color:#e9edef; font-family: var(--font-body)">{@html formatarWhatsApp(
							renderizar(m.variacoes?.[0] || '', EXEMPLO)
						)}</pre>
				{/if}
				{#if resumoCond(m.condicoes).length}
					<div class="-mt-1 mb-2 flex flex-wrap gap-1 px-3">
						<span class="text-[11.5px] text-fg-dim">Só quando:</span>
						{#each resumoCond(m.condicoes) as c (c)}<span
								class="chip"
								style="cursor:default; padding: 1px 7px; font-size: 11px"
							>
								{c}
							</span>{/each}
					</div>
				{:else if !m.sorteio}
					<div class="-mt-1 mb-2 px-3 text-[11.5px] text-fg-dim">
						Sem condições: vale para qualquer oferta.
					</div>
				{/if}
				<div
					class="flex items-center gap-2 border-t border-line-soft px-4 py-2.5 text-[12px] text-fg-dim"
				>
					<Icon nome="shuffle" size={13} />
					{m.sorteio ? 'sorteio' : `${m.variacoes?.length || 0} variação(ões)`}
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

<p class="mt-5 text-[12.5px] text-fg-dim">
	Para usar um modelo só numa categoria, escolha-o em <a href="/categorias">Categorias</a>.
</p>

<Modal bind:open={aberto} title={form.id ? 'Editar modelo' : 'Novo modelo'} size="xl">
	<div class="grid gap-5 lg:grid-cols-2">
		<div class="space-y-3">
			<Field label="Nome" required>
				<input class="input" bind:value={form.nome} maxlength="80" />
			</Field>
			<div>
				<label class="flex items-center gap-2 text-[13.5px]">
					<input type="checkbox" bind:checked={form.padrao} /> Modelo padrão
				</label>
				<label class="mt-1.5 flex items-center gap-2 text-[13.5px]">
					<input type="checkbox" bind:checked={form.sorteio} /> Sorteio (não tem texto próprio: escolhe
					entre os modelos compatíveis)
				</label>
			</div>
			{#if !form.sorteio}
				<div class="rounded-lg border border-line p-3">
					<span class="field-label">Usar só quando a oferta cumprir o que o texto promete</span>
					<div class="grid gap-x-3 gap-y-2 text-[13px] sm:grid-cols-2">
						<label class="flex items-center gap-2">
							<input type="checkbox" bind:checked={form.cond.queda} /> O preço caiu
						</label>
						<label class="flex items-center gap-2">
							<input type="checkbox" bind:checked={form.cond.loja_oficial} /> Loja oficial
						</label>
						<label class="flex items-center gap-2">
							<input type="checkbox" bind:checked={form.cond.cupom} /> Tem cupom
						</label>
						<label class="flex items-center gap-2">
							<input type="checkbox" bind:checked={form.cond.parcelamento} /> Tem parcelamento
						</label>
						<label class="flex items-center justify-between gap-2">
							Vendas mín. <input
								class="input w-24 py-1"
								type="number"
								min="0"
								bind:value={form.cond.vendas_min}
							/>
						</label>
						<label class="flex items-center justify-between gap-2">
							Nota mín. <input
								class="input w-20 py-1"
								type="number"
								min="0"
								max="5"
								step="0.1"
								bind:value={form.cond.avaliacao_min}
							/>
						</label>
						<label class="flex items-center justify-between gap-2">
							Desconto mín. % <input
								class="input w-20 py-1"
								type="number"
								min="0"
								max="99"
								bind:value={form.cond.desconto_min}
							/>
						</label>
					</div>
					<p class="field-hint">
						Ex.: “Campeão de vendas” só com 1.000+ vendas. O sorteio nunca usa um modelo cuja
						promessa a oferta não cumpre; escolhido à mão, a tela avisa.
					</p>
				</div>
			{/if}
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
				<textarea
					class="input mono min-h-[220px] text-[13px]"
					bind:value={form.variacoes[ativa]}
					bind:this={textarea}></textarea>
				{#if revisao.desconhecidos.length || revisao.trocados.length}
					<div
						class="mt-2 rounded-lg border px-2.5 py-2 text-[12.5px] {revisao.desconhecidos.length
							? 'border-red text-red'
							: 'border-line-soft text-fg-muted'}"
					>
						{#if revisao.desconhecidos.length}
							<b>{revisao.desconhecidos.join(', ')}</b>
							{revisao.desconhecidos.length > 1 ? 'não são campos' : 'não é um campo'} — vai aparecer
							assim no post. Toque num campo da lista abaixo para inserir o certo.
						{/if}
						{#if revisao.trocados.length}
							<div class:mt-1={revisao.desconhecidos.length}>
								Entendido como:
								{revisao.trocados.map(([a, b]) => `${a} → ${b}`).join(' · ')}
								<button
									type="button"
									class="ml-1 underline"
									onclick={() =>
										(form.variacoes[ativa] = normalizarCampos(form.variacoes[ativa] || ''))}
								>
									usar os nomes certos
								</button>
							</div>
						{/if}
					</div>
				{/if}
				{#if regras.length}
					<div class="mt-2 space-y-1.5">
						<span class="field-label mb-0">Regras deste texto</span>
						{#each regras as r (r.inicio)}
							<div
								class="flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] {r.bloco
									?.condicoes
									? 'border-line-soft'
									: 'border-red text-red'}"
							>
								<div class="min-w-0 flex-1">
									<b>Se</b>
									{descreverCondicoes(r.bloco?.condicoes ?? null)}
									<span class="text-fg-dim">→</span>
									<span class="break-words">{r.bloco?.entao || '…'}</span>
									{#if r.bloco?.senao}<br /><b>Senão</b> →
										<span class="break-words">{r.bloco.senao}</span>{/if}
								</div>
								<button
									class="btn btn-ghost btn-icon btn-sm shrink-0"
									title="Editar regra"
									aria-label="Editar regra"
									onclick={() => editarSe(r)}
								>
									<Icon nome="pencil" size={13} />
								</button>
								<button
									class="btn btn-ghost btn-icon btn-sm shrink-0"
									title="Remover regra"
									aria-label="Remover regra"
									onclick={() => removerSe(r)}
								>
									<Icon nome="trash" size={13} />
								</button>
							</div>
						{/each}
					</div>
				{/if}
				<p class="field-hint">
					Várias variações = o sistema sorteia uma a cada envio (mensagens menos repetidas). Linha
					com campo vazio some; <b>[[ … ]]</b> some só o trecho (ex.:
					<code>[[ (ou *{'{parcelamento}'}*)]]</code>) e <b>[[a||b]]</b> usa a primeira opção
					completa (ex.: <code>[[{'{parcelamento}'}||{'{preco_pix}'} no Pix||{'{preco}'}]]</code>).
					*negrito*, _itálico_, ~riscado~ como no WhatsApp. <b>Se… então</b> mostra um texto só quando
					a oferta combina (ex.: só para a Shopee).
				</p>
			</div>
			<div class="flex flex-wrap gap-1.5">
				<button class="btn btn-sm" onclick={novoSe} title="Texto que só aparece em certas ofertas">
					<Icon nome="plus" size={13} /> Se… então
				</button>
				{#each CAMPOS as c (c.nome)}
					<button class="btn btn-ghost btn-sm" title={c.descricao} onclick={() => inserir(c.nome)}>
						{'{' + c.nome + '}'}
					</button>
				{/each}
			</div>
		</div>
		<div>
			<span class="field-label">Prévia: ver como</span>
			<div class="mb-2 flex flex-wrap gap-1.5">
				{#each EXEMPLOS as ex (ex.id)}
					<button class="chip {exemplo === ex.id ? 'on' : ''}" onclick={() => (exemplo = ex.id)}>
						{ex.rotulo}
					</button>
				{/each}
			</div>
			{#if /\b(categoria|canal)\s*!?=/.test(form.variacoes[ativa] || '')}
				<div class="mb-2 grid grid-cols-2 gap-2">
					<select class="input py-1.5 text-[12.5px]" bind:value={previaCategoria}>
						<option value="">Categoria: nenhuma</option>
						{#each categorias as c (c.id)}<option value={c.nome}>{c.nome}</option>{/each}
					</select>
					<select class="input py-1.5 text-[12.5px]" bind:value={previaCanal}>
						<option value="">Canal: nenhum</option>
						{#each canais as c (c)}<option value={c}>{c}</option>{/each}
					</select>
				</div>
			{/if}
			<div class="rounded-2xl p-3" style="background:#0b141a">
				<div
					class="ml-auto max-w-[95%] rounded-xl rounded-tr-sm px-3 py-2 text-[13.5px] leading-snug break-words whitespace-pre-wrap"
					style="background:#005c4b; color:#e9edef"
				>
					{@html formatarWhatsApp(renderizar(form.variacoes[ativa] || '', varsPrevia) || '…')}
				</div>
			</div>
			<p class="field-hint">
				Troque o exemplo para conferir cada caminho: sem cupom, a linha do cupom some.
			</p>
		</div>
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (aberto = false)}>Cancelar</button>
		<button class="btn" disabled={salvando} onclick={salvar}>Salvar modelo</button>
	{/snippet}
</Modal>

<SeEntao
	bind:open={seAberto}
	inicial={seInicial}
	categorias={categorias.map((c) => c.nome)}
	{canais}
	onsalvar={salvarSe}
/>

<ConfirmDialog
	bind:open={apagarAberto}
	title="Apagar modelo?"
	text={`"${apagar?.nome}" deixa de existir. Posts já agendados não mudam.`}
	confirmLabel="Apagar"
	danger
	onconfirm={confirmarApagar}
/>
