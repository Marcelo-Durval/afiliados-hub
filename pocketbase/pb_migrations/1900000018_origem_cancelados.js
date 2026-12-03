/// <reference path="../pb_data/types.d.ts" />

/**
 * Preenche quem cancelou os posts antigos a partir do Histórico (auditoria
 * "post.cancelar", gravada pelo botão Cancelar da Programação).
 * Post cancelado sem registro no Histórico não passou pelo app: foi alterado
 * direto no banco/painel do PocketBase — fica escrito no motivo.
 */
migrate(
	(app) => {
		const posts = app.findRecordsByFilter('posts', "status = 'cancelado' && cancelado_em = ''", '', 0, 0);
		for (const p of posts) {
			let reg = null;
			try {
				reg = app.findFirstRecordByFilter('auditoria', "acao = 'post.cancelar' && alvo = {:id}", { id: p.id });
			} catch (_) {}
			if (reg) {
				p.set('cancelado_por', reg.getString('usuario'));
				p.set('cancelado_em', reg.getString('created'));
			} else if (!p.getString('motivo_cancelamento')) {
				p.set('motivo_cancelamento', 'Sem registro de clique em "Cancelar" no app — alterado fora do app (painel ou API do PocketBase).');
			}
			app.save(p);
		}
	},
	() => {}
);
