<script lang="ts">
	import { api } from '$lib/pocketbase';
	import { toast } from '$lib/services/toast';
	import { erroMsg } from '$lib/format';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';

	/**
	 * Pareamento do WhatsApp: QR code (padrão) ou código de 8 letras digitado
	 * no celular ("Conectar com número de telefone") — útil quando o painel
	 * está aberto no mesmo celular do número ou a câmera não lê o QR.
	 */
	let {
		qr = '',
		reserva = false,
		tamanho = 'h-64 w-64'
	}: { qr?: string; reserva?: boolean; tamanho?: string } = $props();

	let modo = $state<'qr' | 'codigo'>('qr');
	let telefone = $state('');
	let codigo = $state('');
	let pedindo = $state(false);
	let geradoEm = $state(0);
	let agora = $state(Date.now());

	$effect(() => {
		if (!codigo) return;
		const t = setInterval(() => (agora = Date.now()), 1000);
		return () => clearInterval(t);
	});
	// o WhatsApp aceita o código por cerca de 3 minutos
	const VALIDADE = 180;
	const restante = $derived(
		codigo ? Math.max(0, VALIDADE - Math.floor((agora - geradoEm) / 1000)) : 0
	);

	async function gerar(ev?: Event) {
		ev?.preventDefault();
		pedindo = true;
		try {
			const r = await api('whatsapp/codigo', { telefone, reserva });
			codigo = r.codigo;
			geradoEm = Date.now();
			agora = geradoEm;
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			pedindo = false;
		}
	}

	async function copiar() {
		try {
			await navigator.clipboard.writeText(codigo.replace('-', ''));
			toast('Código copiado.', 'success');
		} catch {
			/* sem área de transferência */
		}
	}
</script>

<div class="mt-4 flex flex-col items-center gap-3">
	<div class="inline-flex rounded-lg border border-line p-0.5" role="tablist">
		<button
			role="tab"
			aria-selected={modo === 'qr'}
			class="rounded-md px-3 py-1.5 text-[13px] font-semibold {modo === 'qr'
				? 'bg-accent-soft text-accent'
				: 'text-fg-muted'}"
			onclick={() => (modo = 'qr')}
		>
			<span class="inline-flex items-center gap-1.5"><Icon nome="qr" size={14} /> QR code</span>
		</button>
		<button
			role="tab"
			aria-selected={modo === 'codigo'}
			class="rounded-md px-3 py-1.5 text-[13px] font-semibold {modo === 'codigo'
				? 'bg-accent-soft text-accent'
				: 'text-fg-muted'}"
			onclick={() => (modo = 'codigo')}
		>
			Código no celular
		</button>
	</div>

	{#if modo === 'qr'}
		{#if qr}
			<img src={qr} alt="QR code do WhatsApp" class="{tamanho} rounded-xl bg-white p-2" />
			<p class="text-center text-[12px] text-fg-dim">
				{reserva
					? 'Leia com o celular do número reserva.'
					: 'O QR code se renova sozinho a cada poucos segundos.'}
				Não consegue ler? Use <b>Código no celular</b>.
			</p>
		{:else}
			<p class="text-[13px] text-fg-dim">Preparando o QR code…</p>
		{/if}
	{:else}
		<div class="w-full max-w-sm space-y-3">
			{#if !codigo || restante === 0}
				<form class="space-y-2" onsubmit={gerar}>
					<label class="block text-[13px] font-semibold" for="fone-pareamento">
						Número do WhatsApp {reserva ? 'reserva' : 'que vai enviar as ofertas'}
					</label>
					<div class="flex gap-2">
						<input
							id="fone-pareamento"
							class="input flex-1"
							type="tel"
							inputmode="tel"
							autocomplete="tel"
							bind:value={telefone}
							placeholder="(11) 91234-5678"
						/>
						<button
							class="btn shrink-0"
							disabled={pedindo || telefone.replace(/\D/g, '').length < 10}
						>
							{pedindo ? 'Gerando…' : codigo ? 'Gerar outro' : 'Gerar código'}
						</button>
					</div>
					<p class="text-[12px] text-fg-dim">
						Com DDD. Número de fora do Brasil: com o código do país (ex.: 351…).
						{#if codigo && restante === 0}<b class="text-yellow">O código anterior expirou.</b>{/if}
					</p>
				</form>
			{:else}
				<div class="rounded-xl border border-line p-4 text-center">
					<div class="label-caps mb-1">Código de pareamento</div>
					<button
						class="mono text-[30px] font-bold tracking-[0.18em] text-fg"
						title="Copiar"
						onclick={copiar}
					>
						{codigo}
					</button>
					<div class="mt-1 text-[12px] text-fg-dim">
						Vale por mais {Math.floor(restante / 60)}:{String(restante % 60).padStart(2, '0')} ·
						<button class="text-accent underline" onclick={copiar}>copiar</button> ·
						<button class="text-accent underline" onclick={() => (codigo = '')}>
							outro número
						</button>
					</div>
				</div>
			{/if}
			<ol class="list-decimal space-y-1 pl-5 text-[12.5px] text-fg-muted">
				<li>No celular do número, abra o WhatsApp → <b>Aparelhos conectados</b>.</li>
				<li>Toque em <b>Conectar aparelho</b> → <b>Conectar com número de telefone</b>.</li>
				<li>Digite o código acima. A tela daqui atualiza sozinha quando conectar.</li>
			</ol>
		</div>
	{/if}
</div>
