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
		conferindo = $bindable(),
		conferirAgora,
		enviarLogo,
		google = $bindable(),
		googleId = $bindable(),
		googleSecret = $bindable(),
		removerLogo,
		salvandoGoogle = $bindable(),
		salvarGoogle
	}: {
		cfg: any;
		conferindo: any;
		conferirAgora: any;
		enviarLogo: any;
		google: any;
		googleId: any;
		googleSecret: any;
		removerLogo: any;
		salvandoGoogle: any;
		salvarGoogle: any;
	} = $props();
</script>

<div class="grid items-start gap-4 lg:grid-cols-2">
	<section class="card card-pad space-y-3">
		<h2 class="section-title">Geral</h2>
		<Field label="Nome que aparece no painel">
			<input class="input" bind:value={cfg.nome_empresa} />
		</Field>
		<Field
			label="Endereço dos links curtos"
			hint="Domínio deste painel. Os posts usam {cfg.link_base ||
				'https://…'}/r/código para contar cliques."
		>
			<input
				class="input"
				type="url"
				bind:value={cfg.link_base}
				placeholder="https://ofertas.seudominio.com.br"
			/>
		</Field>
	</section>
	<section class="card card-pad space-y-3">
		<h2 class="section-title">Marca e vitrine</h2>
		<div class="flex items-center gap-3">
			{#if cfg.logo}
				<img
					src={pb.files.getURL(cfg, cfg.logo)}
					alt="Logo"
					class="h-14 w-14 rounded-lg border border-line object-contain"
				/>
			{:else}
				<div
					class="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-line text-[11px] text-fg-dim"
				>
					logo
				</div>
			{/if}
			<div class="flex flex-col gap-1.5">
				<label class="btn btn-ghost btn-sm cursor-pointer">
					<Icon nome="plus" size={13} />
					{cfg.logo ? 'Trocar logo' : 'Enviar logo'}
					<input
						type="file"
						accept="image/png,image/jpeg,image/webp,image/svg+xml"
						class="sr-only"
						onchange={enviarLogo}
					/>
				</label>
				{#if cfg.logo}<button class="btn btn-ghost btn-sm" onclick={removerLogo}>
						Remover
					</button>{/if}
			</div>
			<label class="ml-auto flex items-center gap-2 text-[13px]">
				Cor da marca
				<input
					type="color"
					class="h-9 w-12 cursor-pointer rounded border border-line"
					value={cfg.cor_marca || '#1f6feb'}
					oninput={(e) => (cfg.cor_marca = (e.currentTarget as HTMLInputElement).value)}
				/>
				{#if cfg.cor_marca}<button
						class="btn btn-ghost btn-sm"
						onclick={() => (cfg.cor_marca = '')}
					>
						Padrão
					</button>{/if}
			</label>
		</div>
		<p class="text-[12px] text-fg-dim">
			Aparecem no painel, no login e na vitrine (PNG, JPG, WebP ou SVG até 2 MB).
		</p>
		<div class="border-t border-line-soft pt-3">
			<label class="flex items-center gap-2 text-[13.5px] font-semibold">
				<input type="checkbox" bind:checked={cfg.vitrine_ativa} /> Vitrine pública ligada
			</label>
			<p class="field-hint">
				Página aberta (sem login) com as ofertas das últimas 72 h e os botões para entrar nos canais
				— para link na bio.
				{#if cfg.vitrine_ativa}Endereço: <a href="/vitrine" target="_blank">
						{(cfg.link_base || '').replace(/\/+$/, '')}/vitrine
					</a>{/if}
			</p>
			{#if cfg.vitrine_ativa}
				<div class="mt-2 grid gap-3">
					<Field label="Título">
						<input
							class="input"
							bind:value={cfg.vitrine_titulo}
							maxlength="120"
							placeholder="Ofertas do dia"
						/>
					</Field>
					<Field label="Texto de apresentação">
						<textarea
							class="input min-h-[60px]"
							bind:value={cfg.vitrine_texto}
							maxlength="500"
							placeholder="Os melhores achados da Shopee, todo dia."></textarea>
					</Field>
				</div>
				<p class="field-hint">
					Os botões dos canais usam o link de convite de cada canal (WhatsApp e grupos → Ajustes).
				</p>
			{/if}
		</div>
	</section>
	<section class="card card-pad space-y-3">
		<div class="flex items-center justify-between gap-3">
			<h2 class="section-title">Alertas de preço na vitrine</h2>
			<label class="flex items-center gap-2 text-[13.5px]">
				<input type="checkbox" bind:checked={cfg.alertas_ativo} disabled={!noPlano('alertas')} /> Ligado
			</label>
		</div>
		{#if !noPlano('alertas')}
			<p class="text-[12.5px] text-yellow">Não faz parte do seu plano.</p>
		{/if}
		<p class="text-[12.5px] text-fg-dim">
			O visitante da vitrine entra com o Google, confirma o WhatsApp com um código e cola o link de
			um produto. De hora em hora o sistema confere o preço; quando baixar, manda o
			<b>seu link de afiliado</b> no WhatsApp dele (Sub ID “alerta” nos relatórios). Os avisos saem do
			número conectado, dentro do horário de envio. Precisa da vitrine ligada.
		</p>
		<div class="grid grid-cols-2 gap-3">
			<Field
				label="Avisar quando cair (%)"
				hint="Em relação ao preço de quando começou a observar."
			>
				<input class="input" type="number" min="1" max="90" bind:value={cfg.alerta_queda_min} />
			</Field>
			<Field label="Produtos por pessoa">
				<input class="input" type="number" min="1" max="100" bind:value={cfg.alerta_max_cliente} />
			</Field>
		</div>
		<Field
			label="Mensagem do aviso"
			hint={'Vazio = padrão. Campos: {nome} {titulo} {preco} {preco_antes} {queda} {link} {vitrine}'}
		>
			<textarea
				class="input min-h-[110px]"
				bind:value={cfg.alerta_mensagem}
				maxlength="2000"
				placeholder={'🔔 Oi, {nome}! O produto que você está de olho baixou de preço:\n\n*{titulo}*\n\nDe ~{preco_antes}~ por *{preco}* ({queda}% a menos)\n\n👉 {link}'}
			></textarea>
		</Field>

		<div class="space-y-2 border-t border-line-soft pt-3">
			<div class="flex items-center gap-2 text-[13.5px] font-semibold">
				Login com Google
				{#if google?.configurado}<span class="text-[12px] text-teal-text">
						● ligado
					</span>{:else}<span class="text-[12px] text-fg-dim">● desligado</span>{/if}
			</div>
			<p class="field-hint">
				No <a
					href="https://console.cloud.google.com/apis/credentials"
					target="_blank"
					rel="noopener"
				>
					Google Cloud → Credenciais
				</a>, crie um “ID do cliente OAuth” do tipo <b>Aplicativo da Web</b>. Em “URIs de
				redirecionamento autorizados” coloque:
				<code class="mono break-all">{google?.redirect || '/api/oauth2-redirect'}</code>
				{#if !google?.origem}<br /><span class="text-yellow">
						Preencha o “Endereço público” (link base) acima para saber o endereço completo.
					</span>{/if}
			</p>
			<div class="grid gap-3 sm:grid-cols-2">
				<Field label="Client ID">
					<input class="input" bind:value={googleId} placeholder="…apps.googleusercontent.com" />
				</Field>
				<Field
					label="Client Secret"
					hint={google?.configurado ? 'Deixe vazio para manter o atual.' : ''}
				>
					<input class="input" type="password" bind:value={googleSecret} autocomplete="off" />
				</Field>
			</div>
			<div class="flex flex-wrap gap-2">
				<button class="btn btn-sm" onclick={salvarGoogle} disabled={salvandoGoogle}>
					{salvandoGoogle ? 'Salvando…' : 'Salvar login com Google'}
				</button>
				<button class="btn btn-ghost btn-sm" onclick={conferirAgora} disabled={conferindo}>
					{conferindo ? 'Conferindo…' : 'Conferir preços agora'}
				</button>
				<a class="btn btn-ghost btn-sm" href="/alertas">Ver clientes e alertas</a>
			</div>
		</div>
	</section>
</div>
