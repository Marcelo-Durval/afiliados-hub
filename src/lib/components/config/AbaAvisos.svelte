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
		gerarTopico,
		novoToken = $bindable(),
		temToken = $bindable(),
		testandoNtfy = $bindable(),
		testarNtfy
	}: {
		cfg: any;
		gerarTopico: any;
		novoToken: any;
		temToken: any;
		testandoNtfy: any;
		testarNtfy: any;
	} = $props();
</script>

<div class="grid items-start gap-4 lg:grid-cols-2">
	<section class="card card-pad space-y-3">
		<div class="flex items-center justify-between">
			<h2 class="section-title">Avisos no celular (ntfy)</h2>
			<label class="flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={cfg.ntfy_ativo} /> Ligado
			</label>
		</div>
		<p class="text-[12.5px] text-fg-dim">
			Instale o app <b>ntfy</b> (Android/iPhone), toque em “+” e assine o mesmo tópico abaixo. No ntfy.sh
			público, quem souber o tópico lê os avisos — use um nome difícil (botão gerar).
		</p>
		<div class="grid gap-3 sm:grid-cols-2">
			<Field label="Servidor">
				<input class="input" type="url" bind:value={cfg.ntfy_url} placeholder="https://ntfy.sh" />
			</Field>
			<Field label="Tópico">
				<div class="flex gap-2">
					<input class="input mono" bind:value={cfg.ntfy_topico} placeholder="ofertas-…" />
					<button class="btn btn-ghost shrink-0" type="button" onclick={gerarTopico}>
						Gerar
					</button>
				</div>
			</Field>
		</div>
		<Field
			label="Token (opcional)"
			hint={temToken
				? 'Já configurado — preencha só para trocar.'
				: 'Só para tópico protegido em servidor próprio.'}
		>
			<input
				class="input mono"
				type="password"
				bind:value={novoToken}
				autocomplete="new-password"
				placeholder={temToken ? '••••••••' : ''}
			/>
		</Field>
		<div class="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
			<label class="flex items-center gap-2">
				<input type="checkbox" bind:checked={cfg.ntfy_whatsapp} /> WhatsApp caiu / voltou
			</label>
			<label class="flex items-center gap-2">
				<input type="checkbox" bind:checked={cfg.ntfy_erros} /> Post que não saiu e busca com erro
			</label>
			<label class="flex items-center gap-2">
				<input type="checkbox" bind:checked={cfg.ntfy_vendas} /> Vendas novas
			</label>
		</div>
		<button class="btn btn-ghost" disabled={testandoNtfy || !cfg.ntfy_topico} onclick={testarNtfy}>
			<Icon nome="send" size={15} />
			{testandoNtfy ? 'Enviando…' : 'Salvar e enviar teste'}
		</button>
	</section>
</div>
