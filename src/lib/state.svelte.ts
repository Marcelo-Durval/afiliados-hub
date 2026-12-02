/** Estado global: usuário logado, configuração e toasts. */
export type Toast = { id: string; message: string; type: 'success' | 'error' | 'warning' | 'info' };
export type Papel = 'dono' | 'editor' | 'analista';

type AppState = {
	usuario: Record<string, any> | null;
	config: Record<string, any> | null;
	demo: boolean;
	ia: boolean;
	plano: Record<string, any> | null;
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
	recurso: 'automatico' | 'vendas' | 'reserva' | 'fontes' | 'ia' | 'alertas'
) => appState.plano?.[recurso] !== false;
