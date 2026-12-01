/// <reference path="../../pb_data/types.d.ts" />

/**
 * Gravação de ofertas vindas das plataformas (busca automática, busca manual
 * ou link colado) e categorização automática por palavras-chave.
 */

function semAcento(s) {
	return String(s || '')
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '');
}

/** Primeira categoria cuja lista de palavras aparece no título. */
function categoriaAutomatica(app, titulo) {
	const t = semAcento(titulo);
	if (!t) return '';
	const cats = app.findRecordsByFilter('categorias', 'ativa = true', 'nome', 200, 0);
	for (const c of cats) {
		const palavras = semAcento(c.getString('palavras'))
			.split(/[,\n]/)
			.map((p) => p.trim())
			.filter((p) => p.length >= 3);
		for (const p of palavras) {
			if (t.indexOf(p) >= 0) return c.id;
		}
	}
	return '';
}

const CAMPOS_PRECO = ['loja_oficial', 'titulo', 'imagem_url', 'preco', 'preco_de', 'desconto', 'comissao_taxa', 'comissao_valor', 'vendas', 'avaliacao', 'loja', 'link_produto', 'link_oferta', 'shop_id'];

/**
 * Cria ou atualiza a oferta (chave: plataforma + item_id).
 * Na atualização só mexe em preço/dados da plataforma — texto, cupom,
 * categoria e status escolhidos pela equipe são preservados.
 * Devolve { rec, nova }.
 */
function gravar(app, dados, extra) {
	extra = extra || {};
	let rec = null;
	try {
		rec = app.findFirstRecordByFilter('ofertas', 'plataforma = {:p} && item_id = {:i}', { p: dados.plataforma, i: dados.item_id });
	} catch (_) {}
	const nova = !rec;
	if (nova) {
		rec = new Record(app.findCollectionByNameOrId('ofertas'));
		rec.set('plataforma', dados.plataforma);
		rec.set('item_id', dados.item_id);
		rec.set('status', extra.status || 'nova');
		rec.set('origem', extra.origem || 'busca');
		rec.set('palavra_chave', extra.palavra || '');
		rec.set('criado_por', extra.usuario || '');
		rec.set('categoria', categoriaAutomatica(app, dados.titulo));
	}
	const precoVelho = nova ? 0 : rec.getFloat('preco');
	for (const c of CAMPOS_PRECO) {
		if (dados[c] !== undefined && dados[c] !== null) rec.set(c, dados[c]);
	}
	if (dados.oferta_fim) rec.set('oferta_fim', new Date(dados.oferta_fim).toISOString().replace('T', ' '));
	app.save(rec);
	try {
		require(`${__hooks}/lib/precos.js`).registrar(app, rec, rec.getFloat('preco'), precoVelho, nova);
	} catch (err) {
		console.log('[precos] não registrou', err);
	}
	rec.set('score', calcularScore(rec));
	app.save(rec);
	return { rec: rec, nova: nova };
}

/**
 * Nota de 0 a 100 para ordenar "as melhores do dia":
 * desconto (30) + comissão em R$ (25) + vendas (20) + avaliação (10) + queda de preço (10) + loja oficial (5).
 */
function calcularScore(o) {
	const lim = (v, max) => Math.max(0, Math.min(Number(v || 0), max)) / max;
	const desconto = lim(o.getFloat('desconto'), 70) * 30;
	const comissao = lim(o.getFloat('comissao_valor'), 30) * 25;
	const vendas = Math.min(1, Math.log10(o.getFloat('vendas') + 1) / 4) * 20;
	const aval = o.getFloat('avaliacao') >= 4 ? lim(o.getFloat('avaliacao') - 4, 1) * 10 : 0;
	const queda = lim(o.getFloat('queda_pct'), 30) * 10;
	const oficial = o.getBool('loja_oficial') ? 5 : 0;
	return Math.round(desconto + comissao + vendas + aval + queda + oficial);
}

function listaDe(txt) {
	return semAcento(txt)
		.split(/[,\n]/)
		.map((p) => p.trim())
		.filter((p) => p.length >= 2);
}

/** Por que uma oferta foi barrada pelos filtros de qualidade ('' = passou). */
function barrada(o, f) {
	if (Number(o.desconto || 0) < Number(f.descontoMin || 0)) return 'desconto';
	if (Number(o.comissao_taxa || 0) < Number(f.comissaoMin || 0)) return 'comissao';
	if (Number(f.avaliacaoMin || 0) > 0 && Number(o.avaliacao || 0) < Number(f.avaliacaoMin)) return 'avaliacao';
	if (Number(f.vendasMin || 0) > 0 && Number(o.vendas || 0) < Number(f.vendasMin)) return 'vendas';
	if (f.soOficiais && !o.loja_oficial) return 'oficial';
	const loja = semAcento(o.loja);
	if ((f.lojasBloqueadas || []).some((b) => loja.indexOf(b) >= 0)) return 'loja';
	const titulo = semAcento(o.titulo);
	if ((f.palavrasBloqueadas || []).some((b) => titulo.indexOf(b) >= 0)) return 'palavra';
	return '';
}

/** Filtros de qualidade da configuração (+ os mínimos informados na busca). */
function filtrosDaConfig(cfg, extra) {
	extra = extra || {};
	return {
		descontoMin: extra.descontoMin != null ? extra.descontoMin : cfg.getFloat('busca_desconto_min'),
		comissaoMin: extra.comissaoMin != null ? extra.comissaoMin : cfg.getFloat('busca_comissao_min'),
		avaliacaoMin: cfg.getFloat('busca_avaliacao_min'),
		vendasMin: cfg.getFloat('busca_vendas_min'),
		soOficiais: cfg.getBool('busca_so_oficiais'),
		lojasBloqueadas: listaDe(cfg.getString('bloqueio_lojas')),
		palavrasBloqueadas: listaDe(cfg.getString('bloqueio_palavras'))
	};
}

/** Grava uma lista vinda da busca aplicando os filtros mínimos. */
function gravarBusca(app, lista, filtros, extra) {
	let novas = 0;
	let atualizadas = 0;
	let ignoradas = 0;
	const ids = [];
	for (const o of lista) {
		if (barrada(o, filtros)) {
			ignoradas++;
			continue;
		}
		try {
			const r = gravar(app, o, extra);
			ids.push(r.rec.id);
			if (r.nova) novas++;
			else atualizadas++;
		} catch (err) {
			console.log('[ofertas] não gravou', o.item_id, err);
			ignoradas++;
		}
	}
	return { novas, atualizadas, ignoradas, ids };
}

module.exports = { semAcento, categoriaAutomatica, gravar, gravarBusca, calcularScore, barrada, filtrosDaConfig };
