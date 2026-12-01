<script lang="ts">
	/**
	 * Colunas agrupadas (1 ou mais séries), com valores negativos abaixo da linha de base.
	 * Segue as regras de dataviz: barras ≤ 24 px, extremidade de dados arredondada (4 px) e linha
	 * de base reta, 2 px de respiro entre barras, grade em hairline, texto em tokens de texto
	 * (nunca na cor da série), tooltip com todas as séries do grupo e foco por teclado.
	 * Um eixo só. A tabela equivalente fica a cargo de quem usa o componente.
	 */
	type Serie = { nome: string; cor: string; valores: number[] };

	let {
		categorias,
		rotulosEixo,
		series,
		altura = 220,
		formato = (n: number) => String(n),
		formatoEixo = formato,
		destaque = -1,
		titulo = 'Gráfico de colunas'
	}: {
		categorias: string[];
		/** rótulos curtos do eixo X (o tooltip usa `categorias`, completos) */
		rotulosEixo?: string[];
		series: Serie[];
		altura?: number;
		formato?: (n: number) => string;
		formatoEixo?: (n: number) => string;
		destaque?: number;
		titulo?: string;
	} = $props();

	let largura = $state(640);
	let hover = $state(-1);
	const M = { t: 10, r: 8, b: 26, l: 64 };

	const todos = $derived(series.flatMap((s) => s.valores));
	const minV = $derived(Math.min(0, ...todos));
	const maxV = $derived(Math.max(0, ...todos));

	// eixo com números redondos (até ~4 intervalos)
	const eixo = $derived.by(() => {
		const amp = Math.max(maxV - minV, 1);
		const bruto = amp / 4;
		const pot = Math.pow(10, Math.floor(Math.log10(bruto)));
		const passo = [1, 2, 2.5, 5, 10].map((f) => f * pot).find((p) => p >= bruto) ?? pot * 10;
		const lo = Math.floor(minV / passo) * passo;
		const hi = Math.ceil(maxV / passo) * passo || passo;
		const ticks: number[] = [];
		for (let v = lo; v <= hi + passo / 2; v += passo) ticks.push(Math.round(v * 100) / 100);
		return { lo, hi, ticks };
	});

	const W = $derived(Math.max(largura, 280));
	const plotW = $derived(W - M.l - M.r);
	const plotH = $derived(altura - M.t - M.b);
	const y = (v: number) => M.t + (1 - (v - eixo.lo) / (eixo.hi - eixo.lo || 1)) * plotH;
	const banda = $derived(plotW / Math.max(categorias.length, 1));
	const k = $derived(Math.max(series.length, 1));
	const gap = 2;
	const larguraBarra = $derived(Math.max(3, Math.min(24, (banda * 0.7 - gap * (k - 1)) / k)));

	function caminho(x: number, v: number, w: number): string {
		const y0 = y(0);
		let y1 = y(v);
		if (Math.abs(y1 - y0) < 1) y1 = v >= 0 ? y0 - 1 : y0 + 1;
		const h = Math.abs(y1 - y0);
		const r = Math.min(4, w / 2, h);
		if (v >= 0)
			return `M${x},${y0} L${x},${y1 + r} Q${x},${y1} ${x + r},${y1} L${x + w - r},${y1} Q${x + w},${y1} ${x + w},${y1 + r} L${x + w},${y0} Z`;
		return `M${x},${y0} L${x},${y1 - r} Q${x},${y1} ${x + r},${y1} L${x + w - r},${y1} Q${x + w},${y1} ${x + w},${y1 - r} L${x + w},${y0} Z`;
	}
	const grupoX = (i: number) =>
		M.l + i * banda + banda / 2 - (k * larguraBarra + gap * (k - 1)) / 2;
	const passoRotulo = $derived(categorias.length > 12 ? 2 : 1);

	// tooltip: fica dentro do gráfico
	const tipEsq = $derived(
		hover < 0 ? 0 : Math.min(Math.max(M.l + hover * banda + banda / 2 - 80, 4), W - 172)
	);
</script>

<div class="relative w-full" bind:clientWidth={largura}>
	<svg
		viewBox="0 0 {W} {altura}"
		width={W}
		height={altura}
		class="block max-w-full"
		role="img"
		aria-label={titulo}
	>
		{#each eixo.ticks as t (t)}
			<line
				x1={M.l}
				x2={W - M.r}
				y1={y(t)}
				y2={y(t)}
				stroke={t === 0 ? 'var(--divider)' : 'var(--border)'}
				stroke-width="1"
			/>
			<text
				x={M.l - 8}
				y={y(t) + 3.5}
				text-anchor="end"
				font-size="10"
				fill="var(--text-dim)"
				font-family="var(--font-mono)"
			>
				{formatoEixo(t)}
			</text>
		{/each}

		{#each categorias as cat, i (cat + i)}
			{#if i === destaque}
				<rect
					x={M.l + i * banda + 2}
					y={M.t}
					width={banda - 4}
					height={plotH}
					rx="6"
					fill="rgba(var(--accent-rgb), .08)"
				/>
			{/if}
			{#each series as s, si (s.nome)}
				<path
					d={caminho(grupoX(i) + si * (larguraBarra + gap), s.valores[i] ?? 0, larguraBarra)}
					fill={s.cor}
					opacity={hover >= 0 && hover !== i ? 0.55 : 1}
				/>
			{/each}
			{#if i % passoRotulo === 0}
				<text
					x={M.l + i * banda + banda / 2}
					y={altura - 8}
					text-anchor="middle"
					font-size="10"
					fill={i === destaque ? 'var(--text)' : 'var(--text-dim)'}
					font-family="var(--font-mono)"
					font-weight={i === destaque ? 700 : 400}
				>
					{rotulosEixo?.[i] ?? cat}
				</text>
			{/if}
			<!-- área de acerto maior que a barra (banda inteira) -->
			<rect
				x={M.l + i * banda}
				y={M.t}
				width={banda}
				height={plotH}
				fill="transparent"
				role="button"
				tabindex="0"
				aria-label="{cat}: {series
					.map((s) => `${s.nome} ${formato(s.valores[i] ?? 0)}`)
					.join(', ')}"
				onpointerenter={() => (hover = i)}
				onpointerleave={() => (hover = -1)}
				onfocus={() => (hover = i)}
				onblur={() => (hover = -1)}
				style="outline: none"
			/>
		{/each}
	</svg>

	{#if hover >= 0}
		<div
			class="pointer-events-none absolute top-1 z-10 min-w-[150px] rounded-lg border border-line px-2.5 py-2 text-[11.5px] shadow-xl"
			style="background: var(--tooltip-bg); left: {tipEsq}px"
			role="status"
		>
			<div class="mono mb-1 text-fg-dim">{categorias[hover]}</div>
			{#each series as s (s.nome)}
				<div class="flex items-center justify-between gap-3 whitespace-nowrap">
					<span class="flex items-center gap-1.5 text-fg-muted">
						<span class="inline-block h-[3px] w-3 rounded-full" style="background:{s.cor}"
						></span>{s.nome}
					</span>
					<b class="mono text-fg">{formato(s.valores[hover] ?? 0)}</b>
				</div>
			{/each}
		</div>
	{/if}
</div>
