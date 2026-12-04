/// <reference path="../../pb_data/types.d.ts" />

/**
 * Vitrine pública: busca nas lojas cadastradas (Shopee e Mercado Livre),
 * detalhe do produto e o link de compra com a etiqueta de afiliado.
 *
 * É pública (sem login), então tudo aqui tem limite por IP e cache curto:
 * cada busca no ML custa várias chamadas (uma por produto) e a Shopee tem cota.
 */

function util() {
	return require(`${__hooks}/lib/util.js`);
}

/** Limite simples por IP (memória do processo). Estourou: erro 429. */
function limitar(e, chave, max, janelaMs) {
	let ip = '';
	try {
		ip = e.realIP();
	} catch (_) {}
	const k = `vlim:${chave}:${ip || 'x'}`;
	const agora = Date.now();
	let reg = null;
	try {
		reg = JSON.parse($app.store().get(k) || 'null');
	} catch (_) {}
	if (!reg || agora - reg.ini > janelaMs) reg = { ini: agora, n: 0 };
	reg.n++;
	$app.store().set(k, JSON.stringify(reg));
	if (reg.n > max) throw new ApiError(429, 'Muitas buscas seguidas. Espere um minuto e tente de novo.');
}

function doCache(chave, validadeMs) {
	try {
		const c = JSON.parse($app.store().get('vcache:' + chave) || 'null');
		if (c && Date.now() - c.em < validadeMs) return c.v;
	} catch (_) {}
	return null;
}
function guardar(chave, v) {
	// guardado como texto: objetos do JS voltam do store como tipos do Go
	$app.store().set('vcache:' + chave, JSON.stringify({ em: Date.now(), v: v }));
	faxina();
	return v;
}

/** De vez em quando apaga o que venceu (o store fica na memória do servidor). */
function faxina() {
	const st = $app.store();
	const n = Number(st.get('vcache_n') || 0) + 1;
	st.set('vcache_n', n);
	if (n % 200) return;
	try {
		const todos = st.getAll();
		const agora = Date.now();
		for (const k of Object.keys(todos)) {
			if (k.indexOf('vcache:') === 0) {
				const c = JSON.parse(todos[k] || 'null');
				if (!c || agora - c.em > 24 * 3600000) st.remove(k);
			} else if (k.indexOf('vlim:') === 0) {
				const r = JSON.parse(todos[k] || 'null');
				if (!r || agora - r.ini > 3600000) st.remove(k);
			}
		}
	} catch (err) {
		console.log('[vitrine] faxina', String(err));
	}
}

/** Lojas que a vitrine consegue pesquisar agora. */
function lojasAtivas(app) {
	const u = util();
	const cfg = u.config(app);
	const demo = require(`${__hooks}/lib/demo.js`).ativo();
	const lojas = [];
	if (demo || (cfg.getString('shopee_app_id') && u.segredo(app, 'shopee_secret'))) lojas.push('shopee');
	const ml = require(`${__hooks}/lib/plataformas/mercadolivre.js`);
	if (ml.conectado(app) && (demo || cfg.getString('ml_matt_word').trim())) lojas.push('mercadolivre');
	return lojas;
}

const ID_OK = /^[A-Za-z0-9_-]{1,40}$/;

function chave(plataforma, itemId, shopId) {
	return `${plataforma}:${itemId}:${shopId || ''}`;
}

/** Formato público (sem comissão nem dados internos). */
function publico(o, extra) {
	return Object.assign(
		{
			chave: chave(o.plataforma, o.item_id, o.shop_id),
			plataforma: o.plataforma,
			item_id: String(o.item_id),
			shop_id: String(o.shop_id || ''),
			titulo: o.titulo,
			imagem: o.imagem_url || '',
			preco: Number(o.preco) || 0,
			preco_de: Number(o.preco_de) > Number(o.preco) ? Number(o.preco_de) : 0,
			desconto: Number(o.desconto) || 0,
			loja: o.loja || '',
			loja_oficial: !!o.loja_oficial,
			vendas: o.vendas == null ? null : Number(o.vendas),
			avaliacao: o.avaliacao == null ? null : Number(o.avaliacao),
			frete_gratis: !!o.frete_gratis,
			oferta_fim: Number(o.oferta_fim) || 0
		},
		extra || {}
	);
}

function deRegistro(rec) {
	const fim = util().lerData(rec, 'oferta_fim');
	return {
		plataforma: rec.getString('plataforma'),
		item_id: rec.getString('item_id'),
		shop_id: rec.getString('shop_id'),
		titulo: rec.getString('titulo'),
		imagem_url: rec.getString('imagem_url'),
		preco: rec.getFloat('preco'),
		preco_de: rec.getFloat('preco_de'),
		desconto: rec.getFloat('desconto'),
		loja: rec.getString('loja'),
		loja_oficial: rec.getBool('loja_oficial'),
		vendas: rec.getInt('vendas') || null,
		avaliacao: rec.getFloat('avaliacao') || null,
		frete_gratis: false,
		oferta_fim: fim ? fim.getTime() : 0
	};
}

