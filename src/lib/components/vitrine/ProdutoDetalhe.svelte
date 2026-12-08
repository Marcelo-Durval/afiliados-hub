<script lang="ts">
	import { brl, dataHoraBR } from '$lib/format';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import SeloLoja from './SeloLoja.svelte';
	import HistoricoPreco from './HistoricoPreco.svelte';
	import { NOME_LOJA, monitorar, urlDaLoja } from '$lib/vitrineAlerta.svelte';
	import { toast } from '$lib/services/toast';

	/** Detalhe do produto: mostra já o que o cartão tem e completa com a loja (preço atual + histórico). */
	let { item = $bindable(null), alertas = false }: { item: any | null; alertas?: boolean } =
		$props();

	let det = $state<any>(null);
	let erro = $state('');
	let carregando = $state(false);
	let seq = 0;

	$effect(() => {
		const it = item;
		det = null;
		erro = '';
		if (!it) return;
		const meu = ++seq;
		carregando = true;
		const q = new URLSearchParams({ p: it.plataforma, i: it.item_id, s: it.shop_id || '' });
		fetch(`/api/app/vitrine/produto?${q}`)
			.then(async (r) => {
				const j = await r.json().catch(() => ({}));
				if (!r.ok) throw new Error(j.message || 'Não foi possível consultar a loja agora.');
				return j;
			})
			.then((j) => meu === seq && (det = j))
			.catch((e) => meu === seq && (erro = e.message))
			.finally(() => meu === seq && (carregando = false));
	});

	const o = $derived(det ? { ...item, ...det, url: det.url || item?.url } : item);
	const economia = $derived(o && o.preco_de > o.preco ? o.preco_de - o.preco : 0);
	const pct = $derived(o && economia ? Math.round((economia / o.preco_de) * 100) : 0);
	const menorPreco = $derived(
		!!det && det.menor_30d > 0 && det.preco <= det.menor_30d + 0.009 && det.historico?.length > 1
	);

	function compartilhar() {
		const url = new URL(location.href);
		url.search = '';
		url.searchParams.set('produto', `${o.plataforma}:${o.item_id}:${o.shop_id || ''}`);
		const texto = `${o.titulo} por ${brl(o.preco)}`;
		if (navigator.share)
			navigator.share({ title: o.titulo, text: texto, url: url.toString() }).catch(() => {});
		else
			navigator.clipboard
				.writeText(url.toString())
				.then(() => toast('Link copiado.', 'success'))
				.catch(() => toast('Não consegui copiar o link.', 'error'));
	}

	function vigiar() {
		monitorar(o);
		item = null;
	}
</script>

<Modal
	bind:open={
		() => !!item,
		(v) => {
			if (!v) item = null;
		}
	}
	title="Detalhes da oferta"
	size="lg"
>
	{#if o}
		<div class="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
			<div class="overflow-hidden rounded-xl border border-line-soft bg-white">
				<Thumb src={o.imagem} class="aspect-square w-full object-contain" />
			</div>
			<div class="min-w-0">
				<div class="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] text-fg-dim">
					<SeloLoja loja={o.plataforma} />
					{#if o.loja}<span class="truncate">{o.loja}</span>{/if}
					{#if o.loja_oficial}<span class="font-semibold text-fg">· Loja oficial</span>{/if}
					{#if o.categoria}<span>· {o.categoria.nome}</span>{/if}
				</div>
				<h2 class="heading text-[18px] leading-snug font-bold">{o.titulo}</h2>

				<div class="mt-4 rounded-xl border border-line-soft bg-surface-2 p-4">
					{#if economia}<div class="text-[13px] text-fg-dim">
							De <span class="line-through">{brl(o.preco_de)}</span> por
						</div>{/if}
					<div class="flex flex-wrap items-baseline gap-2">
						<span class="num text-[30px] leading-none font-extrabold tracking-tight">
							{brl(o.preco)}
						</span>
						{#if pct > 0}<span
								class="rounded-md bg-red px-1.5 py-0.5 text-[12px] font-bold text-white"
							>
								-{pct}%
							</span>{/if}
						{#if carregando}<span class="text-[11.5px] text-fg-dim">conferindo na loja…</span>{/if}
					</div>
					{#if economia}<div class="mt-1 text-[13px] font-semibold text-teal-text">
							Você economiza {brl(economia)}
						</div>{/if}
					{#if menorPreco}<div
							class="mt-2 inline-flex items-center gap-1 rounded-md bg-teal-soft px-2 py-1 text-[12px] font-semibold text-teal-text"
						>
							<Icon nome="check" size={13} /> Menor preço dos últimos 30 dias
						</div>{/if}
				</div>

				<div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-fg-muted">
					{#if o.avaliacao}<span class="inline-flex items-center gap-1">
							<Icon nome="star" size={13} />
							{Number(o.avaliacao).toFixed(1)} de 5
						</span>{/if}
					{#if o.vendas}<span>{Number(o.vendas).toLocaleString('pt-BR')} vendidos</span>{/if}
					{#if o.frete_gratis}<span class="font-semibold text-teal-text">Frete grátis</span>{/if}
					{#if o.oferta_fim > Date.now() && o.oferta_fim < Date.now() + 365 * 86400000}<span
							class="text-yellow"
						>
							Promoção até {dataHoraBR(new Date(o.oferta_fim).toISOString())}
						</span>{/if}
				</div>

				{#if det && det.disponivel === false}
					<p class="mt-3 rounded-lg bg-yellow-soft px-3 py-2 text-[12.5px] text-yellow">
						A loja não confirmou este produto agora — o preço pode ter mudado.
					</p>
				{:else if erro}
					<p class="mt-3 text-[12.5px] text-fg-dim">{erro}</p>
				{/if}

				<div class="mt-4 flex flex-col gap-2 sm:flex-row">
					<a
						href={urlDaLoja(o)}
						target="_blank"
						rel="noopener sponsored"
						class="btn flex-1 py-2.5 text-[14px]"
					>
						<Icon nome="sacola" size={16} /> Comprar na {NOME_LOJA[o.plataforma] || 'loja'}
					</a>
					{#if alertas}
						<button class="btn btn-ghost flex-1 py-2.5 text-[14px]" onclick={vigiar}>
							<Icon nome="sino" size={16} /> Monitorar preço
						</button>
					{/if}
					<button
						class="btn btn-ghost btn-icon px-3"
						onclick={compartilhar}
						aria-label="Compartilhar"
						title="Compartilhar"
					>
						<Icon nome="compartilhar" size={16} />
					</button>
				</div>
				{#if alertas}<p class="mt-2 text-[11.5px] text-fg-dim">
						Monitorar: avisamos no seu WhatsApp quando o preço baixar.
					</p>{/if}
			</div>
		</div>

		{#if det?.selecionada}
			<section class="mt-6 border-t border-line-soft pt-4">
				<div class="mb-2 flex items-baseline justify-between gap-2">
					<h3 class="text-[14px] font-bold">Histórico de preço</h3>
					{#if det.menor_30d > 0}<span class="text-[12px] text-fg-dim">
							Menor em 30 dias: <strong class="text-fg">{brl(det.menor_30d)}</strong>
						</span>{/if}
				</div>
				<HistoricoPreco pontos={det.historico || []} atual={det.preco} />
			</section>
		{/if}
		<p class="mt-5 text-[11px] text-fg-dim">
			Preço e estoque são da loja e podem mudar a qualquer momento. Link de afiliado: podemos ganhar
			uma comissão, sem custo extra para você.
		</p>
	{/if}
</Modal>
