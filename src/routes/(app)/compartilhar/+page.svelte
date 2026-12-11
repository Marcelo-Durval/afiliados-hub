<script lang="ts">
	import { decidirLimite } from '$lib/limite.svelte';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { pb, api } from '$lib/pocketbase';
	import { podeEditar } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { brl, erroMsg } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import OfertaSemApi from '$lib/components/ofertas/OfertaSemApi.svelte';

	/**
	 * Destino do "Compartilhar" do celular (PWA share target): no app da Shopee
	 * ou do Mercado Livre,
	 * Compartilhar → Afiliados Hub abre esta tela com o link do produto, que já
	 * vira oferta — e dá para agendar no canal da categoria com um toque.
	 */
	let estado = $state<'lendo' | 'pronto' | 'sem-link' | 'erro' | 'manual'>('lendo');
	let mensagem = $state('');
	let oferta = $state<any>(null);
	let categorias = $state<any[]>([]);
	let link = $state('');
	let agendando = $state(false);
	let agendado = $state<string[]>([]);

	function acharLink(...partes: (string | null)[]): string {
		for (const p of partes) {
			const m = /https?:\/\/[^\s]+/i.exec(p || '');
			if (
				m &&
				/shopee\.com\.br|shope\.ee|mercadoli[bv]re\.|meli\.la|amazon\.com\.br|amzn\.to|\ba\.co\//i.test(
					m[0]
				)
			)
				return m[0].replace(/[.,;)]+$/, '');
		}
		return '';
	}

	/** Nome do produto no texto compartilhado pelo app da loja (sem o link e sem "Olha o que encontrei…"). */
	function dicaDeTitulo(...partes: (string | null)[]): string {
		for (const p of partes) {
			const t = String(p || '')
				.replace(/https?:\/\/\S+/gi, ' ')
				.replace(
					/^\s*(olha (s[oó] )?o que (eu )?encontrei[^:]*:|confira[^:]*:|veja[^:]*:|d[aê] uma olhada[^:]*:)/i,
					''
				)
				.replace(/\s*(no|na) (Mercado Livre|Amazon|Shopee)\s*[!.:]?\s*$/i, '')
				.replace(/\s+/g, ' ')
				.trim();
			if (t.length >= 8 && !/^(mercado livre|amazon|shopee)$/i.test(t)) return t;
		}
		return '';
	}

	let semApi = $state<any>(null);
	let semApiAberto = $state(false);
	let dica = '';

	async function abrirOferta(id: string) {
		oferta = await pb.collection('ofertas').getOne(id, { expand: 'categoria' });
		estado = 'pronto';
	}

	async function importar(url: string) {
		estado = 'lendo';
		try {
			const r = await api('ofertas/importar', { url, titulo: dica });
			if (r.precisa_dados) {
				semApi = r;
				semApiAberto = true;
				estado = 'manual';
				return;
			}
			oferta = await pb.collection('ofertas').getOne(r.id, { expand: 'categoria' });
			estado = 'pronto';
		} catch (e) {
			mensagem = erroMsg(e);
			estado = 'erro';
		}
	}

	onMount(async () => {
		categorias = await pb
			.collection('categorias')
			.getFullList({ sort: 'nome', filter: 'ativa = true', expand: 'destinos' });
		const q = new URLSearchParams(location.search);
		const url = acharLink(q.get('url'), q.get('text'), q.get('title'));
		if (!url) {
			estado = 'sem-link';
			return;
		}
		link = url;
		dica = dicaDeTitulo(q.get('text'), q.get('title'));
		await importar(url);
	});

	const destino = $derived.by(() => {
		const c = categorias.find((x) => x.id === oferta?.categoria);
		return c ? (c.expand?.destinos || []).map((d: any) => d.nome).join(', ') : '';
	});

	async function classificar(cat: string) {
		oferta = await pb
			.collection('ofertas')
			.update(oferta.id, { categoria: cat }, { expand: 'categoria' });
	}

	async function agendarRapido() {
		agendando = true;
		try {
			let r = await api('posts/agendar', { oferta: oferta.id, grupos: [], quando: 'proximo' });
			if (r.confirmar_limite) {
				const d = await decidirLimite(r.confirmar_limite);
				if (!d) return;
				r = await api('posts/agendar', {
					oferta: oferta.id,
					grupos: [],
					quando: 'proximo',
					limite: d
				});
			}
			agendado = r.criados.map(
				(c: any) =>
					`${c.grupo} às ${new Date(c.agendado_para.replace(' ', 'T')).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
			);
			for (const a of r.avisos || []) toast(a, 'warning', 6000);
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			agendando = false;
		}
	}

	async function descartar() {
		await pb.collection('ofertas').update(oferta.id, { status: 'descartada' });
		toast('Oferta descartada.', 'success');
		goto('/ofertas');
	}
</script>

<PageHeader title="Produto compartilhado" subtitle="Do app da loja direto para a programação" />

<div class="mx-auto max-w-lg">
	{#if estado === 'lendo'}
		<div class="card card-pad text-center text-[13.5px] text-fg-dim">Lendo o produto na loja…</div>
	{:else if estado === 'manual'}
		<div class="card card-pad space-y-3 text-center text-[13.5px]">
			<p class="text-fg-dim">Confira os dados do produto para salvar a oferta.</p>
			<button class="btn mx-auto" onclick={() => (semApiAberto = true)}>Conferir o produto</button>
		</div>
	{:else if estado === 'sem-link' || estado === 'erro'}
		<div class="card card-pad space-y-3">
			<p class="text-[13.5px]">
				{estado === 'erro'
					? mensagem
					: 'Não encontrei um link da Shopee, do Mercado Livre ou da Amazon no que foi compartilhado.'}
			</p>
			<form
				class="flex gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					if (link.trim()) importar(link.trim());
				}}
			>
				<input class="input flex-1" bind:value={link} placeholder="Cole o link do produto" />
				<button class="btn" disabled={!link.trim()}>Ler</button>
			</form>
		</div>
	{:else if oferta}
		<article class="card overflow-hidden">
			<div class="flex gap-3 p-4">
				<Thumb src={oferta.imagem_url} class="h-24 w-24 shrink-0 rounded-xl object-cover" />
				<div class="min-w-0 flex-1">
					<h2 class="line-clamp-3 text-[14px] leading-snug font-semibold">{oferta.titulo}</h2>
					<div class="mt-1.5 flex flex-wrap items-baseline gap-x-1.5">
						{#if oferta.preco_de > oferta.preco}<span class="text-[12px] text-fg-dim line-through">
								{brl(oferta.preco_de)}
							</span>{/if}
						<span class="num text-[17px] font-bold">{brl(oferta.preco)}</span>
						{#if oferta.desconto}<span class="text-[12px] font-semibold text-teal-text">
								-{Math.round(oferta.desconto)}%
							</span>{/if}
					</div>
					<div class="mt-1 text-[12px] text-fg-dim">
						comissão {oferta.comissao_taxa}% · nota {oferta.score || '—'}
					</div>
				</div>
			</div>
			<div class="space-y-2 border-t border-line-soft p-4">
				<label class="block">
					<span class="field-label">Categoria</span>
					<select
						class="input"
						value={oferta.categoria || ''}
						disabled={!podeEditar()}
						onchange={(e) => classificar((e.currentTarget as HTMLSelectElement).value)}
					>
						<option value="">Sem categoria</option>
						{#each categorias as c (c.id)}<option value={c.id}>{c.nome}</option>{/each}
					</select>
				</label>
				<p class="text-[12.5px] text-fg-dim">
					{#if !oferta.categoria}Escolha a categoria — ela define o canal.{:else if destino}Vai
						para: <b class="text-fg">{destino}</b>{:else}Esta categoria ainda não tem canal.{/if}
				</p>
			</div>
			{#if agendado.length}
				<div
					class="border-t border-line-soft p-4 text-[13.5px]"
					style="background: var(--teal-soft)"
				>
					<b class="text-teal-text">Na programação ✓</b>
					{#each agendado as a}<div class="text-fg-muted">{a}</div>{/each}
				</div>
			{/if}
			{#if podeEditar()}
				<div class="grid grid-cols-2 gap-2 border-t border-line-soft p-4">
					<button
						class="btn col-span-2"
						disabled={agendando || !oferta.categoria || !destino || agendado.length > 0}
						onclick={agendarRapido}
					>
						<Icon nome="raio" size={15} />
						{agendando ? 'Agendando…' : 'Agendar no canal da categoria'}
					</button>
					<a class="btn btn-ghost" href={`/ofertas?abrir=${oferta.id}`}>
						<Icon nome="pencil" size={14} /> Editar texto
					</a>
					<button class="btn btn-ghost" onclick={descartar}>
						<Icon nome="ban" size={14} /> Descartar
					</button>
				</div>
			{/if}
		</article>
		<p class="mt-3 text-center text-[12px] text-fg-dim">
			Dica: no app da Shopee ou do Mercado Livre, toque em Compartilhar → <b>Ofertas</b> (com o painel
			instalado no celular).
		</p>
	{/if}
</div>

<OfertaSemApi
	bind:open={semApiAberto}
	url={link}
	sugestao={semApi}
	onsalvo={(id, nova) => {
		toast(nova ? 'Oferta adicionada.' : 'Oferta atualizada.', 'success');
		abrirOferta(id);
	}}
/>
