<script lang="ts">
	import { brl, dataBR } from '$lib/format';

	/**
	 * Linha do preço (degraus: o preço vale até a próxima mudança).
	 * Uma série só, sem legenda: o título diz o que é. Passe o mouse para ver cada ponto.
	 */
	let { pontos, atual }: { pontos: { em: string; preco: number }[]; atual: number } = $props();

	const W = 560;
	const H = 150;
	const M = { t: 14, r: 12, b: 22, l: 58 };

	const serie = $derived.by(() => {
		const p = pontos
			.map((x) => ({ t: new Date(x.em.replace(' ', 'T')).getTime(), preco: x.preco }))
			.filter((x) => isFinite(x.t) && x.preco > 0)
			.sort((a, b) => a.t - b.t);
		// fecha a linha em "agora" com o preço atual
		if (p.length && atual > 0) p.push({ t: Date.now(), preco: atual });
		return p;
	});
	const t0 = $derived(serie.length ? serie[0].t : 0);
	const t1 = $derived(serie.length ? Math.max(serie[serie.length - 1].t, t0 + 1) : 1);
	const pMin = $derived(Math.min(...serie.map((s) => s.preco)));
	const pMax = $derived(Math.max(...serie.map((s) => s.preco)));
	const folga = $derived(Math.max((pMax - pMin) * 0.15, pMax * 0.03, 1));
	const y0 = $derived(Math.max(0, pMin - folga));
	const y1 = $derived(pMax + folga);
	const x = (t: number) => M.l + ((t - t0) / (t1 - t0)) * (W - M.l - M.r);
	const y = (v: number) => M.t + (1 - (v - y0) / (y1 - y0)) * (H - M.t - M.b);

	const caminho = $derived.by(() => {
		let d = '';
		serie.forEach((s, i) => {
			if (i === 0) d += `M${x(s.t)},${y(s.preco)}`;
			else d += `H${x(s.t)}V${y(s.preco)}`;
		});
		return d;
	});
	const menor = $derived(serie.reduce((m, s) => (s.preco < m.preco ? s : m), serie[0]));

	let foco = $state<number | null>(null);
	let svg = $state<SVGSVGElement>();
	function mover(ev: PointerEvent) {
		if (!svg) return;
		const r = svg.getBoundingClientRect();
		const px = ((ev.clientX - r.left) / r.width) * W;
		// degrau: vale o último ponto à esquerda do cursor
		let k = 0;
		for (let i = 0; i < serie.length; i++) if (x(serie[i].t) <= px) k = i;
		foco = k;
	}
</script>

{#if serie.length >= 3}
	<div class="relative">
		<svg
			bind:this={svg}
			viewBox="0 0 {W} {H}"
			class="block h-auto w-full touch-none"
			role="img"
			aria-label="Histórico de preço: de {brl(serie[0].preco)} a {brl(atual)}, menor {brl(
				menor.preco
			)}"
			onpointermove={mover}
			onpointerleave={() => (foco = null)}
		>
			{#each [y0 + (y1 - y0) * 0.15, (y0 + y1) / 2, y1 - (y1 - y0) * 0.15] as g, i (i)}
				<line x1={M.l} x2={W - M.r} y1={y(g)} y2={y(g)} class="grade" />
				<text x={M.l - 8} y={y(g) + 4} text-anchor="end" class="eixo">{brl(g)}</text>
			{/each}
			<text x={M.l} y={H - 5} class="eixo">{dataBR(new Date(t0).toISOString())}</text>
			<text x={W - M.r} y={H - 5} text-anchor="end" class="eixo">hoje</text>
			<path d={caminho} class="linha" />
			<circle cx={x(menor.t)} cy={y(menor.preco)} r="4.5" class="menor" />
			{#if foco !== null}
				<line x1={x(serie[foco].t)} x2={x(serie[foco].t)} y1={M.t} y2={H - M.b} class="mira" />
				<circle cx={x(serie[foco].t)} cy={y(serie[foco].preco)} r="4.5" class="ponto" />
			{/if}
		</svg>
		{#if foco !== null}
			<div
				class="dica"
				style="left: {(x(serie[foco].t) / W) * 100}%; top: {(y(serie[foco].preco) / H) * 100}%"
			>
				<strong>{brl(serie[foco].preco)}</strong>
				<span>
					{foco === serie.length - 1
						? 'agora'
						: 'desde ' + dataBR(new Date(serie[foco].t).toISOString())}
				</span>
			</div>
		{/if}
	</div>
{:else}
	<p class="text-[12.5px] text-fg-dim">
		Ainda sem histórico suficiente para o gráfico — o preço passa a ser acompanhado a partir de
		agora.
	</p>
{/if}

<style>
	.grade {
		stroke: var(--border-soft);
		stroke-width: 1;
	}
	.eixo {
		fill: var(--text-dim);
		font-size: 11px;
		font-family: var(--font-body);
	}
	.linha {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.menor {
		fill: var(--teal);
		stroke: var(--surface);
		stroke-width: 2;
	}
	.ponto {
		fill: var(--accent);
		stroke: var(--surface);
		stroke-width: 2;
	}
	.mira {
		stroke: var(--text-faint);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
	.dica {
		position: absolute;
		transform: translate(-50%, calc(-100% - 10px));
		pointer-events: none;
		background: var(--tooltip-bg);
		color: #fff;
		border-radius: 6px;
		padding: 4px 8px;
		font-size: 11.5px;
		white-space: nowrap;
		display: flex;
		gap: 6px;
	}
	.dica span {
		opacity: 0.75;
	}
</style>
