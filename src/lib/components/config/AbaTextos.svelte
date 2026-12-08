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
		carregandoModelos = $bindable(),
		carregarModelosGemini,
		carregarModelosOpenai,
		carregarModelosOpenrouter,
		modelosGemini = $bindable(),
		modelosOpenai = $bindable(),
		modelosOpenrouter = $bindable(),
		novaChaveGemini = $bindable(),
		novaChaveIa = $bindable(),
		novaChaveOpenai = $bindable(),
		novaChaveOpenrouter = $bindable(),
		temChaveGemini = $bindable(),
		temChaveIa = $bindable(),
		temChaveOpenai = $bindable(),
		temChaveOpenrouter = $bindable()
	}: {
		cfg: any;
		carregandoModelos: any;
		carregarModelosGemini: any;
		carregarModelosOpenai: any;
		carregarModelosOpenrouter: any;
		modelosGemini: any;
		modelosOpenai: any;
		modelosOpenrouter: any;
		novaChaveGemini: any;
		novaChaveIa: any;
		novaChaveOpenai: any;
		novaChaveOpenrouter: any;
		temChaveGemini: any;
		temChaveIa: any;
		temChaveOpenai: any;
		temChaveOpenrouter: any;
	} = $props();
</script>

<div class="grid items-start gap-4 lg:grid-cols-2">
	<section class="card card-pad space-y-3">
		<div class="flex items-center justify-between">
			<h2 class="section-title">Texto com IA</h2>
			<label class="flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={cfg.ia_ativa} disabled={!noPlano('ia')} />
				{noPlano('ia') ? 'Ligado' : 'Fora do plano'}
			</label>
		</div>
		<p class="text-[12.5px] text-fg-dim">
			Opcional e só no agendamento manual (botão “Gerar com IA”, ou a opção no agendamento em lote).
			O modo automático usa sempre os modelos prontos. A IA escreve com os campos ({'{preco}'},
			{'{cupom}'}, {'{link}'}…): preço, cupom e link são sempre preenchidos pelo sistema. O texto
			gerado fica guardado na oferta e é reaproveitado.
		</p>
		<Field label="IA usada">
			<div class="grid grid-cols-2 gap-1.5 2xl:grid-cols-4">
				{#each [['claude', 'Claude', 'Anthropic'], ['gemini', 'Gemini', 'Google'], ['openai', 'ChatGPT', 'OpenAI'], ['openrouter', 'OpenRouter', 'Vários modelos']] as [id, nome, empresa] (id)}
					<button
						class="min-w-0 rounded-lg border px-3 py-2 text-left {(cfg.ia_provedor || 'claude') ===
						id
							? 'border-accent bg-accent-soft text-accent'
							: 'border-line text-fg-muted'}"
						onclick={() => (cfg.ia_provedor = id)}
					>
						<div class="truncate text-[13.5px] font-semibold">{nome}</div>
						<div class="truncate text-[11.5px] opacity-80">{empresa}</div>
					</button>
				{/each}
			</div>
		</Field>
		{#if (cfg.ia_provedor || 'claude') === 'gemini'}
			<Field
				label="Chave da API do Gemini"
				hint={temChaveGemini
					? 'Já configurada — preencha só para trocar.'
					: 'Crie em aistudio.google.com → Get API key. Fica guardada só no servidor.'}
			>
				<input
					class="input mono"
					type="password"
					bind:value={novaChaveGemini}
					autocomplete="new-password"
					placeholder={temChaveGemini ? '••••••••••••' : 'AIza...'}
				/>
			</Field>
		{:else if cfg.ia_provedor === 'openai'}
			<Field
				label="Chave da API da OpenAI (ChatGPT)"
				hint={temChaveOpenai
					? 'Já configurada — preencha só para trocar.'
					: 'Crie em platform.openai.com → API keys (precisa de crédito em Billing; a assinatura do ChatGPT Plus não vale para a API). Fica guardada só no servidor.'}
			>
				<input
					class="input mono"
					type="password"
					bind:value={novaChaveOpenai}
					autocomplete="new-password"
					placeholder={temChaveOpenai ? '••••••••••••' : 'sk-...'}
				/>
			</Field>
		{:else if cfg.ia_provedor === 'openrouter'}
			<Field
				label="Chave do OpenRouter"
				hint={temChaveOpenrouter
					? 'Já configurada — preencha só para trocar.'
					: 'Crie em openrouter.ai → Keys. Uma chave só dá acesso a GPT, Claude, Gemini, Llama, DeepSeek e outros (crédito pré-pago; os modelos “:free” não cobram). Fica guardada só no servidor.'}
			>
				<input
					class="input mono"
					type="password"
					bind:value={novaChaveOpenrouter}
					autocomplete="new-password"
					placeholder={temChaveOpenrouter ? '••••••••••••' : 'sk-or-...'}
				/>
			</Field>
		{:else}
			<Field
				label="Chave da API do Claude"
				hint={temChaveIa
					? 'Já configurada — preencha só para trocar.'
					: 'Crie em console.anthropic.com → API Keys. Fica guardada só no servidor.'}
			>
				<input
					class="input mono"
					type="password"
					bind:value={novaChaveIa}
					autocomplete="new-password"
					placeholder={temChaveIa ? '••••••••••••' : 'sk-ant-...'}
				/>
			</Field>
		{/if}
		<div class="grid gap-3 sm:grid-cols-2">
			{#if (cfg.ia_provedor || 'claude') === 'gemini'}
				<Field
					label="Modelo"
					hint={modelosGemini.length
						? 'Modelos liberados para a sua chave.'
						: 'Padrão: gemini-flash-latest (sempre o Flash mais novo).'}
				>
					{#if modelosGemini.length}
						<select class="input" bind:value={cfg.ia_modelo_gemini}>
							{#if cfg.ia_modelo_gemini && !modelosGemini.some((m: any) => m.id === cfg.ia_modelo_gemini)}
								<option value={cfg.ia_modelo_gemini}>{cfg.ia_modelo_gemini}</option>
							{/if}
							{#each modelosGemini as m (m.id)}
								<option value={m.id} title={m.descricao}>{m.nome} ({m.id})</option>
							{/each}
						</select>
					{:else}
						<input
							class="input mono"
							bind:value={cfg.ia_modelo_gemini}
							placeholder="gemini-flash-latest"
						/>
					{/if}
					<button
						class="btn btn-ghost btn-sm mt-1.5"
						disabled={carregandoModelos || (!temChaveGemini && !novaChaveGemini.trim())}
						onclick={carregarModelosGemini}
					>
						<Icon nome="refresh" size={13} />
						{carregandoModelos ? 'Carregando…' : 'Carregar modelos da conta'}
					</button>
				</Field>
			{:else if cfg.ia_provedor === 'openai'}
				<Field
					label="Modelo"
					hint={modelosOpenai.length
						? 'Modelos liberados para a sua chave (mais novos primeiro).'
						: 'Vazio = automático: usa o modelo mini mais recente liberado para a sua chave.'}
				>
					{#if modelosOpenai.length}
						<select class="input" bind:value={cfg.ia_modelo_openai}>
							<option value="">Automático (mini mais recente)</option>
							{#if cfg.ia_modelo_openai && !modelosOpenai.some((m: any) => m.id === cfg.ia_modelo_openai)}
								<option value={cfg.ia_modelo_openai}>{cfg.ia_modelo_openai}</option>
							{/if}
							{#each modelosOpenai as m (m.id)}
								<option value={m.id}>{m.nome}</option>
							{/each}
						</select>
					{:else}
						<input class="input mono" bind:value={cfg.ia_modelo_openai} placeholder="automático" />
					{/if}
					<button
						class="btn btn-ghost btn-sm mt-1.5"
						disabled={carregandoModelos || (!temChaveOpenai && !novaChaveOpenai.trim())}
						onclick={carregarModelosOpenai}
					>
						<Icon nome="refresh" size={13} />
						{carregandoModelos ? 'Carregando…' : 'Carregar modelos da conta'}
					</button>
				</Field>
			{:else if cfg.ia_provedor === 'openrouter'}
				<Field
					label="Modelo"
					hint={modelosOpenrouter.length
						? 'Digite para filtrar (ex.: gpt, claude, gemini, free).'
						: 'Padrão: openrouter/auto (o OpenRouter escolhe). Ou um código como openai/gpt-5-mini.'}
				>
					<input
						class="input mono"
						list="modelos-openrouter"
						bind:value={cfg.ia_modelo_openrouter}
						placeholder="openrouter/auto"
					/>
					<datalist id="modelos-openrouter">
						{#each modelosOpenrouter as m (m.id)}
							<option value={m.id}>{m.nome}{m.descricao ? ` — ${m.descricao}` : ''}</option>
						{/each}
					</datalist>
					<button
						class="btn btn-ghost btn-sm mt-1.5"
						disabled={carregandoModelos}
						onclick={carregarModelosOpenrouter}
					>
						<Icon nome="refresh" size={13} />
						{carregandoModelos ? 'Carregando…' : 'Carregar modelos'}
					</button>
				</Field>
			{:else}
				<Field label="Modelo">
					<select class="input" bind:value={cfg.ia_modelo}>
						<option value="claude-opus-5-5">Claude Opus 5.5 — melhor texto (padrão)</option>
						<option value="claude-sonnet-5-5">Claude Sonnet 5.5 — equilibrado</option>
						<option value="claude-haiku-5-5">Claude Haiku 5.5 — mais barato e rápido</option>
					</select>
				</Field>
			{/if}
			<Field
				label="Limite de textos por mês"
				hint={`Usados este mês: ${cfg.ia_mes === new Date().toISOString().slice(0, 7) ? cfg.ia_uso_mes || 0 : 0}. 0 = sem limite.`}
			>
				<input class="input" type="number" min="0" bind:value={cfg.ia_limite_mes} />
			</Field>
		</div>
		<Field
			label="Tom de voz"
			hint="Como a IA deve escrever (ela também segue o estilo dos seus modelos de post)."
		>
			<textarea class="input min-h-[60px]" bind:value={cfg.ia_tom} maxlength="1500"></textarea>
		</Field>
	</section>
</div>
