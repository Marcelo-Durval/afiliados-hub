import type { Recursos } from '$lib/plataformas';
/** Estado global: usuário logado, configuração e toasts. */
export type Toast = { id: string; message: string; type: 'success' | 'error' | 'warning' | 'info' };
export type Papel = 'dono' | 'editor' | 'analista';

type AppState = {
	usuario: Record<string, any> | null;
	config: Record<string, any> | null;
	demo: boolean;
	ia: boolean;
	plano: Record<string, any> | null;
	plataformas: {
		id: string;
		nome: string;
		configurada: boolean;
		disponivel: boolean;
		recursos?: Recursos;
	}[];
	marca: { nome: string; cor: string; logo: string; vitrine: boolean } | null;
	loading: boolean;
	loadingText: string;
	toasts: Toast[];
};

export const appState = $state<AppState>({
	usuario: null,
	config: null,
	demo: false,
	ia: false,
	plano: null,
	plataformas: [],
	marca: null,
	loading: false,
	loadingText: '',
	toasts: []
});

export const papel = (): Papel => (appState.usuario?.role as Papel) || 'analista';
export const podeEditar = () => papel() === 'dono' || papel() === 'editor';
export const ehDono = () => papel() === 'dono';

/** Recurso liberado no plano (sem plano informado = tudo liberado). */
export const noPlano = (
	recurso: 'automatico' | 'vendas' | 'reserva' | 'fontes' | 'ia' | 'alertas' | 'agente' | 'api'
) => appState.plano?.[recurso] !== false;

/** Mais de uma loja ligada (Shopee + Mercado Livre…): telas mostram selo e filtro de loja. */
export const variasLojas = () => appState.plataformas.filter((p) => p.configurada).length > 1;

/** Lojas prontas para uso (na ordem do catálogo). */
export const lojasProntas = () =>
	appState.plataformas.filter((p) => p.configurada).map((p) => p.id);

/**
 * A loja oferece o recurso? (`tem('amazon', 'comissao')` → false). Pergunte pelo recurso,
 * nunca pelo nome da loja: assim uma loja nova não exige mexer nas telas.
 */
export function tem(id: string | undefined, recurso: keyof Recursos): boolean {
	const p = appState.plataformas.find((x) => x.id === (id || 'shopee'));
	return !!p?.recursos?.[recurso];
}

/** Alguma loja pronta tem o recurso? */
export const algumaTem = (recurso: keyof Recursos) =>
	appState.plataformas.some((p) => p.configurada && !!p.recursos?.[recurso]);

/** Recarrega as lojas ligadas (após conectar/desconectar em Configurações). */
export async function carregarPlataformas() {
	const { api } = await import('$lib/pocketbase');
	try {
		appState.plataformas = await api('plataformas');
	} catch (_) {
		/* mantém o que tinha */
	}
}
