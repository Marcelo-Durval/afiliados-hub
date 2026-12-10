<script lang="ts">
	import { onMount } from 'svelte';
	import { pb } from '$lib/pocketbase';
	import { toast } from '$lib/services/toast';
	import { dataHoraBR, erroMsg } from '$lib/format';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Carregando from '$lib/components/ui/Carregando.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';

	const ROTULOS: Record<string, string> = {
		'post.agendar': 'Agendou',
		'post.agendar_auto': 'Modo automático agendou',
		'post.lote': 'Agendou em lote',
		'post.apagado': 'Post da fila apagado',
		'fila.limite': 'Limite diário atingido',
		'fila.reorganizar': 'Reorganizou a fila pelo limite',
		'vendas.sincronizar': 'Atualizou vendas',
		'post.editar': 'Editou post',
		'post.cancelar': 'Cancelou post',
		'post.cancelado_externo': 'Post cancelado fora do app',
		'post.agora': 'Mandou enviar agora',
		'post.reenviar': 'Reenviou',
		'oferta.buscar': 'Buscou ofertas',
		'oferta.importar': 'Adicionou por link',
		'oferta.editar': 'Editou oferta',
		'oferta.busca_automatica': 'Rodou busca automática',
		'whatsapp.iniciar': 'Conectou WhatsApp',
		'whatsapp.sair': 'Desconectou WhatsApp',
		'whatsapp.sincronizar': 'Buscou grupos',
		'whatsapp.canal': 'Adicionou canal',
		'whatsapp.reserva': 'Número reserva',
		'fonte.adicionar': 'Adicionou fonte',
		'ia.gerar': 'Gerou texto com IA',
		'oferta.relampago': 'Importou do Relâmpago',
		'oferta.excluir': 'Excluiu ofertas',
		'oferta.descartar': 'Descartou ofertas',
		'oferta.categoria': 'Mudou a categoria de ofertas',
		'oferta.pesquisa': 'Importou da Pesquisa avançada',
		'agente.rodar': 'Pediu execução do agente de IA',
		'fonte.ler': 'Leu fonte',
		'config.segredo': 'Alterou credencial',
		'configuracoes.editar': 'Alterou configurações',
		'usuario.criar': 'Criou acesso',
		'usuario.alterar': 'Alterou acesso',
		'usuario.senha': 'Trocou a senha',
		'usuario.remover': 'Removeu acesso',
		'grupos.editar': 'Ajustou grupo',
		'grupos.remover': 'Removeu grupo',
		'modelos.criar': 'Criou modelo',
		'modelos.editar': 'Editou modelo',
		'modelos.remover': 'Apagou modelo',
		'categorias.criar': 'Criou categoria',
		'categorias.editar': 'Editou categoria',
		'categorias.remover': 'Apagou categoria'
	};

	let itens = $state<any[]>([]);
	let usuarios = $state<any[]>([]);
	let usuario = $state('');
	let pagina = $state(1);
	let total = $state(0);

	let carregando = $state(true);
	let seq = 0;
	async function carregar(pg = 1) {
		const meu = ++seq;
		carregando = true;
		if (pg === 1) itens = [];
		try {
			const r = await pb.collection('auditoria').getList(pg, 50, {
				sort: '-created',
				expand: 'usuario',
				filter: usuario ? pb.filter('usuario = {:u}', { u: usuario }) : ''
			});
			if (meu !== seq) return; // filtro mudou no meio
			itens = pg === 1 ? r.items : [...itens, ...r.items];
			total = r.totalItems;
			pagina = pg;
		} catch (e) {
			if (meu === seq) toast(erroMsg(e), 'error');
		} finally {
			if (meu === seq) carregando = false;
		}
	}
	onMount(() => {
		pb.collection('users')
			.getFullList({ sort: 'name' })
			.then((u) => (usuarios = u));
		carregar();
	});
</script>

<PageHeader title="Histórico" subtitle="Quem fez o quê (guardado por 180 dias)">
	{#snippet actions()}
		<select class="input sm:w-56" bind:value={usuario} onchange={() => carregar(1)}>
			<option value="">Todas as pessoas</option>
			{#each usuarios as u (u.id)}<option value={u.id}>{u.name || u.email}</option>{/each}
		</select>
	{/snippet}
</PageHeader>

{#if carregando && !itens.length}
	<Carregando linhas={8} />
{:else if !itens.length}
	<div class="card"><EmptyState icon="historico" title="Nada registrado ainda" /></div>
{:else}
	<div class="card divide-y divide-[var(--border-soft)]">
		{#each itens as i (i.id)}
			<div class="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3">
				<span class="mono w-28 shrink-0 text-[12px] text-fg-dim">{dataHoraBR(i.created)}</span>
				<span class="w-40 shrink-0 truncate text-[13px] font-semibold">
					{i.expand?.usuario?.name || i.expand?.usuario?.email || 'Sistema'}
				</span>
				<span class="text-[13px]">
					<span class="text-accent">{ROTULOS[i.acao] || i.acao}</span>
					<span class="text-fg-muted">{i.descricao}</span>
				</span>
			</div>
		{/each}
	</div>
	{#if itens.length < total}
		<div class="mt-4 text-center">
			<button class="btn btn-ghost" disabled={carregando} onclick={() => carregar(pagina + 1)}>
				{carregando ? 'Carregando…' : 'Carregar mais'}
			</button>
		</div>
	{/if}
{/if}
