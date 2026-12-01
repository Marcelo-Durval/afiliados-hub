export const brl = (n: number | null | undefined) =>
	(n ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Data no formato dd/mm/aaaa. Datas "de calendário" (vencimento, pagamento informado pelo usuário)
 * chegam como `AAAA-MM-DD` ou `AAAA-MM-DD 00:00:00.000Z`: são o DIA em si, sem fuso — formatadas
 * direto da string. Passar por `new Date()` as trataria como meia-noite UTC e, no Brasil (UTC−3),
 * mostraria o dia anterior.
 */
export function dataBR(iso?: string | null): string {
	if (!iso) return '—';
	const dia = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]00:00:00(?:\.0+)?Z?)?$/.exec(iso.trim());
	if (dia) return `${dia[3]}/${dia[2]}/${dia[1]}`;
	const d = new Date(iso.replace(' ', 'T'));
	return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
}

export function dataHoraBR(iso?: string | null): string {
	if (!iso) return '—';
	const d = new Date(iso.replace(' ', 'T'));
	return isNaN(d.getTime())
		? '—'
		: d.toLocaleString('pt-BR', {
				day: '2-digit',
				month: '2-digit',
				hour: '2-digit',
				minute: '2-digit'
			});
}

/** "há 5 min", "há 3 h", "há 2 d" */
export function relativo(iso?: string | null): string {
	if (!iso) return '—';
	const ms = Date.now() - new Date(iso.replace(' ', 'T')).getTime();
	if (isNaN(ms)) return '—';
	const s = Math.max(0, Math.round(ms / 1000));
	if (s < 60) return 'agora';
	if (s < 3600) return `há ${Math.floor(s / 60)} min`;
	if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
	return `há ${Math.floor(s / 86400)} d`;
}

export function iniciais(nome?: string | null): string {
	const p = String(nome ?? '')
		.trim()
		.split(/\s+/)
		.filter(Boolean);
	if (!p.length) return '?';
	return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

export function parseJson<T>(txt: string | undefined | null, padrao: T): T {
	try {
		const v = JSON.parse(txt || '');
		return v ?? padrao;
	} catch {
		return padrao;
	}
}

export function baixarCsv(nome: string, linhas: (string | number)[][]): void {
	const esc = (v: string | number) => {
		const s = String(v ?? '');
		return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
	};
	const csv = '﻿' + linhas.map((l) => l.map(esc).join(';')).join('\n');
	const a = document.createElement('a');
	a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
	a.download = nome;
	a.click();
	URL.revokeObjectURL(a.href);
}

/** Mensagem legível de um erro do PocketBase / fetch. */
export function erroMsg(e: unknown, padrao = 'Algo deu errado. Tente novamente.'): string {
	const err = e as {
		status?: number;
		response?: { message?: string; data?: Record<string, { message?: string }> };
		message?: string;
	} | null;
	const campos = err?.response?.data;
	if (campos && typeof campos === 'object') {
		const primeiro = Object.values(campos)[0];
		if (primeiro?.message) return primeiro.message;
	}
	if (err?.status === 0) return 'Sem conexão com o servidor.';
	return err?.response?.message || err?.message || padrao;
}

/** "em 20 min", "em 3 h", "agora", ou relativo ao passado. */
export function quando(iso?: string | null): string {
	if (!iso) return '—';
	const ms = new Date(iso.replace(' ', 'T')).getTime() - Date.now();
	if (isNaN(ms)) return '—';
	if (ms <= 0) return relativo(iso);
	const min = Math.round(ms / 60000);
	if (min < 1) return 'agora';
	if (min < 60) return `em ${min} min`;
	if (min < 1440) return `em ${Math.round(min / 60)} h`;
	return `em ${Math.round(min / 1440)} d`;
}

/** ISO/PocketBase → valor de <input type="datetime-local"> (hora local). */
export function paraInputLocal(iso?: string | null): string {
	const d = iso ? new Date(iso.replace(' ', 'T')) : new Date();
	if (isNaN(d.getTime())) return '';
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Valor de <input type="datetime-local"> → ISO (UTC). */
export function deInputLocal(v: string): string {
	return v ? new Date(v).toISOString() : '';
}
