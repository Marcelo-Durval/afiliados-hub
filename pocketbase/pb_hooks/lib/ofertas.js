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

/**
 * Categoria automática: primeiro pelas categorias da Shopee que a categoria já
 * "aprendeu" (da mais específica para a mais geral), depois pelas palavras do título.
 */
function categoriaAutomatica(app, titulo, shopeeCats) {
	const r = pontuarCategorias(app, titulo, shopeeCats);
	return r.length && r[0].pontos > 0 ? r[0].id : '';
}

/**
 * Pontua cada categoria em vez de parar na primeira que "bate":
 *  - palavras da categoria no título (palavra que está em várias
 *    categorias vale menos; expressão de 2+ palavras vale mais);
 *  - categoria da Shopee aprendida (vale pouco: um clique errado
 *    no aprendizado não manda mais tudo para o canal errado);
 *  - o que a equipe já aprovou: das ofertas aprovadas com a mesma
 *    categoria da Shopee, quantas foram para cada categoria.
 * Devolve [{ id, nome, pontos, motivos }] do maior para o menor.
 */
function pontuarCategorias(app, titulo, shopeeCats) {
	const cats = app.findRecordsByFilter('categorias', 'ativa = true', 'nome', 200, 0);
	const sc = (Array.isArray(shopeeCats) ? shopeeCats : []).map(String).filter((x) => x && x !== '0');
	const t = semAcento(titulo);
	const listas = cats.map((c) =>
		semAcento(c.getString('palavras'))
			.split(/[,\n]/)
			.map((p) => p.trim())
			.filter((p) => p.length >= 3)
	);
	const emQuantas = {};
	for (const l of listas) for (const p of l.filter((p, i) => l.indexOf(p) === i)) emQuantas[p] = (emQuantas[p] || 0) + 1;

	// votos: ofertas aprovadas com a mesma categoria (folha) da Shopee
	const votos = {};
	let totalVotos = 0;
	if (sc.length) {
		try {
			const aprovadas = app.findRecordsByFilter('ofertas', "status = 'aprovada' && categoria != '' && shopee_cats ~ {:f}", '-updated', 200, 0, { f: '"' + sc[sc.length - 1] + '"' });
			for (const o of aprovadas) {
				const k = o.getString('categoria');
				votos[k] = (votos[k] || 0) + 1;
				totalVotos++;
			}
		} catch (_) {}
	}

	const res = cats.map((c, ci) => {
		let pontos = 0;
		const motivos = [];
		if (t) {
			for (const p of listas[ci]) {
				if (temPalavra(t, p)) {
					pontos += (1 + 0.5 * (p.split(' ').length - 1)) / (emQuantas[p] || 1);
					motivos.push(p);
				}
			}
		}
		let aprendidas = [];
		try {
			aprendidas = JSON.parse(c.getString('shopee_cats') || '[]');
		} catch (_) {}
		aprendidas = Array.isArray(aprendidas) ? aprendidas.map(String) : [];
		for (let i = 0; i < sc.length; i++) {
			if (aprendidas.indexOf(sc[i]) >= 0) {
				pontos += i === sc.length - 1 ? 0.5 : 0.25;
				motivos.push('categoria da Shopee aprendida');
			}
		}
		if (totalVotos >= 2 && votos[c.id]) {
			pontos += (2 * votos[c.id]) / totalVotos;
			motivos.push(votos[c.id] + ' de ' + totalVotos + ' aprovadas parecidas');
		}
		return { id: c.id, nome: c.getString('nome'), pontos: Math.round(pontos * 100) / 100, motivos };
	});
	res.sort((a, b) => b.pontos - a.pontos);
	return res;
}

/**
 * A palavra (ou expressão) aparece inteira no título? Aceita o plural
 * ("monitor" acha "monitores"), mas não pedaço de outra palavra
 * ("cristo" não acha "cristal", "missa" não acha "transmissão").
 */
