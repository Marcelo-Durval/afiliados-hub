/// <reference path="../../pb_data/types.d.ts" />

/**
 * Compras fechadas: lê o relatório de conversões da Shopee e grava em `vendas`
 * (uma linha por produto de cada pedido). Liga ao canal pelo Sub ID que o
 * próprio sistema colocou no link (g<id do canal>) e à oferta pelo item.
 * Roda a cada 2 horas (últimos 30 dias) e pelo botão "Atualizar vendas".
 */
function canalDoSubId(app, subId) {
	const m = /(?:^|[^a-z0-9])g([a-z0-9]{15})(?:[^a-z0-9]|$)/.exec(String(subId || ''));
	if (!m) return '';
	try {
		return app.findRecordById('grupos', m[1]).id;
	} catch (_) {
		return '';
	}
}

function sincronizar(app, dias) {
	const u = require(`${__hooks}/lib/util.js`);
	const shopee = require(`${__hooks}/lib/plataformas/shopee.js`);
	const fim = Date.now() / 1000;
	const inicio = fim - Math.min(90, Math.max(1, Number(dias || 30))) * 86400;
	const col = app.findCollectionByNameOrId('vendas');
	let novas = 0;
	let atualizadas = 0;
	let comissaoNova = 0;
	let scroll = '';
	for (let pagina = 0; pagina < 50; pagina++) {
		const r = shopee.conversoes(app, inicio, fim, scroll);
		for (const it of r.itens) {
			const chave = `shopee:${it.conversao_id}:${it.pedido_id}:${it.item_id}`;
			let rec;
			let nova = false;
			try {
				rec = app.findFirstRecordByFilter('vendas', 'chave = {:c}', { c: chave });
			} catch (_) {
				rec = new Record(col);
				rec.set('chave', chave);
				rec.set('plataforma', 'shopee');
				nova = true;
			}
			const cancelada = /cancel|invalid|fraud/i.test(it.status);
			rec.set('conversao_id', it.conversao_id);
			rec.set('pedido_id', it.pedido_id);
			rec.set('status', it.status);
			rec.set('cancelada', cancelada);
			if (it.data_compra) rec.set('data_compra', u.dataPB(it.data_compra));
			if (it.data_clique) rec.set('data_clique', u.dataPB(it.data_clique));
			rec.set('item_id', it.item_id);
			rec.set('item_nome', it.item_nome);
			rec.set('qtd', it.qtd);
			rec.set('valor', it.valor);
			rec.set('comissao', it.comissao);
			rec.set('sub_id', it.sub_id);
			rec.set('grupo', canalDoSubId(app, it.sub_id));
			let ofertaId = '';
			try {
				ofertaId = app.findFirstRecordByFilter('ofertas', "plataforma = 'shopee' && item_id = {:i}", { i: it.item_id }).id;
			} catch (_) {}
			rec.set('oferta', ofertaId);
			app.save(rec);
			if (nova) {
				novas++;
				if (!cancelada) comissaoNova += it.comissao;
			} else atualizadas++;
		}
		if (!r.temMais || !r.scrollId) break;
		scroll = r.scrollId;
	}
	const mensagem = `${novas} nova(s), ${atualizadas} atualizada(s)`;
	const cfg = u.config(app);
	cfg.set('vendas_ultima', u.dataPB(new Date()));
	cfg.set('vendas_ultima_msg', mensagem);
	app.save(cfg);
	if (novas > 0) {
		require(`${__hooks}/lib/ntfy.js`).enviar(app, 'vendas', `${novas} venda(s) nova(s) 🎉`, `Comissão estimada: ${u.brl(comissaoNova)}`, {
			tags: ['moneybag'],
			caminho: '/relatorios'
		});
	}
	return { novas, atualizadas, comissaoNova, mensagem };
}

module.exports = { sincronizar, canalDoSubId };
