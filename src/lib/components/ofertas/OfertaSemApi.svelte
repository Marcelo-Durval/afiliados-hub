<script lang="ts">
	import { pb, api } from '$lib/pocketbase';
	import { toast } from '$lib/services/toast';
	import { brl, erroMsg } from '$lib/format';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/**
	 * Oferta por link sem a API da loja: mostra o que deu para reconhecer/ler
	 * (loja, produto, e — quando a página é pública — nome, foto e preço) e a
	 * pessoa confere/completa. Ao salvar, a oferta entra na base pronta para programar.
	 */
	let {
		open = $bindable(false),
		url = '',
		sugestao = null,
		onsalvo
	}: {
		open?: boolean;
		url?: string;
		sugestao?: any;
		onsalvo?: (id: string, nova: boolean) => void;
	} = $props();

	let titulo = $state('');
	let imagemUrl = $state('');
	let preco = $state('');
	let precoDe = $state('');
	let parcelas = $state(0);
	let semJuros = $state(true);
	let cupom = $state('');
	let loja = $state('');
	let arquivo = $state<File | null>(null);
	let previaArquivo = $state('');
	let salvando = $state(false);
	let colarFoto = $state(false);

	const reais = (v: number) => (v ? String(v.toFixed(2)).replace('.', ',') : '');
	$effect(() => {
		if (!open || !sugestao) return;
		titulo = sugestao.titulo || '';
		imagemUrl = sugestao.imagem_url || '';
		preco = reais(sugestao.preco);
		precoDe = reais(sugestao.preco_de);
		parcelas = sugestao.parcelas || 0;
		semJuros = sugestao.parcelas ? !!sugestao.parcela_sem_juros : true;
		cupom = sugestao.cupom || '';
		loja = sugestao.loja || '';
		arquivo = null;
		previaArquivo = '';
		colarFoto = false;
	});

	function numero(v: string): number {
		let s = String(v || '').replace(/[^\d.,]/g, '');
		if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
		const n = parseFloat(s);
		return isFinite(n) ? Math.round(n * 100) / 100 : 0;
	}

	const p = $derived(numero(preco));
	const de = $derived(numero(precoDe));
	const desconto = $derived(de > p && p > 0 ? Math.round((1 - p / de) * 100) : 0);
	const parcelaTxt = $derived(
		parcelas >= 2 && p > 0
			? `${parcelas}x de ${brl(p / parcelas)}${semJuros ? ' sem juros' : ''}`
			: ''
	);
	const lidos = $derived<string[]>(sugestao?.lidos || []);
	const fotoAtual = $derived(previaArquivo || imagemUrl);

	function escolherArquivo(ev: Event) {
		const f = (ev.currentTarget as HTMLInputElement).files?.[0];
		if (!f) return;
		if (f.size > 5 * 1024 * 1024) {
			toast('Foto muito grande (máx. 5 MB).', 'error');
			return;
		}
		arquivo = f;
		if (previaArquivo) URL.revokeObjectURL(previaArquivo);
		previaArquivo = URL.createObjectURL(f);
	}

	async function salvar(ev: SubmitEvent) {
		ev.preventDefault();
		salvando = true;
		try {
			const r = await api('ofertas/importar', {
				url,
				manual: {
					titulo,
					preco: p,
					preco_de: de,
					imagem_url: arquivo ? '' : imagemUrl.trim(),
					parcelas,
					parcela_sem_juros: semJuros,
					cupom,
					loja
				}
			});
			if (arquivo) {
				try {
					const fd = new FormData();
					fd.append('imagem', arquivo);
					const rec = await pb.collection('ofertas').update(r.id, fd);
					await pb.collection('ofertas').update(r.id, {
						imagem_url: `${location.origin}/api/files/ofertas/${rec.id}/${rec.imagem}`
					});
				} catch (e) {
					toast('A oferta foi salva, mas a foto não subiu: ' + erroMsg(e), 'warning', 6000);
				}
			}
			open = false;
			onsalvo?.(r.id, r.nova);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			salvando = false;
		}
	}
</script>

<Modal
	bind:open
	title="Conferir o produto"
	subtitle={sugestao
		? `${sugestao.loja_nome}${sugestao.item_id ? ' · ' + sugestao.item_id : ''} · sem API`
		: ''}
	size="md"