function temPalavra(texto, palavra) {
	const p = String(palavra || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	if (!p) return false;
	return new RegExp('(^|[^a-z0-9])' + p + '(s|es)?(?=$|[^a-z0-9])').test(texto);
}

const CAMPOS_PRECO = ['frete_gratis', 'shopee_cats', 'loja_oficial', 'titulo', 'imagem_url', 'preco', 'preco_de', 'desconto', 'comissao_taxa', 'comissao_valor', 'vendas', 'avaliacao', 'loja', 'link_produto', 'link_oferta', 'shop_id'];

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
		rec.set('categoria', extra.categoria || categoriaAutomatica(app, dados.titulo, dados.shopee_cats));
	}
	const precoVelho = nova ? 0 : rec.getFloat('preco');
	for (const c of CAMPOS_PRECO) {
		if (dados[c] !== undefined && dados[c] !== null) rec.set(c, dados[c]);
	}
	// 01/01/3000 = "sem prazo" na Shopee: não é fim de promoção
	// digitada à mão (sem a API da loja) ou lida da loja
	rec.set('manual', !!extra.manual);
	if (dados.oferta_fim && new Date(dados.oferta_fim).getUTCFullYear() < 2900) rec.set('oferta_fim', new Date(dados.oferta_fim).toISOString().replace('T', ' '));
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
	// loja que não informa comissão nem vendas: a nota sai do que informa
	// (desconto 30 + queda 10 + oficial/vendido pela loja 5 + frete grátis 5 = 50), em escala de 0 a 100
	if (!require(`${__hooks}/lib/plataformas/index.js`).tem(o.getString('plataforma'), 'comissao')) {
		return Math.round(((desconto + queda + oficial + (o.getBool('frete_gratis') ? 5 : 0)) / 50) * 100);
	}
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
	// null = a plataforma não informa (ex.: Mercado Livre não dá comissão, vendas nem nota): não barra
	if (o.comissao_taxa != null && Number(o.comissao_taxa || 0) < Number(f.comissaoMin || 0)) return 'comissao';
	if (o.avaliacao != null && Number(f.avaliacaoMin || 0) > 0 && Number(o.avaliacao || 0) < Number(f.avaliacaoMin)) return 'avaliacao';
	if (o.vendas != null && Number(f.vendasMin || 0) > 0 && Number(o.vendas || 0) < Number(f.vendasMin)) return 'vendas';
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
		palavrasBloqueadas: listaDe(cfg.getString('bloqueio_palavras')),
		soCategorias: cfg.getBool('busca_so_categorias')
	};
}

/** Grava uma lista vinda da busca aplicando os filtros mínimos. */
function gravarBusca(app, lista, filtros, extra) {
	extra = extra || {};
	let novas = 0;
	let atualizadas = 0;
	let ignoradas = 0;
	const motivos = {};
	const ids = [];
	const ignorar = (m) => {
		ignoradas++;
		motivos[m] = (motivos[m] || 0) + 1;
	};
	for (const o of lista) {
		const motivo = barrada(o, filtros);
		if (motivo) {
			ignorar(motivo);
			continue;
		}
		if (filtros.soCategorias && !extra.categoria) {
			let existe = false;
			try {
				existe = !!app.findFirstRecordByFilter('ofertas', 'plataforma = {:p} && item_id = {:i}', { p: o.plataforma, i: o.item_id });
			} catch (_) {}
			if (!existe && !categoriaAutomatica(app, o.titulo, o.shopee_cats)) {
				ignorar('categoria');
				continue;
			}
		}
		try {
			const r = gravar(app, o, extra);
			ids.push(r.rec.id);
			if (r.nova) novas++;
			else atualizadas++;
		} catch (err) {
			console.log('[ofertas] não gravou', o.item_id, err);
			ignorar('erro');
		}
	}
	return { novas, atualizadas, ignoradas, motivos, ids };
}

/** Texto amigável dos motivos de descarte da busca. */
function resumoMotivos(motivos) {
	const nomes = { desconto: 'desconto baixo', comissao: 'comissão baixa', avaliacao: 'nota baixa', vendas: 'poucas vendas', oficial: 'não é loja oficial', loja: 'loja bloqueada', palavra: 'palavra bloqueada', categoria: 'fora das categorias', erro: 'erro ao gravar' };
	return Object.keys(motivos || {})
		.sort((a, b) => motivos[b] - motivos[a])
		.map((k) => `${motivos[k]} ${nomes[k] || k}`)
		.join(', ');
}

/**
 * Aprende: as categorias da Shopee `alvos` passam a cair em `catId`
 * (e deixam de cair em qualquer outra categoria do app).
 */
function aprenderCategorias(app, catId, alvos) {
	const novos = {};
	for (const a of alvos) if (a) novos[String(a)] = true;
	if (!catId || !Object.keys(novos).length) return;
	for (const c of app.findRecordsByFilter('categorias', '', '', 200, 0)) {
		let lista = [];
		try {
			lista = JSON.parse(c.getString('shopee_cats') || '[]').map(String);
		} catch (_) {}
		const antes = lista.length;
		let mudou = false;
		if (c.id === catId) {
			for (const a in novos) if (lista.indexOf(a) < 0) lista.push(a);
			mudou = lista.length !== antes;
		} else {
			lista = lista.filter((x) => !novos[x]);
			mudou = lista.length !== antes;
		}
		if (mudou) {
			c.set('shopee_cats', lista);
			app.save(c);
		}
	}
}

/** Categoria mais específica da Shopee gravada na oferta ('' se não tiver). */
function catShopeeDe(rec) {
	try {
		const sc = JSON.parse(rec.getString('shopee_cats') || '[]');
		return Array.isArray(sc) && sc.length ? String(sc[sc.length - 1]) : '';
	} catch (_) {
		return '';
	}
}

module.exports = { pontuarCategorias, temPalavra, aprenderCategorias, catShopeeDe, resumoMotivos, semAcento, categoriaAutomatica, gravar, gravarBusca, calcularScore, barrada, filtrosDaConfig };
