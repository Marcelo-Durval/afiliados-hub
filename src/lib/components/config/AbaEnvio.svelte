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

	let { cfg = $bindable() }: { cfg: any } = $props();
	// mesma leitura do servidor (fila.js lerHorarios): HH:MM distintos
	const qtdPico = $derived(
		new Set(String(cfg?.envio_horarios || '').match(/([01]?\d|2[0-3]):([0-5]\d)/g) || []).size
	);
</script>

<div class="grid items-start gap-4 lg:grid-cols-2">
	<section class="card card-pad space-y-3">
		<h2 class="section-title">Envio</h2>
		<div class="grid grid-cols-2 gap-3">
			<Field label="Enviar a partir de">
				<input class="input" type="time" bind:value={cfg.envio_inicio} />
			</Field>
			<Field label="Até"><input class="input" type="time" bind:value={cfg.envio_fim} /></Field>
			<div class="col-span-2">
				<Field
					label="Horários de pico (opcional)"
					hint="Ex.: 08:00, 12:00, 19:00, 21:00 — cada canal recebe um post por horário (o canal pode ter os seus em WhatsApp e grupos). Vazio = janela + intervalo abaixo. Relatórios sugere os horários pelos cliques."
				>
					<input
						class="input"
						bind:value={cfg.envio_horarios}
						placeholder="08:00, 12:00, 19:00, 21:00"
					/>
				</Field>
				{#if qtdPico > 0}
					<p class="mt-1.5 rounded-lg bg-yellow-soft px-3 py-2 text-[12px] text-fg">
						<b>Atenção:</b> com horários de pico, cada canal recebe
						<b>só {qtdPico} post(s) por dia</b>
						— um em cada horário. O que passar disso vai para os dias seguintes (a janela e o intervalo
						abaixo deixam de valer). Para postar o dia todo, apague este campo.
					</p>
				{/if}
			</div>
			<Field
				label="Intervalo entre posts — mín. (min)"
				hint="Para todos os canais (cada canal pode ter o seu em WhatsApp e grupos)."
			>
				<input
					class="input"
					type="number"
					min="1"
					max="1440"
					bind:value={cfg.envio_intervalo_min}
				/>
			</Field>
			<Field
				label="Intervalo — máx. (min)"
				hint="Cada post sorteia um tempo entre o mín. e o máx. — ex.: 15 e 25. Igual = fixo."
			>
				<input
					class="input"
					type="number"
					min="1"
					max="1440"
					bind:value={cfg.envio_intervalo_max}
				/>
			</Field>
			<div class="col-span-2">
				<span class="field-label">Formato do post</span>
				<div class="flex flex-wrap gap-2">
					{#each [['link_grande', 'Link com foto grande'], ['imagem', 'Foto + texto na legenda'], ['previa', 'Só texto (prévia pequena)']] as [v, rotulo] (v)}
						<label class="chip {(cfg.envio_formato || 'link_grande') === v ? 'on' : ''}">
							<input
								type="radio"
								class="sr-only"
								value={v}
								bind:group={cfg.envio_formato}
							/>{rotulo}
						</label>
					{/each}
				</div>
				<p class="field-hint">
					“Link com foto grande” mostra o cartão do produto com a foto em alta qualidade em cima do
					título e preço, como nos canais de ofertas conhecidos (precisa do WAHA com motor GOWS ou
					NOWEB; se não der, vai como texto com prévia comum). “Foto + legenda” manda a imagem como
					foto; texto acima de 1.000 caracteres vai como texto.
				</p>
			</div>
			<Field label="Não repetir oferta no grupo por (h)" hint="0 = sem trava.">
				<input class="input" type="number" min="0" max="720" bind:value={cfg.duplicata_horas} />
			</Field>
			<Field label="Pausa entre envios — mín. (s)">
				<input class="input" type="number" min="0" max="600" bind:value={cfg.envio_pausa_min_seg} />
			</Field>
			<Field label="Pausa entre envios — máx. (s)">
				<input class="input" type="number" min="0" max="600" bind:value={cfg.envio_pausa_max_seg} />
			</Field>
		</div>
		<p class="text-[12px] text-fg-dim">
			Um envio por vez, com “digitando…” e pausa aleatória entre um e outro — reduz o risco de o
			WhatsApp bloquear o número.
		</p>
		<div class="rounded-lg border border-line p-3">
			<span class="field-label">Proteção do número</span>
			<div class="grid grid-cols-2 gap-3">
				<Field
					label="Máximo de posts por dia"
					hint="Por número (0 = sem limite). Passou disso, o resto vai para amanhã."
				>
					<input class="input" type="number" min="0" max="2000" bind:value={cfg.envio_max_dia} />
				</Field>
				<label class="mt-6 flex items-center gap-2 text-[13px]">
					<input type="checkbox" bind:checked={cfg.aquecimento_ativo} /> Aquecer número novo
				</label>
				{#if cfg.aquecimento_ativo}
					<Field label="Começa com (posts/dia)">
						<input
							class="input"
							type="number"
							min="1"
							max="500"
							bind:value={cfg.aquecimento_inicial}
						/>
					</Field>
					<Field label="Sobe por dia">
						<input
							class="input"
							type="number"
							min="1"
							max="500"
							bind:value={cfg.aquecimento_passo}
						/>
					</Field>
				{/if}
			</div>
			{#if cfg.aquecimento_ativo && cfg.aquecimento_inicio}
				<p class="field-hint">
					Número atual conectado em {dataHoraBR(cfg.aquecimento_inicio)}: hoje pode até {Math.min(
						cfg.envio_max_dia || 9999,
						(cfg.aquecimento_inicial || 10) +
							Math.floor(
								(Date.now() - new Date(cfg.aquecimento_inicio.replace(' ', 'T')).getTime()) /
									86400000
							) *
								(cfg.aquecimento_passo || 10)
					)} posts.
				</p>
			{:else if cfg.aquecimento_ativo}
				<p class="field-hint">O aquecimento começa sozinho quando um número novo é conectado.</p>
			{/if}
		</div>
		<div class="rounded-lg border border-line p-3">
			<label class="flex items-center gap-2 text-[13.5px] font-semibold">
				<input type="checkbox" bind:checked={cfg.envio_validar} /> Conferir o preço na loja antes de enviar
			</label>
			<p class="field-hint">
				Segundos antes de cada post: se o produto sumiu, a promoção acabou ou o preço subiu mais que
				a tolerância, o post não sai (e avisa). Se o preço caiu, o texto é atualizado.
			</p>
			<div class="mt-2 flex items-center gap-2 text-[13px]">
				Tolerância de alta <input
					class="input w-20 py-1"
					type="number"
					min="0"
					max="100"
					bind:value={cfg.envio_tolerancia_pct}
				/> %
			</div>
		</div>
	</section>
	<section class="card card-pad space-y-3">
		<div class="flex items-center justify-between">
			<h2 class="section-title">Preço parcelado e Pix</h2>
			<label class="flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={cfg.parcelas_auto} /> Automático
			</label>
		</div>
		<p class="text-[12.5px] text-fg-dim">
			As lojas não informam as parcelas pela API. Ligado, o sistema calcula para as ofertas sem
			parcelamento informado: até o máximo de parcelas, sem deixar a parcela abaixo do valor mínimo.
			Pode ser ajustado em cada oferta ao agendar.
		</p>
		<div class="grid grid-cols-2 gap-3">
			<Field label="Máximo de parcelas">
				<input class="input" type="number" min="2" max="24" bind:value={cfg.parcelas_max} />
			</Field>
			<Field label="Parcela mínima (R$)">
				<input class="input" type="number" min="0" step="1" bind:value={cfg.parcela_minima} />
			</Field>
		</div>
		<label class="flex items-center gap-2 text-[13px]">
			<input type="checkbox" bind:checked={cfg.parcelas_sem_juros} /> Sem juros
		</label>
		<div>
			<span class="field-label">Como aparece no post ({'{parcelamento}'})</span>
			<div class="flex flex-wrap gap-2">
				<label
					class="chip {cfg.parcela_formato === 'completo' || !cfg.parcela_formato ? 'on' : ''}"
				>
					<input
						type="radio"
						class="sr-only"
						value="completo"
						bind:group={cfg.parcela_formato}
					/>10x de R$ 29,90 sem juros
				</label>
				<label class="chip {cfg.parcela_formato === 'curto' ? 'on' : ''}">
					<input type="radio" class="sr-only" value="curto" bind:group={cfg.parcela_formato} />10x
					R$ 29,90
				</label>
				<label class="chip {cfg.parcela_formato === 'ate' ? 'on' : ''}">
					<input type="radio" class="sr-only" value="ate" bind:group={cfg.parcela_formato} />em até
					10x sem juros
				</label>
			</div>
		</div>
		<Field
			label="Desconto extra no Pix da Shopee (%)"
			hint={'A API da Shopee só informa o preço normal (o do cartão); o preço “no Pix” do app não vem. Com o %, o campo {preco_pix} mostra o preço no Pix (ex.: 5 → R$ 105,19 vira R$ 99,94). 0 = não mostra. Confira no app: o desconto do Pix pode variar.'}
		>
			<input
				class="input"
				type="number"
				min="0"
				max="30"
				step="0.5"
				bind:value={cfg.shopee_pix_desconto}
			/>
		</Field>
	</section>
</div>
