<script lang="ts">
	import { onMount } from 'svelte';
	import { pb, api } from '$lib/pocketbase';
	import { ehDono, podeEditar, noPlano } from '$lib/state.svelte';
	import { toast } from '$lib/services/toast';
	import { erroMsg, relativo } from '$lib/format';
	import Modal from '$lib/components/ui/Modal.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Icon from '$lib/components/icons/DynamicIcon.svelte';
	import Ajuda from '$lib/components/ui/Ajuda.svelte';

	/**
	 * Fontes de ofertas: canais que a conta segue e grupos de que participa (de outros afiliados). O sistema
	 * lê as mensagens novas a cada 10 min, pega os links da Shopee e cria as ofertas
	 * com o link de afiliado próprio.
	 */
	let { conectado = false }: { conectado?: boolean } = $props();

	let fontes = $state<any[]>([]);
	let categorias = $state<any[]>([]);
	let aberto = $state(false);
	let seguidos = $state<any[]>([]);
	let carregandoSeguidos = $state(false);
	let link = $state('');
	let lendo = $state('');

	async function carregar() {
		[fontes, categorias] = await Promise.all([
			pb.collection('fontes').getFullList({ sort: '-ativa,nome', expand: 'categoria' }),
			pb.collection('categorias').getFullList({ sort: 'nome' })
		]);
	}
	onMount(() => {
		carregar().catch(() => {});
	});

	async function abrir() {
		aberto = true;
		carregandoSeguidos = true;
		try {
			seguidos = await api('fontes/seguidos');
		} catch (e) {
			seguidos = [];
			toast(erroMsg(e), 'error');
		} finally {
			carregandoSeguidos = false;
		}
	}

	async function adicionar(corpo: Record<string, unknown>) {
		try {
			const r = await api('fontes', corpo);
			toast(
				`“${r.nome}” virou fonte de ofertas.` + (r.entrou ? ' O número entrou no grupo.' : ''),
				'success'
			);
			seguidos = seguidos.filter((s) => s.chat_id !== corpo.chat_id);
			link = '';
			await carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function atualizar(f: any, dados: Record<string, unknown>) {
		try {
			Object.assign(f, await pb.collection('fontes').update(f.id, dados, { expand: 'categoria' }));
		} catch (e) {
			toast(erroMsg(e), 'error');
		}
	}

	async function remover(f: any) {
		if (!confirm(`Parar de usar “${f.nome}” como fonte? As ofertas já importadas continuam.`))
			return;
		await pb.collection('fontes').delete(f.id);
		await carregar();
	}

	async function ler(f: any) {
		lendo = f.id;
		try {
			const r = await api(`fontes/${f.id}/ler`, {});
			if (!r.mensagens) {
				toast(
					'Nenhuma mensagem nova desde a última leitura' +
						(r.lida_antes ? ` (${relativo(r.lida_antes)})` : '') +
						'. O que já foi lido está na base de ofertas (filtro “Das fontes”).',
					'info'
				);
			} else {
				const partes = [
					`${r.mensagens} mensagem(ns) nova(s): ${r.importadas} oferta(s) nova(s)` +
						(r.agendados ? `, ${r.agendados} agendada(s) automaticamente` : '')
				];
				if (r.repetidas) partes.push(`${r.repetidas} já estava(m) na base`);
				if (r.mercadolivre)
					partes.push(
						`${r.mercadolivre} link(s) do Mercado Livre ignorado(s) (conecte o Mercado Livre)`
					);
				if (r.outras) partes.push(`${r.outras} link(s) de outra loja ignorado(s)`);
				if (r.bloqueadas) partes.push(`${r.bloqueadas} barrada(s) pelos seus bloqueios`);
				if (r.erros?.length) partes.push(`${r.erros.length} link(s) com erro`);
				if (r.pendentes) partes.push('ainda há mensagens: clique de novo para continuar');
				toast(partes.join(' · '), r.erros?.length ? 'warning' : 'success');
			}
			await carregar();
		} catch (e) {
			toast(erroMsg(e), 'error');
		} finally {
			lendo = '';
		}
	}
</script>

<section class="card mb-5">
	<div
		class="flex flex-col gap-3 border-b border-line-soft px-4 py-3.5 sm:flex-row sm:items-center sm:px-5"
	>
		<div class="min-w-0 flex-1">
			<h2 class="section-title flex items-center gap-1">
				Canais e grupos seguidos
				<Ajuda>
					As ofertas postadas nesses canais e grupos entram como “Novas” com o <b>seu</b> link de afiliado
					(o texto e o link deles não são usados). Eles são lidos a cada 10 minutos.
				</Ajuda>
			</h2>
			{#if !conectado}<p class="text-[12.5px] text-fg-dim">
					Conecte o WhatsApp para adicionar canais e grupos.
				</p>{/if}
		</div>
		{#if ehDono()}
			<button
				class="btn btn-ghost btn-sm"
				disabled={!conectado || !noPlano('fontes')}
				title={noPlano('fontes') ? '' : 'Fora do seu plano'}
				onclick={abrir}
			>
				<Icon nome="plus" size={13} />
				{noPlano('fontes') ? 'Adicionar fonte' : 'Fora do plano'}
			</button>
		{/if}
	</div>
	{#if !fontes.length}
		<EmptyState
			icon="canal"
			title="Nenhuma fonte"
			text="Siga no WhatsApp os canais (ou entre nos grupos) de achadinhos que você gosta e adicione aqui."
		/>
	{:else}
		<div class="divide-y divide-[var(--border-soft)]">
			{#each fontes as f (f.id)}
				<div class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5 truncate text-[13.5px] font-semibold">
							<Icon nome={f.tipo === 'grupo' ? 'usuarios' : 'canal'} size={13} />
							<span class="truncate">{f.nome}</span>
							<span class="text-[11px] font-normal text-fg-dim">
								{f.tipo === 'grupo' ? 'grupo' : 'canal'}
							</span>
						</div>
						<div class="truncate text-[12px] text-fg-dim">
							{f.importadas || 0} oferta(s) importada(s) · lida {f.ultima_leitura
								? relativo(f.ultima_leitura)
								: 'ainda não'}
						</div>
						{#if f.ultimo_erro}<div class="truncate text-[12px] text-red" title={f.ultimo_erro}>
								{f.ultimo_erro}
							</div>{/if}
					</div>
					<div class="flex flex-wrap items-center gap-2">
						{#if ehDono()}
							<select
								class="input w-44 py-1.5 text-[12.5px]"
								value={f.categoria || ''}
								title="Categoria das ofertas desta fonte (vazio = automática pelo título)"
								onchange={(e) =>
									atualizar(f, { categoria: (e.currentTarget as HTMLSelectElement).value })}
							>
								<option value="">Categoria automática</option>
								{#each categorias as c (c.id)}<option value={c.id}>{c.nome}</option>{/each}
							</select>
						{:else if f.expand?.categoria}
							<span class="text-[12px] text-fg-dim">{f.expand.categoria.nome}</span>
						{/if}
						{#if podeEditar()}
							<button
								class="btn btn-ghost btn-sm"
								disabled={lendo === f.id || !conectado}
								onclick={() => ler(f)}
							>
								<Icon nome="refresh" size={13} />
								{lendo === f.id ? 'Lendo…' : 'Ler agora'}
							</button>
						{/if}
						{#if ehDono()}
							<button
								class="chip {f.ativa ? 'on' : ''}"
								onclick={() => atualizar(f, { ativa: !f.ativa })}
							>
								{f.ativa ? 'Ativa' : 'Pausada'}
							</button>
							<button
								class="btn btn-ghost btn-icon"
								title="Remover fonte"
								onclick={() => remover(f)}
							>
								<Icon nome="trash" size={14} />
							</button>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}
</section>

<Modal
	bind:open={aberto}
	title="Adicionar fonte de ofertas"
	subtitle="Canais que o número conectado segue e grupos de que participa"
>
	{#if carregandoSeguidos}
		<p class="text-[13px] text-fg-dim">Buscando os canais e grupos do número…</p>
	{:else if !seguidos.length}
		<p class="text-[13px] text-fg-dim">
			Nenhum canal ou grupo encontrado (ou todos já são fontes). Siga o canal ou entre no grupo pelo
			WhatsApp do número conectado, ou cole o link de convite abaixo.
		</p>
	{:else}
		<div class="divide-y divide-[var(--border-soft)] rounded-lg border border-line">
			{#each seguidos as c (c.chat_id)}
				<div class="flex items-center gap-3 px-3 py-2.5">
					<Icon nome={c.tipo === 'grupo' ? 'usuarios' : 'canal'} size={15} />
					<span class="min-w-0 flex-1 truncate text-[13.5px]">{c.nome}</span>
					<span class="text-[11.5px] text-fg-dim">{c.tipo === 'grupo' ? 'grupo' : 'canal'}</span>
					<button
						class="btn btn-sm"
						onclick={() => adicionar({ chat_id: c.chat_id, nome: c.nome })}
					>
						Usar como fonte
					</button>
				</div>
			{/each}
		</div>
	{/if}
	<form
		class="mt-4 flex gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			if (link.trim()) adicionar({ link: link.trim() });
		}}
	>
		<input
			class="input flex-1"
			bind:value={link}
			placeholder="Ou cole o link do canal ou do convite do grupo"
		/>
		<button class="btn btn-ghost" disabled={!link.trim()}>Adicionar</button>
	</form>
	<p class="field-hint">
		Com link de convite de grupo, o número conectado entra no grupo para conseguir ler as mensagens.
		Dica: escolha canais e grupos que já filtram bem — as ofertas passam só pelos seus bloqueios
		(palavras, lojas) e entram como “Novas” (ou direto na fila, se o modo automático estiver
		ligado).
	</p>
	{#snippet footer()}
		<button class="btn btn-ghost" onclick={() => (aberto = false)}>Fechar</button>
	{/snippet}
</Modal>
