import PocketBase, { LocalAuthStore } from 'pocketbase';

/**
 * Cliente da vitrine (login com Google). Usa um "authStore" separado do da
 * equipe: a mesma pessoa pode estar logada no painel e na vitrine sem um
 * derrubar o outro.
 */
export const pbVitrine = new PocketBase('/', new LocalAuthStore('af_vitrine_auth'));
pbVitrine.autoCancellation(false);

export function apiVitrine<T = any>(caminho: string, corpo?: unknown): Promise<T> {
	return pbVitrine.send(`/api/app/vitrine/${caminho}`, {
		method: corpo === undefined ? 'GET' : 'POST',
		body: corpo === undefined ? undefined : (corpo as any)
	});
}