/** Ofertas já cadastradas no painel que batem com a busca (aparecem como "selecionadas"). */
function nossasQueBatem(app, palavras) {
	if (!palavras.length) return [];
	const params = {};
	const conds = palavras.slice(0, 5).map((p, i) => {
		params['w' + i] = p;
		return `titulo ~ {:w${i}}`;
	});
	return app.findRecordsByFilter('ofertas', `status != 'descartada' && preco > 0 && ${conds.join(' && ')}`, '-updated', 12, 0, params);
}

/**
 * Busca nas lojas. Devolve { itens, lojas, erros }.
 * ordem: menor_preco (padrão) | relevancia | maior_desconto | mais_vendidos.
 * A Shopee é consultada por relevância e a lista é reordenada aqui: assim
 * "menor preço" mostra o mais barato entre os produtos que são de fato o que
 * a pessoa buscou (e não capinhas de R$ 1).
 */
function buscar(app, termo, opcoes) {
	opcoes = opcoes || {};
	const q = String(termo || '').replace(/\s+/g, ' ').trim().slice(0, 80);
	if (q.length < 2) throw new BadRequestError('Digite pelo menos 2 letras.');
	const lojas = lojasAtivas(app).filter((l) => !opcoes.loja || l === opcoes.loja);
	const k = 'busca:' + lojas.join(',') + ':' + q.toLowerCase();
	let bruto = doCache(k, 15 * 60000);
	if (!bruto) {
		const reg = require(`${__hooks}/lib/plataformas/index.js`);
		const itens = [];
		const erros = [];
		for (const pid of lojas) {
			try {
				const r = reg.obter(pid).buscarOfertas(app, { palavra: q, ordem: 'relevancia', pagina: 1, limite: pid === 'shopee' ? 40 : 12 });
				r.ofertas.forEach((o, i) => {
					if (Number(o.preco) > 0 && o.titulo) itens.push(publico(o, { rel: i }));
				});
			} catch (err) {
				console.log('[vitrine] busca', pid, String((err && err.message) || err));
				erros.push(pid);
			}
		}
		// as que o dono já selecionou no painel vêm marcadas (e entram mesmo se a loja não trouxe)
		const palavras = q.split(' ').filter((p) => p.length >= 2);
		const vistos = {};
		for (const it of itens) vistos[it.chave] = it;
		// resultados que já são ofertas do painel (mesmo produto) vêm marcados
		const porItem = {};
		for (const it of itens) porItem[it.plataforma + ':' + it.item_id] = it;
		const ids = Object.keys(porItem).slice(0, 80);
		if (ids.length) {
			const params = {};
			const conds = ids.map((k, i) => {
				const [p, item] = k.split(':');
				params['p' + i] = p;
				params['i' + i] = item;
				return `(plataforma = {:p${i}} && item_id = {:i${i}})`;
			});
			for (const rec of app.findRecordsByFilter('ofertas', `status != 'descartada' && (${conds.join(' || ')})`, '', 200, 0, params)) {
				const it = porItem[rec.getString('plataforma') + ':' + rec.getString('item_id')];
				if (it) it.selecionada = true;
			}
		}
		for (const rec of nossasQueBatem(app, palavras)) {
			const d = deRegistro(rec);
			if (opcoes.loja && d.plataforma !== opcoes.loja) continue;
			const ch = chave(d.plataforma, d.item_id, d.shop_id);
			if (vistos[ch]) vistos[ch].selecionada = true;
			else itens.push(publico(d, { rel: 0, selecionada: true }));
		}
		bruto = guardar(k, { itens: itens, erros: erros });
	}
	const itens = bruto.itens.slice();
	const n = (v) => Number(v) || 0;
	const ordens = {
		relevancia: (a, b) => n(b.selecionada) - n(a.selecionada) || a.rel - b.rel,
		maior_desconto: (a, b) => n(b.desconto) - n(a.desconto) || a.preco - b.preco,
		mais_vendidos: (a, b) => n(b.vendas) - n(a.vendas) || a.rel - b.rel,
		menor_preco: (a, b) => a.preco - b.preco
	};
	itens.sort(ordens[opcoes.ordem] || ordens.menor_preco);
	// "melhor preço": o mais barato de verdade entre os resultados mais relevantes
	let melhor = null;
	for (const it of itens) if (it.rel < 15 && (!melhor || it.preco < melhor.preco)) melhor = it;
	return {
		termo: q,
		lojas: lojas,
		erros: bruto.erros,
		melhor: melhor ? melhor.chave : '',
		itens: itens.map((it) => Object.assign({}, it, { rel: undefined }))
	};
}

/** Oferta cadastrada no painel para este produto (para histórico de preço e link rastreado). */
function registroDe(app, plataforma, itemId) {
	try {
		const r = app.findFirstRecordByFilter('ofertas', 'plataforma = {:p} && item_id = {:i}', { p: plataforma, i: itemId });
		return r.getString('status') === 'descartada' ? null : r;
	} catch (_) {
		return null;
	}
}

