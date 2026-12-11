/// <reference path="../../pb_data/types.d.ts" />

/**
 * Oferta por link SEM a API da loja: a equipe cola o link (o do app ou o
 * gerado no portal de afiliados), o sistema reconhece a loja e o produto, tenta
 * ler os dados públicos da página (título, foto, preço — quando a loja mostra
 * a página sem pedir login) e a pessoa confere/completa o resto à mão.
 *
 * A página é lida com uma única requisição, identificada, sem fingir ser um
 * navegador: se a loja pedir login ou captcha, simplesmente não vem nada e os
 * campos ficam para preencher.
 */

const ENCURTADOS = /^https?:\/\/([a-z0-9-]+\.)*(meli\.la|amzn\.to|a\.co|s\.shopee\.com\.br|shope\.ee|shp\.ee)\//i;

function reg() {
	return require(`${__hooks}/lib/plataformas/index.js`);
}

function num(v) {
	if (v === null || v === undefined || v === '') return 0;
	if (typeof v === 'number') return isFinite(v) ? v : 0;
	let s = String(v).replace(/[^\d.,]/g, '');
	// 1.234,56 → 1234.56 ; 1234.56 fica
	if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
	const n = parseFloat(s);
	return isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/** O link colado já é um link de afiliado (o encurtado do portal ou com a etiqueta/tag)? */
function ehLinkDeAfiliado(plataforma, url) {
	const s = String(url || '').trim();
	if (ENCURTADOS.test(s)) return true;
	if (/^https?:\/\/([a-z0-9-]+\.)*mercadoli[bv]re\.com(\.br)?\/sec\//i.test(s)) return true;
	if (plataforma === 'mercadolivre') return /[?&]matt_word=/i.test(s);
	if (plataforma === 'amazon') return /[?&]tag=/i.test(s);
	if (plataforma === 'shopee') return /[?&](mmp_pid|utm_source)=an_/i.test(s);
	return false;
}

/** A conta consegue gerar o link de afiliado desta loja sozinha (etiqueta/tag/API)? */
function geraLinkSozinha(app, plataforma) {
	const cfg = require(`${__hooks}/lib/util.js`).config(app);
	if (plataforma === 'mercadolivre') return !!cfg.getString('ml_matt_word').trim();
	if (plataforma === 'amazon') return !!cfg.getString('amazon_tag').trim();
	return reg().podeLer(app, plataforma);
}

function idDoLink(url) {
	return 'link-' + $security.md5(String(url || '').trim()).slice(0, 12);
}

/** Loja + produto a partir do link: { item_id, shop_id, link_produto }. Segue links curtos. */
function identificar(app, plataforma, url) {
	url = String(url || '').trim();
	const p = reg().obter(plataforma);
	let item = '';
	let shop = '';
	let destino = url;
	if (plataforma === 'shopee') {
		const ids = p.extrairIds(url) || p.resolverEncurtado(url);
		if (ids) {
			item = String(ids.itemId);
			shop = String(ids.shopId || '');
		}
	} else if (plataforma === 'mercadolivre') {
		let ids = p.extrairIds(url);
		if (!ids) {
			const r = p.resolverEncurtado(url);
			ids = r.ids;
			// link curto: guarda o endereço limpo do produto (o do redirecionamento pode ser a tela de login)
			if (ids) destino = ids.tipo === 'produto' ? `https://www.mercadolivre.com.br/p/${ids.id}` : `https://produto.mercadolivre.com.br/${ids.id.replace(/^MLB/, 'MLB-')}`;
		}
		if (ids) item = ids.id;
	} else if (plataforma === 'amazon') {
		item = p.extrairAsin(url);
		if (!item && ENCURTADOS.test(url)) {
			item = p.resolverEncurtado(url);
			if (item) destino = `https://www.amazon.com.br/dp/${item}`;
		}
	}
	return { item_id: item || idDoLink(url), shop_id: shop, link_produto: destino, reconhecido: !!item };
}

// ------------------------------------------------------------------ página pública

function metas(html) {
	const m = {};
	const re = /<meta\s+[^>]*>/gi;
	let t;
	while ((t = re.exec(html))) {
		const tag = t[0];
		const chave = /(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag);
		const valor = /content\s*=\s*["']([^"']*)["']/i.exec(tag);
		if (chave && valor && m[chave[1].toLowerCase()] === undefined) m[chave[1].toLowerCase()] = valor[1];
	}
	return m;
}

function desescapar(s) {
	return String(s || '')
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
		.replace(/&amp;/g, '&')
		.trim();
}

/** Produto do JSON-LD (schema.org/Product), se a página tiver. */
function produtoJsonLd(html) {
	const re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
	let t;
	const achar = (o) => {
		if (!o || typeof o !== 'object') return null;
		if (Array.isArray(o)) {
			for (const x of o) {
				const r = achar(x);
				if (r) return r;
			}
			return null;
		}
		const tipo = [].concat(o['@type'] || []).join(' ');
		if (/Product/i.test(tipo)) return o;
		return achar(o['@graph']);
	};
	while ((t = re.exec(html))) {
		try {
			const p = achar(JSON.parse(t[1]));
			if (p) return p;
		} catch (_) {}
	}
	return null;
}

/** Sem nome de loja no fim do título ("… | Mercado Livre", "… : Amazon.com.br"). */
function limparTitulo(t) {
	return desescapar(t)
		.replace(/\s*[|:\-–]\s*(Mercado Livre|MercadoLivre|Amazon\.com\.br.*|Amazon|Shopee Brasil|Shopee)\s*$/i, '')
		.replace(/^Amazon\.com\.br\s*:\s*/i, '')
		.trim();
}

/**
 * Lê título/foto/preço que a página do produto mostra publicamente.
 * Uma requisição só; se a loja pedir login/captcha, devolve {}.
 */
function lerPagina(url) {
	if (require(`${__hooks}/lib/demo.js`).ativo()) return {};
	let html = '';
	try {
		html = toString(
			$os
				.cmd('curl', '-sL', '--max-time', '8', '--max-redirs', '6', '--max-filesize', '4000000', '-A', 'Mozilla/5.0 (compatible; AfiliadosHub/1.0; link preview)', '-H', 'Accept-Language: pt-BR,pt;q=0.9', url)
				.output()
		);
	} catch (_) {
		return {};
	}
	if (!html || /acesse sua conta|account-verification|captcha|robot check|n[aã]o (é|sou) um rob[oô]/i.test(html.slice(0, 20000))) return {};
	const m = metas(html);
	const ld = produtoJsonLd(html) || {};
	const oferta = [].concat(ld.offers || [])[0] || {};
	const imagemLd = [].concat(ld.image || [])[0];
	let titulo = limparTitulo(ld.name || m['og:title'] || m['twitter:title'] || '');
	if (/^(mercado livre|amazon(\.com\.br)?|shopee)$/i.test(titulo)) titulo = '';
	const preco = num(oferta.price || oferta.lowPrice || m['product:price:amount'] || m['og:price:amount'] || m['price']);
	const precoDe = num(oferta.highPrice || m['product:original_price:amount']);
	let imagem = String((imagemLd && (imagemLd.url || imagemLd)) || m['og:image'] || m['twitter:image'] || '');
	imagem = desescapar(imagem).replace(/^\/\//, 'https://').replace(/^http:/, 'https:');
	if (!/^https:\/\//.test(imagem)) imagem = '';
	return { titulo: titulo.slice(0, 300), imagem_url: imagem, preco: preco, preco_de: precoDe > preco ? precoDe : 0 };
}

// ------------------------------------------------------------------ fluxo

/** O que já se sabe do produto, para o formulário. */
function sugestao(app, plataforma, url, dica) {
	const ident = identificar(app, plataforma, url);
	let existente = null;
	try {
		existente = app.findFirstRecordByFilter('ofertas', 'plataforma = {:p} && item_id = {:i}', { p: plataforma, i: ident.item_id });
	} catch (_) {}
	const pagina = lerPagina(ident.link_produto || url);
	const afiliado = ehLinkDeAfiliado(plataforma, url);
	const ex = (c) => (existente ? existente.get(c) : null);
	const r = {
		precisa_dados: true,
		plataforma: plataforma,
		loja_nome: reg().nome(plataforma),
		item_id: ident.reconhecido ? ident.item_id : '',
		existente: existente ? existente.id : '',
		titulo: pagina.titulo || ex('titulo') || String(dica || '').trim().slice(0, 300),
		imagem_url: pagina.imagem_url || ex('imagem_url') || '',
		preco: pagina.preco || ex('preco') || 0,
		preco_de: pagina.preco_de || ex('preco_de') || 0,
		parcelas: ex('parcelas') || 0,
		parcela_sem_juros: !!ex('parcela_sem_juros'),
		cupom: ex('cupom') || '',
		loja: ex('loja') || '',
		lidos: Object.keys(pagina).filter((k) => pagina[k]),
		link_afiliado: afiliado,
		aviso: ''
	};
	if (!afiliado && !geraLinkSozinha(app, plataforma)) {
		const onde = plataforma === 'mercadolivre' ? 'gere o link no portal de afiliados do Mercado Livre (meli.la/…)' : plataforma === 'amazon' ? 'gere o link no SiteStripe da Amazon (amzn.to/…)' : 'gere o link de afiliado no app da loja';
		r.aviso = `Este link não tem a sua etiqueta de afiliado: ${onde} e cole esse, ou configure a etiqueta em Configurações.`;
	}
	return r;
}

/** Monta a oferta com os dados digitados. */
function montar(app, plataforma, url, m) {
	m = m || {};
	const titulo = String(m.titulo || '').trim();
	const preco = num(m.preco);
	if (!titulo) throw new BadRequestError('Escreva o nome do produto.');
	if (!(preco > 0)) throw new BadRequestError('Informe o preço do produto.');
	const ident = identificar(app, plataforma, url);
	const de = num(m.preco_de) > preco ? num(m.preco_de) : 0;
	let imagem = String(m.imagem_url || '').trim();
	if (imagem && !/^https?:\/\/\S+$/i.test(imagem)) throw new BadRequestError('O link da foto não parece um endereço de imagem (precisa começar com https://).');
	const afiliado = ehLinkDeAfiliado(plataforma, url);
	if (!afiliado && !geraLinkSozinha(app, plataforma)) {
		throw new BadRequestError(`Este link não tem a sua etiqueta de afiliado ${reg().de(plataforma)}. Cole o link gerado no portal de afiliados (ou configure a etiqueta em Configurações).`);
	}
	return {
		plataforma: plataforma,
		item_id: ident.item_id,
		shop_id: ident.shop_id,
		titulo: titulo.slice(0, 300),
		imagem_url: imagem,
		preco: preco,
		preco_de: de,
		desconto: de > 0 ? Math.round((1 - preco / de) * 1000) / 10 : 0,
		comissao_taxa: null,
		comissao_valor: null,
		vendas: null,
		avaliacao: null,
		loja: String(m.loja || '').trim().slice(0, 120),
		loja_oficial: !!m.loja_oficial,
		frete_gratis: !!m.frete_gratis,
		link_produto: ident.link_produto || url,
		// o link colado já é de afiliado: é ele que vai no post
		link_oferta: afiliado ? url : '',
		shopee_cats: []
	};
}

/** Grava a oferta digitada; guarda parcelas/cupom e acerta links já gerados. */
function gravarManual(app, plataforma, url, m, usuario) {
	const dados = montar(app, plataforma, url, m);
	const r = require(`${__hooks}/lib/ofertas.js`).gravar(app, dados, { origem: 'link', usuario: usuario, status: 'nova', manual: true });
	const rec = r.rec;
	if (m.parcelas !== undefined) rec.set('parcelas', Math.max(0, Math.min(24, Math.floor(num(m.parcelas)))));
	if (m.parcela_sem_juros !== undefined) rec.set('parcela_sem_juros', !!m.parcela_sem_juros);
	if (m.cupom !== undefined) rec.set('cupom', String(m.cupom || '').trim().slice(0, 100));
	app.save(rec);
	// links curtos já criados para esta oferta passam a levar ao link novo
	const destino = dados.link_oferta;
	if (destino) {
		app.db().newQuery('UPDATE links SET destino = {:d} WHERE oferta = {:o}').bind({ d: destino, o: rec.id }).execute();
	}
	return r;
}

module.exports = { num, ehLinkDeAfiliado, geraLinkSozinha, identificar, lerPagina, metas, produtoJsonLd, limparTitulo, sugestao, montar, gravarManual };
