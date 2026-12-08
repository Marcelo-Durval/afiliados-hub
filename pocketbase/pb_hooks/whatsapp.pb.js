/// <reference path="../pb_data/types.d.ts" />

/**
 * WhatsApp: conexão, QR/código, grupos e canais.
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- whatsapp

routerAdd('GET', '/api/app/whatsapp/status', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	try {
		return e.json(200, require(`${__hooks}/lib/waha.js`).status(e.app, require(`${__hooks}/lib/util.js`).sessaoPedida(e)));
	} catch (err) {
		return e.json(200, { status: 'OFFLINE', erro: String(err.message || err) });
	}
});

routerAdd('POST', '/api/app/whatsapp/iniciar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const novoLogin = !!u.corpo(e).novo_login;
	const r = require(`${__hooks}/lib/waha.js`).iniciar(e.app, u.sessaoPedida(e), { novoLogin });
	u.auditar(e.app, user.id, 'whatsapp.iniciar', (novoLogin ? 'login novo → ' : '') + r.status + (r.travado ? ' (continua iniciando)' : ''), '');
	return e.json(200, r);
});

routerAdd('GET', '/api/app/whatsapp/qr', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/waha.js`).qr(e.app, require(`${__hooks}/lib/util.js`).sessaoPedida(e)));
});

/** Código de pareamento: conecta digitando um código no celular, sem ler o QR. */
routerAdd('POST', '/api/app/whatsapp/codigo', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const r = require(`${__hooks}/lib/waha.js`).codigoPareamento(e.app, u.sessaoPedida(e), u.corpo(e).telefone);
	u.auditar(e.app, user.id, 'whatsapp.codigo', 'Código de pareamento pedido para +' + r.telefone.slice(0, 4) + '…' + r.telefone.slice(-2), '');
	return e.json(200, r);
});

routerAdd('POST', '/api/app/whatsapp/sair', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	require(`${__hooks}/lib/waha.js`).sair(e.app, require(`${__hooks}/lib/util.js`).sessaoPedida(e));
	u.auditar(e.app, user.id, 'whatsapp.sair', '', '');
	return e.json(200, { ok: true });
});

/** Traz os grupos/canais da conta conectada (novos nascem desativados). */
/** Liga/desliga o número reserva (segunda sessão do WAHA). */
routerAdd('POST', '/api/app/whatsapp/reserva', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const ligar = !!u.corpo(e).ligar;
	if (ligar) require(`${__hooks}/lib/plano.js`).exigirRecurso('reserva', 'O número reserva');
	const cfg = u.config(e.app);
	if (!ligar && cfg.getString('waha_sessao_reserva')) {
		try {
			require(`${__hooks}/lib/waha.js`).sair(e.app, cfg.getString('waha_sessao_reserva'));
		} catch (_) {}
	}
	cfg.set('waha_sessao_reserva', ligar ? 'reserva' : '');
	cfg.set('wa_reserva_status', '');
	e.app.save(cfg);
	u.auditar(e.app, user.id, 'whatsapp.reserva', ligar ? 'Número reserva ligado' : 'Número reserva desligado', '');
	return e.json(200, { ok: true, sessao: cfg.getString('waha_sessao_reserva') });
});

routerAdd('POST', '/api/app/whatsapp/sincronizar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const lista = require(`${__hooks}/lib/waha.js`).listarChats(e.app);
	const col = e.app.findCollectionByNameOrId('grupos');
	const vistos = {};
	let novos = 0;
	for (const c of lista) {
		vistos[c.chat_id] = true;
		let rec;
		try {
			rec = e.app.findFirstRecordByFilter('grupos', 'chat_id = {:c}', { c: c.chat_id });
		} catch (_) {
			rec = new Record(col);
			rec.set('chat_id', c.chat_id);
			rec.set('ativo', false);
			novos++;
		}
		rec.set('nome', c.nome);
		rec.set('tipo', c.tipo);
		rec.set('sumiu', false);
		e.app.save(rec);
	}
	// grupos que a conta não enxerga mais (saiu/foi removida) ficam marcados
	for (const g of e.app.findRecordsByFilter('grupos', '', '', 1000, 0)) {
		if (!vistos[g.getString('chat_id')] && !g.getBool('sumiu')) {
			g.set('sumiu', true);
			e.app.save(g);
		}
	}
	u.auditar(e.app, user.id, 'whatsapp.sincronizar', `${lista.length} chats, ${novos} novos`, '');
	return e.json(200, { total: lista.length, novos });
});

/** Adiciona um canal pelo link de convite (já ativo — o canal costuma ser a via principal). */
routerAdd('POST', '/api/app/whatsapp/canal', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const c = require(`${__hooks}/lib/waha.js`).canalPorConvite(e.app, u.corpo(e).link);
	if (!c.podePostar) {
		throw new BadRequestError('A conta conectada não é dona nem admin deste canal — o WhatsApp não deixa postar. Adicione o número como admin do canal.');
	}
	let rec;
	try {
		rec = e.app.findFirstRecordByFilter('grupos', 'chat_id = {:c}', { c: c.chat_id });
	} catch (_) {
		rec = new Record(e.app.findCollectionByNameOrId('grupos'));
		rec.set('chat_id', c.chat_id);
	}
	rec.set('nome', c.nome);
	rec.set('tipo', 'canal');
	if (/whatsapp\.com\/channel\//i.test(String(u.corpo(e).link || ''))) rec.set('convite', String(u.corpo(e).link).trim());
	const plano = require(`${__hooks}/lib/plano.js`).atual();
	const ativos = e.app.countRecords('grupos', $dbx.exp('ativo = 1 AND chat_id != {:c}', { c: c.chat_id }));
	rec.set('ativo', !(plano.max_canais && ativos >= plano.max_canais));
	rec.set('sumiu', false);
	e.app.save(rec);
	u.auditar(e.app, user.id, 'whatsapp.canal', c.nome, rec.id);
	return e.json(200, { id: rec.id, nome: c.nome, chat_id: c.chat_id, ativo: rec.getBool('ativo') });
});
