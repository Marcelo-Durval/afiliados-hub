<script lang="ts">
	/**
	 * Monta um trecho condicional do modelo ([[se … : … | senão: …]]) só com escolhas:
	 * campo, comparação e valor; texto com os botões de campos; prévia nos exemplos.
	 */
	import Modal from '$lib/components/ui/Modal.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import { formatarWhatsApp } from '$lib/whatsapp';
	import {
		CAMPOS,
		CAMPOS_COND,
		EXEMPLOS,
		montarBlocoSe,
		renderizar,
		valeCondicao,
		type BlocoSe,
		type Condicao
	} from '$lib/modelo';

	let {
		open = $bindable(false),
		inicial = null,
		categorias = [],
		canais = [],
		onsalvar
	}: {
		open?: boolean;
		inicial?: BlocoSe | null;
		categorias?: string[];
		canais?: string[];
		onsalvar: (texto: string) => void;
	} = $props();

	let conds = $state<Condicao[]>([]);
	let entao = $state('');
	let senao = $state('');
	let comSenao = $state(false);
	let campoTexto = $state<'entao' | 'senao'>('entao');

	// abre já preenchido (editar) ou com a sugestão "Loja é Shopee"
	$effect(() => {
		if (!open) return;
		const ini = $state.snapshot(inicial) as BlocoSe | null;
		conds = ini?.condicoes?.length
			? ini.condicoes.map((c) => ({ ...c }))
			: [{ campo: 'loja', op: '=', valor: 'Shopee' }];
		entao = ini?.entao ?? '';
		senao = ini?.senao ?? '';
		comSenao = !!ini?.senao;
		campoTexto = 'entao';
	});

	const defDe = (campo: string) => CAMPOS_COND.find((d) => d.campo === campo)!;

	function opsDe(campo: string): [string, string][] {
		const t = defDe(campo)?.tipo;
		if (campo === 'relampago')
			return [
				['tem', 'é'],
				['sem', 'não é']
			];
		if (t === 'presenca')
			return [
				['tem', 'tem'],
				['sem', 'não tem']
			];
		if (t === 'numero')
			return [
				['>=', 'maior ou igual a'],
				['<', 'menor que'],
				['=', 'igual a']
			];
		return [
			['=', 'é'],
			['!=', 'não é']
		];
	}

	function valoresDe(campo: string): string[] {
		const d = defDe(campo);
		if (d?.tipo === 'lista') return d.valores || [];
		if (campo === 'categoria') return categorias;
		if (campo === 'canal') return canais;
		return [];
	}

	// ao trocar o campo, ajusta comparação e valor para algo que faça sentido
	function trocarCampo(i: number, campo: string) {
		const ops = opsDe(campo);
		const d = defDe(campo);
		conds[i] = {
			campo,
			op: ops[0][0],
			valor: d.tipo === 'simnao' ? 'sim' : d.tipo === 'numero' ? '' : valoresDe(campo)[0] || ''
		};
	}

	function inserirCampo(nome: string) {
		const alvo = campoTexto === 'senao' ? senao : entao;
		const novo = `${alvo}${alvo && !/[\s\n]$/.test(alvo) ? ' ' : ''}{${nome}}`;
		if (campoTexto === 'senao') senao = novo;
		else entao = novo;
	}

	const incompleta = $derived(
		!entao.trim() ||
			conds.some((c) => {
				const t = defDe(c.campo)?.tipo;
				return t !== 'presenca' && !String(c.valor ?? '').trim();
			})
	);
	const bloco = $derived(montarBlocoSe(conds, entao, comSenao ? senao : ''));

	function salvar() {
		if (incompleta) return;
		onsalvar(bloco);
		open = false;
	}
</script>

