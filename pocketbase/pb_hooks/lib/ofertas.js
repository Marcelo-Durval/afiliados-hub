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

const CAMPOS_PRECO = ['titulo', 'imagem_url', 'preco', 'preco_de', 'desconto', 'comissao_taxa', 'comissao_valor', 'vendas', 'avaliacao', 'loja', 'link_produto', 'link_oferta', 'shop_id'];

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
	app.save(rec);
	try {
		require(`${__hooks}/lib/precos.js`).registrar(app, rec, rec.getFloat('preco'), precoVelho, nova);
	} catch (err) {
		console.log('[precos] não registrou', err);
	}
	return { rec: rec, nova: nova };
}

/** Grava uma lista vinda da busca aplicando os filtros mínimos. */
function gravarBusca(app, lista, filtros, extra) {
	const descMin = Number(filtros.descontoMin || 0);
	const comMin = Number(filtros.comissaoMin || 0);
	let novas = 0;
	let atualizadas = 0;
	let ignoradas = 0;
	const ids = [];
	for (const o of lista) {
		if (Number(o.desconto || 0) < descMin || Number(o.comissao_taxa || 0) < comMin) {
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

module.exports = { semAcento, categoriaAutomatica, gravar, gravarBusca };
