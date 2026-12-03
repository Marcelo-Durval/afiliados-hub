<script lang="ts">
	let { status = '' }: { status?: string } = $props();

	type Cor = 'teal' | 'yellow' | 'blue' | 'red' | 'muted' | 'accent';
	const MAPA: Record<string, [string, Cor]> = {
		// ofertas
		nova: ['Nova', 'blue'],
		aprovada: ['Aprovada', 'teal'],
		descartada: ['Descartada', 'muted'],
		// posts
		agendado: ['Agendado', 'yellow'],
		enviando: ['Enviando', 'blue'],
		enviado: ['Enviado', 'teal'],
		erro: ['Erro', 'red'],
		cancelado: ['Cancelado', 'muted'],
		// whatsapp
		WORKING: ['Conectado', 'teal'],
		SCAN_QR_CODE: ['Aguardando conexão', 'yellow'],
		STARTING: ['Iniciando', 'blue'],
		STOPPED: ['Parado', 'muted'],
		FAILED: ['Falhou', 'red'],
		INEXISTENTE: ['Não conectado', 'muted'],
		OFFLINE: ['WAHA fora do ar', 'red'],
		// papéis
		dono: ['Dono', 'accent'],
		editor: ['Editor', 'blue'],
		analista: ['Analista', 'muted'],
		ativo: ['Ativo', 'teal'],
		inativo: ['Inativo', 'red']
	};
	const item = $derived(MAPA[status] ?? [status || '—', 'muted']);
	const estilo = $derived(
		item[1] === 'muted'
			? 'background: var(--muted-soft); color: var(--text-dim)'
			: `background: var(--${item[1]}-soft); color: var(--${item[1] === 'teal' ? 'teal-text' : item[1]})`
	);
</script>

<span
	class="chip"
	style="{estilo}; padding: 3px 9px; font-size: 11.5px; cursor: default; border-color: transparent"
>
	{item[0]}
</span>