<Modal bind:open title="Trecho condicional (Se… então)" size="lg">
	<div class="space-y-4">
		<section>
			<span class="field-label">Mostrar quando</span>
			<div class="space-y-2">
				{#each conds as c, i (i)}
					<div class="flex flex-wrap items-center gap-2">
						{#if i > 0}<span class="text-[12.5px] font-semibold text-fg-dim">e</span>{/if}
						<select
							class="input w-auto min-w-0 flex-1 py-1.5 sm:flex-none"
							value={c.campo}
							onchange={(e) => trocarCampo(i, (e.currentTarget as HTMLSelectElement).value)}
							aria-label="Campo"
						>
							{#each CAMPOS_COND as d (d.campo)}<option value={d.campo}>{d.rotulo}</option>{/each}
						</select>
						{#if defDe(c.campo)?.tipo === 'simnao'}
							<select class="input w-auto py-1.5" bind:value={c.valor} aria-label="Valor">
								<option value="sim">é oficial</option>
								<option value="não">não é oficial</option>
							</select>
						{:else}
							<select class="input w-auto py-1.5" bind:value={c.op} aria-label="Comparação">
								{#each opsDe(c.campo) as [v, r] (v)}<option value={v}>{r}</option>{/each}
							</select>
							{#if defDe(c.campo)?.tipo === 'numero'}
								<div class="flex items-center gap-1">
									{#if defDe(c.campo)?.sufixo === 'R$'}<span class="text-fg-dim">R$</span>{/if}
									<input
										class="input w-24 py-1.5"
										inputmode="decimal"
										bind:value={c.valor}
										placeholder="0"
										aria-label="Valor"
									/>
									{#if defDe(c.campo)?.sufixo === '%'}<span class="text-fg-dim">%</span>{/if}
								</div>
							{:else if defDe(c.campo)?.tipo !== 'presenca'}
								{#if valoresDe(c.campo).length}
									<select
										class="input w-auto min-w-0 flex-1 py-1.5 sm:flex-none"
										bind:value={c.valor}
										aria-label="Valor"
									>
										{#each valoresDe(c.campo) as v (v)}<option value={v}>{v}</option>{/each}
									</select>
								{:else}
									<input class="input w-40 py-1.5" bind:value={c.valor} aria-label="Valor" />
								{/if}
							{/if}
						{/if}
						{#if conds.length > 1}
							<button
								class="btn btn-ghost btn-icon btn-sm"
								title="Tirar esta condição"
								aria-label="Tirar esta condição"
								onclick={() => conds.splice(i, 1)}
							>
								<Icon nome="x" size={14} />
							</button>
						{/if}
					</div>
				{/each}
			</div>
			<button
				class="btn btn-ghost btn-sm mt-2"
				onclick={() => conds.push({ campo: 'cupom', op: 'tem', valor: '' })}
			>
				<Icon nome="plus" size={13} /> E também…
			</button>
		</section>

		<section>
			<span class="field-label">Então, mostrar este texto</span>
			<textarea
				class="input min-h-[70px] text-[13.5px]"
				bind:value={entao}
				onfocus={() => (campoTexto = 'entao')}
				placeholder="Ex.: 🎟️ Loja com cupom {'{cupom}'}"></textarea>
			{#if comSenao}
				<span class="field-label mt-3">Senão, mostrar</span>
				<textarea
					class="input min-h-[56px] text-[13.5px]"
					bind:value={senao}
					onfocus={() => (campoTexto = 'senao')}
					placeholder="Deixe vazio para não mostrar nada"></textarea>
			{/if}
			<div class="mt-2 flex flex-wrap gap-1.5">
				{#each CAMPOS.filter((c) => c.nome !== 'link') as c (c.nome)}
					<button
						class="btn btn-ghost btn-sm"
						title={c.descricao}
						onclick={() => inserirCampo(c.nome)}
					>
						{'{' + c.nome + '}'}
					</button>
				{/each}
			</div>
			<button
				class="mt-2 text-[12.5px] font-semibold text-accent"
				onclick={() => {
					comSenao = !comSenao;
					if (comSenao) campoTexto = 'senao';
				}}
			>
				{comSenao ? '− Tirar o “senão”' : '+ Mais opções: mostrar outro texto quando não valer'}
			</button>
			<p class="field-hint">
				Se um campo do texto estiver vazio (ex.: oferta sem cupom), o trecho não aparece.
			</p>
		</section>

		<section>
			<span class="field-label">Como fica</span>
			<div class="grid gap-2 sm:grid-cols-2">
				{#each EXEMPLOS as ex (ex.id)}
					{@const vale = conds.every((c) => valeCondicao(c, ex.vars))}
					{@const saida = renderizar(bloco, ex.vars)}
					<div class="rounded-lg border border-line-soft px-3 py-2">
						<div class="flex items-center gap-1.5 text-[12px] font-semibold">
							<span class={vale ? 'text-teal' : 'text-fg-dim'}>
								<Icon nome={vale ? 'check' : 'x'} size={13} />
							</span>
							{ex.rotulo}
						</div>
						<div class="mt-1 text-[13px] break-words whitespace-pre-wrap">
							{#if saida}{@html formatarWhatsApp(saida)}{:else}<span class="text-fg-dim italic">
									não aparece
								</span>{/if}
						</div>
					</div>
				{/each}
			</div>
			<p class="field-hint">
				Condições de categoria e canal valem na hora do envio (os exemplos não têm categoria nem
				canal).
			</p>
		</section>
	</div>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (open = false)}>Cancelar</button>
		<button class="btn" disabled={incompleta} onclick={salvar}>
			{inicial ? 'Salvar trecho' : 'Inserir no texto'}
		</button>
	{/snippet}
</Modal>
