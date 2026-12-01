import PocketBase from 'pocketbase';

/**
 * O painel é servido pelo próprio PocketBase (pb_public), então a API está
 * sempre na mesma origem. Em desenvolvimento o Vite repassa /api para o
 * PocketBase local (vite.config.ts).
 */
export const pb = new PocketBase('/');
pb.autoCancellation(false);

export const SESSAO_EXPIRADA_KEY = 'af:sessao-expirada';

pb.afterSend = function (response, data) {
	if (response.status === 401 && pb.authStore.token) {
		try {
			sessionStorage.setItem(SESSAO_EXPIRADA_KEY, '1');
		} catch {
			/* sem storage */
		}
		pb.authStore.clear();
	}
	return data;
};

/** Chamada às rotas próprias (/api/app/...). */
export function api<T = any>(caminho: string, corpo?: unknown, metodo?: string): Promise<T> {
	return pb.send(`/api/app/${caminho}`, {
		method: metodo || (corpo === undefined ? 'GET' : 'POST'),
		body: corpo === undefined ? undefined : (corpo as any)
	});
}
