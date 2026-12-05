/// <reference path="../pb_data/types.d.ts" />

/**
 * Agente de IA: situação e pedido de execução.
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- agente de IA

/** Situação do agente: cobertura da fila de cada canal, última e próxima execução. */
routerAdd('GET', '/api/app/agente', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e);
	return e.json(200, require(`${__hooks}/lib/agente.js`).situacao(e.app));
});

/**
 * "Rodar agora" / "Simular agora": só registra o pedido; o cron de 1 minuto
 * executa (as chamadas de IA e das lojas podem levar minutos) e o diário mostra.
 */
routerAdd('POST', '/api/app/agente/rodar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('agente', 'O agente de IA');
	const modo = u.corpo(e).modo === 'simular' ? 'simular' : 'executar';
	const cfg = u.config(e.app);
	cfg.set('agente_pedido', u.dataPB(new Date()));
	cfg.set('agente_pedido_modo', modo);
	e.app.save(cfg);
	u.auditar(e.app, user.id, 'agente.rodar', modo === 'simular' ? 'Pediu uma simulação do agente' : 'Pediu uma execução do agente', '');
	return e.json(200, { ok: true, modo });
});