>
	{#if sugestao}
		<form id="form-sem-api" class="space-y-3.5" onsubmit={salvar}>
			<div class="rounded-xl bg-surface-5 px-3 py-2.5 text-[12.5px] leading-relaxed">
				{#if lidos.length}
					<b class="text-fg">Lido da página da loja:</b>
					{lidos
						.map((k) =>
							k === 'titulo'
								? 'nome'
								: k === 'imagem_url'
									? 'foto'
									: k === 'preco'
										? 'preço'
										: 'preço antigo'
						)
						.join(', ')}. Confira e complete o resto.
				{:else}
					A loja não mostra os dados do produto sem login, então confira/preencha abaixo — copie do
					app da loja. O link {sugestao.link_afiliado ? 'de afiliado colado' : 'do produto'} já está guardado.
				{/if}
			</div>
			{#if sugestao.aviso}
				<div
					class="flex gap-2 rounded-xl px-3 py-2.5 text-[12.5px] leading-relaxed"
					style="background: var(--yellow-soft)"
				>
					<Icon nome="alert" size={15} class="mt-0.5 shrink-0" />
					<span>{sugestao.aviso}</span>
				</div>
			{:else if sugestao.link_afiliado}
				<p class="flex items-center gap-1.5 text-[12.5px] text-teal-text">
					<Icon nome="circle-check" size={14} /> É o seu link de afiliado — ele vai nos posts.
				</p>
			{/if}

			<div class="flex gap-3">
				<div class="shrink-0">
					<Thumb src={fotoAtual} class="h-24 w-24 rounded-xl object-cover" />
				</div>
				<div class="min-w-0 flex-1 space-y-1.5">
					<span class="field-label">Foto</span>
					<label class="btn btn-ghost w-full cursor-pointer justify-center text-[13px]">
						<Icon nome="plus" size={14} />
						{arquivo ? 'Trocar foto' : 'Enviar foto do celular'}
						<input type="file" accept="image/*" class="sr-only" onchange={escolherArquivo} />
					</label>
					{#if colarFoto || (imagemUrl && !arquivo)}
						<input
							class="input text-[12.5px]"
							bind:value={imagemUrl}
							placeholder="https://… (link da imagem)"
							disabled={!!arquivo}
						/>
					{:else if !arquivo}
						<button
							type="button"
							class="text-[12px] text-fg-dim underline"
							onclick={() => (colarFoto = true)}
						>
							ou colar o link da imagem
						</button>
					{/if}
				</div>
			</div>

			<label class="block">
				<span class="field-label">Nome do produto</span>
				<textarea class="input min-h-[64px]" rows="2" bind:value={titulo} required maxlength="300"
				></textarea>
			</label>

			<div class="grid grid-cols-2 gap-2.5">
				<label class="block">
					<span class="field-label">Preço à vista / Pix</span>
					<input
						class="input num"
						inputmode="decimal"
						bind:value={preco}
						placeholder="0,00"
						required
					/>
				</label>
				<label class="block">
					<span class="field-label">Preço "de" (riscado)</span>
					<input
						class="input num"
						inputmode="decimal"
						bind:value={precoDe}
						placeholder="opcional"
					/>
				</label>
			</div>

			<div class="grid grid-cols-2 gap-2.5">
				<label class="block">
					<span class="field-label">Parcelamento</span>
					<select class="input" bind:value={parcelas}>
						<option value={0}>Só à vista</option>
						{#each [2, 3, 4, 5, 6, 8, 10, 12, 18, 24] as n}<option value={n}>em {n}x</option>{/each}
					</select>
				</label>
				<label class="flex items-end gap-2 pb-2.5 text-[13px]" class:opacity-40={parcelas < 2}>
					<input type="checkbox" bind:checked={semJuros} disabled={parcelas < 2} /> sem juros
				</label>
			</div>

			{#if p > 0}
				<p class="text-[12.5px] text-fg-dim">
					No post:
					{#if de > p}<s>{brl(de)}</s>{/if}
					<b class="text-fg">{brl(p)}</b>
					{#if desconto}<span class="font-semibold text-teal-text">-{desconto}%</span>{/if}
					{#if parcelaTxt}· ou {parcelaTxt}{/if}
				</p>
			{/if}

			<div class="grid grid-cols-2 gap-2.5">
				<label class="block">
					<span class="field-label">Cupom</span>
					<input class="input" bind:value={cupom} placeholder="opcional" maxlength="100" />
				</label>
				<label class="block">
					<span class="field-label">Vendido por</span>
					<input class="input" bind:value={loja} placeholder="opcional" maxlength="120" />
				</label>
			</div>
			<p class="text-[11.5px] text-fg-dim">
				Sem a API, o preço não é conferido na loja antes do envio. Se mudar, cole o link de novo.
			</p>
		</form>
	{/if}
	{#snippet footer()}
		<button type="button" class="btn btn-ghost" onclick={() => (open = false)}>Cancelar</button>
		<button
			class="btn"
			form="form-sem-api"
			disabled={salvando || !titulo.trim() || !(p > 0) || !!sugestao?.aviso}
		>
			{salvando ? 'Salvando…' : 'Salvar oferta'}
		</button>
	{/snippet}
</Modal>
