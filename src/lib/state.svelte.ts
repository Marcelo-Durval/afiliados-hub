/** Estado global: usuário logado, configuração e toasts. */
export type Toast = { id: string; message: string; type: 'success' | 'error' | 'warning' | 'info' };
export type Papel = 'dono' | 'editor' | 'analista';

type AppState = {
	usuario: Record<string, any> | null;
	config: Record<string, any> | null;
	demo: boolean;
	loading: boolean;
	loadingText: string;
	toasts: Toast[];
};

export const appState = $state<AppState>({
	usuario: null,
	config: null,
	demo: false,
	loading: false,
	loadingText: '',
	toasts: []
});

export const papel = (): Papel => (appState.usuario?.role as Papel) || 'analista';
export const podeEditar = () => papel() === 'dono' || papel() === 'editor';
export const ehDono = () => papel() === 'dono';
