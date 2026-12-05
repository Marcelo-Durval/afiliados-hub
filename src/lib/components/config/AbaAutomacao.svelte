<script lang="ts">
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { appState, noPlano, carregarPlataformas } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg, dataHoraBR } from '$lib/format';
	import Field from '$lib/components/ui/Field.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Ajuda from '$lib/components/ui/Ajuda.svelte';
	import PlataformaBadge from '$lib/components/PlataformaBadge.svelte';

	let {
		cfg = $bindable(),
		amazonPronta,
		ml = $bindable(),
		rodando = $bindable(),
		rodarBusca
	}: { cfg: any; amazonPronta: any; ml: any; rodando: any; rodarBusca: any } = $props();
</script>

<div
	class="card mb-4 flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center"
	style="border-color: rgba(var(--accent-rgb), .35)"
>
	<span class="text-accent"><Icon nome="robo" size={20} /></span>
	<p class="min-w-0 flex-1 text-[13px] text-fg-muted">
		{#if cfg.agente_ativo}
			<b class="text-fg">O Agente de IA está ligado</b> e cuida da busca e do agendamento: as opções abaixo
			ficam paradas enquanto ele estiver ligado (os filtros de qualidade continuam valendo).
		{:else}
			<b class="text-fg">Prefira o Agente de IA.</b> Ele busca, categoriza e agenda para a fila de cada
			canal nunca ficar vazia — com ou sem chave de IA. Esta é a automação antiga, por regras fixas.
		{/if}
	</p>
	<a class="btn btn-sm shrink-0" href="/agente">
		{cfg.agente_ativo ? 'Ver o agente' : 'Conhecer o agente'}
	</a>
</div>
<div class="grid items-start gap-4 lg:grid-cols-2 {cfg.agente_ativo ? 'opacity-60' : ''}">
	<section class="card card-pad space-y-3">
		<div class="flex items-center justify-between">
			<h2 class="section-title">Busca automática</h2>
			<label class="flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={cfg.busca_ativa} /> Ligada
			</label>
		</div>
		<Field
			label="Palavras-chave"
			hint="Uma por linha (até 15). Vazio = ofertas em destaque da Shopee (o Mercado Livre só busca com palavra)."
		>
			<textarea
				class="input"
				bind:value={cfg.busca_palavras}
				placeholder={'fone bluetooth\nair fryer\nkit skincare'}></textarea>
		</Field>
		<Field label="Onde buscar">
			<div class="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]">
				<label class="flex items-center gap-2">
					<input type="checkbox" checked disabled /> Shopee
				</label>
				<label
					class="flex items-center gap-2"
					title={ml?.conectado ? '' : 'Conecte o Mercado Livre na aba Lojas'}
				>
					<input type="checkbox" bind:checked={cfg.busca_ml} disabled={!ml?.conectado} />
					Mercado Livre
					{#if !ml?.conectado}<span class="text-[11.5px] text-fg-dim"> (não conectado) </span>{/if}
				</label>
				<label
					class="flex items-center gap-2"
					title={amazonPronta ? '' : 'Configure a Amazon na aba Lojas'}
				>
					<input type="checkbox" bind:checked={cfg.busca_amazon} disabled={!amazonPronta} />
					Amazon
					{#if !amazonPronta}<span class="text-[11.5px] text-fg-dim"> (não configurada) </span>{/if}
				</label>
			</div>
		</Field>
		<div class="grid grid-cols-2 gap-3">
			<Field label="Desconto mínimo (%)">
				<input class="input" type="number" min="0" max="99" bind:value={cfg.busca_desconto_min} />
			</Field>
			<Field
				label="Comissão mínima (%)"
				hint={cfg.busca_ml || cfg.busca_amazon ? 'Só Shopee (ML e Amazon não informam).' : ''}
			>
				<input
					class="input"
					type="number"
					min="0"
					max="99"
					step="0.5"
					bind:value={cfg.busca_comissao_min}
				/>
			</Field>
			<Field label="A cada (horas)">
				<input
					class="input"
					type="number"
					min="1"
					max="168"
					bind:value={cfg.busca_intervalo_horas}
				/>
			</Field>
			<Field label="Ordenar por">
				<select class="input" bind:value={cfg.busca_ordem}>
					<option value="mais_vendidos">Mais vendidos</option>
					<option value="maior_comissao">Maior comissão</option>
					<option value="relevancia">Relevância</option>
					<option value="menor_preco">Menor preço</option>
				</select>
			</Field>
			<Field label="Avaliação mínima" hint={cfg.busca_ml ? 'Só Shopee.' : ''}>
				<input
					class="input"
					type="number"
					min="0"
					max="5"
					step="0.1"
					bind:value={cfg.busca_avaliacao_min}
				/>
			</Field>
			<Field label="Vendas mínimas" hint={cfg.busca_ml || cfg.busca_amazon ? 'Só Shopee.' : ''}>
				<input class="input" type="number" min="0" bind:value={cfg.busca_vendas_min} />
			</Field>
		</div>
		<label class="flex items-center gap-2 text-[13px]">
			<input type="checkbox" bind:checked={cfg.busca_so_oficiais} /> Só lojas oficiais
		</label>
		<label class="flex items-center gap-2 text-[13px]">
			<input type="checkbox" bind:checked={cfg.busca_so_categorias} /> Só categorias específicas (oferta
			que não se encaixa em nenhuma categoria não entra)
		</label>
		<Field
			label="Páginas por palavra"
			hint="Cada página traz até 50 ofertas da Shopee. Mais páginas = mais ofertas (e mais tempo de busca)."
		>
			<input class="input w-24" type="number" min="1" max="10" bind:value={cfg.busca_paginas} />
		</Field>
		<Field
			label="Palavras bloqueadas"
			hint="Separadas por vírgula. Oferta com uma delas no título não entra (ex.: réplica)."
		>
			<textarea class="input min-h-[60px]" bind:value={cfg.bloqueio_palavras}></textarea>
		</Field>
		<Field label="Lojas bloqueadas" hint="Separadas por vírgula (parte do nome da loja).">
			<textarea class="input min-h-[60px]" bind:value={cfg.bloqueio_lojas}></textarea>
		</Field>
		<div class="flex flex-wrap items-center gap-3">
			<button class="btn btn-ghost" disabled={rodando} onclick={rodarBusca}>
				<Icon nome="search" size={15} />
				{rodando ? 'Buscando…' : 'Buscar agora'}
			</button>
			{#if cfg.busca_ultima}<span class="text-[12px] text-fg-dim">
					Última: {dataHoraBR(cfg.busca_ultima)} — {cfg.busca_ultima_msg}
				</span>{/if}
		</div>
		<p class="text-[12px] text-fg-dim">
			As ofertas encontradas entram como “Novas” para a equipe aprovar — nada é enviado sem alguém
			agendar.
		</p>
	</section>
	<section class="card card-pad space-y-3">
		<div class="flex items-center justify-between">
			<h2 class="section-title">Modo automático</h2>
			<label class="flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={cfg.auto_ativo} disabled={!noPlano('automatico')} />
				{noPlano('automatico') ? 'Ligado' : 'Fora do plano'}
			</label>
		</div>
		<p class="text-[12.5px] text-fg-dim">
			Depois de cada busca automática, as ofertas que passarem nestes filtros e tiverem categoria
			com canal entram sozinhas na fila do canal da categoria, no próximo horário livre. Sem isso,
			nada sai sem alguém agendar.
		</p>
		<div class="grid grid-cols-2 gap-3">
			<Field label="Desconto mínimo (%)">
				<input class="input" type="number" min="0" max="99" bind:value={cfg.auto_desconto_min} />
			</Field>
			<Field
				label="Comissão mínima (%)"
				hint={ml?.conectado ? 'Não vale para o Mercado Livre.' : ''}
			>
				<input
					class="input"
					type="number"
					min="0"
					max="99"
					step="0.5"
					bind:value={cfg.auto_comissao_min}
				/>
			</Field>
			<Field label="Máximo por canal por dia">
				<input class="input" type="number" min="1" max="200" bind:value={cfg.auto_max_dia} />
			</Field>
			<Field label="Nota mínima (0–100)" hint="As de nota maior entram primeiro.">
				<input class="input" type="number" min="0" max="100" bind:value={cfg.auto_score_min} />
			</Field>
			<label class="mt-6 flex items-center gap-2 text-[13px]">
				<input type="checkbox" bind:checked={cfg.auto_so_queda} /> Só se o preço caiu
			</label>
		</div>
		<p class="text-[12px] text-fg-dim">
			Respeita a janela de envio, o intervalo de cada canal e a trava de não repetir oferta.
		</p>
	</section>
</div>