/** Produto ao vivo na loja (cache de 10 min). null = saiu da loja/do programa. */
function aoVivo(app, plataforma, itemId, shopId) {
	const k = 'prod:' + chave(plataforma, itemId, shopId);
	const c = doCache(k, 10 * 60000);
	if (c) return c.d;
	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(plataforma);
	const d = plat.produtoOuNulo(app, itemId, shopId);
	guardar(k, { d: d });
	return d;
}

function validar(plataforma, itemId, shopId) {
	if (plataforma !== 'shopee' && plataforma !== 'mercadolivre') throw new BadRequestError('Loja inválida.');
	if (!ID_OK.test(String(itemId)) || (shopId && !ID_OK.test(String(shopId)))) throw new BadRequestError('Produto inválido.');
}

/** Detalhe: dados do produto + histórico de preço (quando a oferta é acompanhada no painel). */
function produto(app, plataforma, itemId, shopId) {
	validar(plataforma, itemId, shopId);
	if (lojasAtivas(app).indexOf(plataforma) < 0) throw new NotFoundError('Loja indisponível na vitrine.');
	const u = util();
	const rec = registroDe(app, plataforma, itemId);
	let d = null;
	try {
		d = aoVivo(app, plataforma, itemId, shopId || (rec ? rec.getString('shop_id') : ''));
	} catch (err) {
		console.log('[vitrine] produto', String((err && err.message) || err));
		if (!rec) throw new BadRequestError('A loja não respondeu agora. Tente de novo em instantes.');
	}
	if (!d && !rec) throw new NotFoundError('Este produto não está mais disponível.');
	const base = d || deRegistro(rec);
	const historico = [];
	let menor30 = 0;
	if (rec) {
		for (const h of app.findRecordsByFilter('precos', 'oferta = {:o} && created >= {:d}', 'created', 400, 0, { o: rec.id, d: u.dataPB(Date.now() - 90 * 86400000) })) {
			historico.push({ em: h.getString('created'), preco: h.getFloat('preco') });
		}
		menor30 = rec.getFloat('menor_preco_30d');
	}
	if (d && historico.length && Math.abs(historico[historico.length - 1].preco - d.preco) >= 0.01) {
		historico.push({ em: new Date().toISOString(), preco: d.preco }); // o preço de agora fecha a linha
	}
	if (d && menor30 > 0 && d.preco < menor30) menor30 = d.preco;
	let categoria = null;
	if (rec && rec.getString('categoria')) {
		try {
			const c = app.findRecordById('categorias', rec.getString('categoria'));
			categoria = { nome: c.getString('nome'), cor: c.getString('cor') };
		} catch (_) {}
	}
	return publico(base, {
		disponivel: !!d,
		selecionada: !!rec,
		categoria: categoria,
		historico: historico,
		menor_30d: menor30,
		url: urlCompra(app, plataforma, base.item_id, base.shop_id, rec)
	});
}

/** Link "comprar": oferta do painel usa o link curto rastreado; as demais, o redirecionamento da vitrine. */
function urlCompra(app, plataforma, itemId, shopId, rec) {
	if (rec) {
		try {
			return require(`${__hooks}/lib/fila.js`).linkCurto(app, rec, null).url;
		} catch (_) {}
	}
	return `/api/app/vitrine/ir?p=${encodeURIComponent(plataforma)}&i=${encodeURIComponent(itemId)}&s=${encodeURIComponent(shopId || '')}`;
}

/** Destino com a etiqueta de afiliado (cache de 24 h por produto). Sub ID "vitrine" na Shopee. */
function linkAfiliado(app, plataforma, itemId, shopId) {
	validar(plataforma, itemId, shopId);
	if (lojasAtivas(app).indexOf(plataforma) < 0) throw new NotFoundError('Loja indisponível na vitrine.');
	const k = 'ir:' + chave(plataforma, itemId, shopId);
	const c = doCache(k, 24 * 3600000);
	if (c) return c;
	const rec = registroDe(app, plataforma, itemId);
	if (rec) {
		try {
			return guardar(k, require(`${__hooks}/lib/fila.js`).linkCurto(app, rec, null).url);
		} catch (_) {}
	}
	const d = aoVivo(app, plataforma, itemId, shopId);
	if (!d) throw new NotFoundError('Este produto não está mais disponível.');
	const origem = d.link_produto || d.link_oferta;
	if (!origem) throw new NotFoundError('Produto sem link na loja.');
	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(plataforma);
	const destino = plat.gerarLinkAfiliado(app, origem, ['vitrine']);
	// só redireciona para a própria loja (nada de redirecionamento aberto)
	if (require(`${__hooks}/lib/plataformas/index.js`).detectar(destino) !== plataforma) throw new BadRequestError('Link inesperado da loja.');
	return guardar(k, destino);
}

module.exports = { limitar, lojasAtivas, buscar, produto, linkAfiliado, aoVivo, validar };
