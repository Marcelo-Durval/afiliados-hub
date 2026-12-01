/// <reference path="../../../pb_data/types.d.ts" />

/**
 * Shopee — Affiliate Open API (GraphQL), endpoint do Brasil.
 *
 * Credenciais: App ID + Secret, liberados no painel de afiliados da Shopee
 * (Open API). Assinatura de cada chamada:
 *   Authorization: SHA256 Credential=<appId>, Timestamp=<unix s>, Signature=<sha256(appId+timestamp+payload+secret)>
 * onde payload é exatamente o corpo JSON enviado.
 *
 * Usado aqui:
 * - productOfferV2: busca de ofertas (palavra-chave, ordenação) e consulta de um item (itemId+shopId);
 * - generateShortLink: link curto de afiliado, com subIds para saber de qual grupo veio a venda.
 */

const ENDPOINT = $os.getenv('SHOPEE_API_URL') || 'https://open-api.affiliate.shopee.com.br/graphql';

// sortType da productOfferV2
const ORDEM = { relevancia: 1, mais_vendidos: 2, maior_comissao: 5, menor_preco: 4 };

const CAMPOS_OFERTA = `itemId productName shopId shopName imageUrl productLink offerLink
	priceMin priceMax priceDiscountRate commissionRate commission sales ratingStar`;
// campos extras (loja oficial, fim da promoção): se a API recusar, o sistema
// lembra e passa a buscar só os campos básicos — a busca nunca para por causa deles
const CAMPOS_EXTRA = 'shopType periodEndTime';

function camposOferta() {
	let semExtra = false;
	try {
		semExtra = !!$app.store().get('shopee_sem_extra');
	} catch (_) {}
	return semExtra ? CAMPOS_OFERTA : `${CAMPOS_OFERTA} ${CAMPOS_EXTRA}`;
}

/** Roda a consulta; se o erro for de campo extra desconhecido, repete sem eles. */
function consultarOfertas(app, montar) {
	try {
		return graphql(app, montar(camposOferta()));
	} catch (err) {
		const msg = String((err && err.message) || err);
		if (/shopType|periodEndTime|Cannot query field|unknown field/i.test(msg) && camposOferta() !== CAMPOS_OFERTA) {
			try {
				$app.store().set('shopee_sem_extra', true);
			} catch (_) {}
			console.log('[shopee] campos extras recusados, seguindo sem eles:', msg);
			return graphql(app, montar(CAMPOS_OFERTA));
		}
		throw err;
	}
}

function credenciais(app) {
	const util = require(`${__hooks}/lib/util.js`);
	const appId = util.config(app).getString('shopee_app_id').trim();
	const secret = util.segredo(app, 'shopee_secret').trim();
	if (!appId || !secret) {
		throw new BadRequestError('Configure o App ID e o Secret da Shopee em Configurações.');
	}
	return { appId, secret };
}

function assinatura(appId, secret, timestamp, payload) {
	return $security.sha256(appId + timestamp + payload + secret);
}

function graphql(app, query) {
	const demo = require(`${__hooks}/lib/demo.js`);
	if (demo.ativo()) return demo.shopee(app, query);
	const { appId, secret } = credenciais(app);
	const payload = JSON.stringify({ query: query });
	const ts = String(Math.floor(Date.now() / 1000));
	const res = $http.send({
		url: ENDPOINT,
		method: 'POST',
		body: payload,
		headers: {
			'Content-Type': 'application/json',
			Authorization: `SHA256 Credential=${appId}, Timestamp=${ts}, Signature=${assinatura(appId, secret, ts, payload)}`
		},
		timeout: 30
	});
	let json = res.json;
	if (!json) {
		try {
			json = JSON.parse(toString(res.body));
		} catch (_) {
			json = null;
		}
	}
	if (res.statusCode >= 400 || !json) {
		throw new BadRequestError(`Shopee respondeu HTTP ${res.statusCode}.`);
	}
	if (json.errors && json.errors.length) {
		const err = json.errors[0];
		const cod = err.extensions && err.extensions.code ? ` (código ${err.extensions.code})` : '';
		throw new BadRequestError(`Shopee: ${err.message || 'erro desconhecido'}${cod}`);
	}
	return json.data || {};
}

function num(v) {
	const n = Number(v);
	return isFinite(n) ? n : 0;
}

/** Converte um nó da productOfferV2 no formato interno de oferta. */
function normalizar(n) {
	const preco = num(n.priceMin) || num(n.priceMax);
	const desconto = num(n.priceDiscountRate);
	let precoDe = 0;
	if (desconto > 0 && desconto < 100 && preco > 0) {
		precoDe = Math.round((preco / (1 - desconto / 100)) * 100) / 100;
	}
	return {
		plataforma: 'shopee',
		item_id: String(n.itemId),
		shop_id: n.shopId != null ? String(n.shopId) : '',
		titulo: String(n.productName || '').trim(),
		imagem_url: n.imageUrl || '',
		preco: preco,
		preco_de: precoDe,
		desconto: desconto,
		comissao_taxa: Math.round(num(n.commissionRate) * 1000) / 10, // "0.07" → 7
		comissao_valor: num(n.commission),
		vendas: Math.round(num(n.sales)),
		avaliacao: num(n.ratingStar),
		loja: String(n.shopName || ''),
		link_produto: n.productLink || '',
		link_oferta: n.offerLink || '',
		// shopType: 1 = loja oficial (Shopee Mall); pode vir como lista ou número
		loja_oficial: Array.isArray(n.shopType) ? n.shopType.indexOf(1) >= 0 : Number(n.shopType) === 1,
		oferta_fim: num(n.periodEndTime) > 0 ? num(n.periodEndTime) * 1000 : 0
	};
}

/** Busca ofertas por palavra-chave. Devolve { ofertas, temMais }. */
function buscarOfertas(app, opcoes) {
	const palavra = String(opcoes.palavra || '').trim();
	const ordem = ORDEM[opcoes.ordem] || ORDEM.relevancia;
	const pagina = Math.max(1, Number(opcoes.pagina || 1));
	const limite = Math.min(50, Math.max(1, Number(opcoes.limite || 20)));
	const args = [`sortType: ${ordem}`, `page: ${pagina}`, `limit: ${limite}`];
	if (palavra) args.push(`keyword: ${JSON.stringify(palavra)}`);
	const data = consultarOfertas(app, (campos) => `{ productOfferV2(${args.join(', ')}) { nodes { ${campos} } pageInfo { page limit hasNextPage } } }`);
	const conn = data.productOfferV2 || {};
	return {
		ofertas: (conn.nodes || []).map(normalizar),
		temMais: !!(conn.pageInfo && conn.pageInfo.hasNextPage)
	};
}

/** Consulta um item específico (itemId + shopId). */
function produto(app, itemId, shopId) {
	if (!/^\d+$/.test(String(itemId)) || !/^\d+$/.test(String(shopId))) {
		throw new BadRequestError('Link da Shopee sem identificação do produto.');
	}
	const r = produtoOuNulo(app, itemId, shopId);
	if (!r) throw new BadRequestError('A Shopee não retornou este produto no programa de afiliados (pode não ter comissão).');
	return r;
}

/** Igual a produto(), mas devolve null quando o item saiu do programa/da Shopee. */
function produtoOuNulo(app, itemId, shopId) {
	if (!/^\d+$/.test(String(itemId)) || !/^\d+$/.test(String(shopId))) return null;
	const data = consultarOfertas(app, (campos) => `{ productOfferV2(itemId: ${itemId}, shopId: ${shopId}, limit: 1) { nodes { ${campos} } } }`);
	const nodes = (data.productOfferV2 && data.productOfferV2.nodes) || [];
	return nodes.length ? normalizar(nodes[0]) : null;
}

/** Gera o link curto de afiliado. subIds: até 5 textos alfanuméricos (rastreio por grupo). */
function gerarLinkAfiliado(app, urlOrigem, subIds) {
	const ids = (subIds || [])
		.map((s) => String(s || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 50))
		.filter(Boolean)
		.slice(0, 5);
	const input = [`originUrl: ${JSON.stringify(urlOrigem)}`];
	if (ids.length) input.push(`subIds: ${JSON.stringify(ids)}`);
	const data = graphql(app, `mutation { generateShortLink(input: { ${input.join(', ')} }) { shortLink } }`);
	const link = data.generateShortLink && data.generateShortLink.shortLink;
	if (!link) throw new BadRequestError('A Shopee não devolveu o link de afiliado.');
	return link;
}

/** Extrai shopId/itemId de um link de produto da Shopee. */
function extrairIds(url) {
	const s = String(url || '');
	let m = /-i\.(\d+)\.(\d+)/.exec(s);
	if (m) return { shopId: m[1], itemId: m[2] };
	m = /\/product\/(\d+)\/(\d+)/.exec(s);
	if (m) return { shopId: m[1], itemId: m[2] };
	m = /[?&]shopid=(\d+).*?[?&]itemid=(\d+)/i.exec(s) || null;
	if (m) return { shopId: m[1], itemId: m[2] };
	return null;
}

function ehLinkShopee(url) {
	return /^https?:\/\/([a-z0-9-]+\.)*(shopee\.com\.br|shope\.ee)(\/|$)/i.test(String(url || '').trim());
}

/** Lê um link (completo ou encurtado) e devolve a oferta consultada na API. */
function importarPorLink(app, url) {
	url = String(url || '').trim();
	if (!ehLinkShopee(url)) throw new BadRequestError('Isso não parece um link da Shopee.');
	let ids = extrairIds(url);
	if (!ids) {
		// link encurtado (s.shopee.com.br / shope.ee): segue o redirecionamento e procura os ids na página
		try {
			const res = $http.send({ url: url, method: 'GET', timeout: 20, headers: { 'User-Agent': 'Mozilla/5.0' } });
			const loc = (res.headers && (res.headers['Location'] || res.headers['location'])) || '';
			ids = extrairIds(Array.isArray(loc) ? loc.join(' ') : loc) || extrairIds(toString(res.body, 2000000));
		} catch (_) {}
	}
	if (!ids) throw new BadRequestError('Não consegui identificar o produto. Cole o link completo da página do produto.');
	return produto(app, ids.itemId, ids.shopId);
}

/**
 * Relatório de conversões (compras feitas pelos links do afiliado) entre duas
 * datas (unix, segundos). Paginado por scrollId. Devolve { itens, temMais, scrollId },
 * um item por produto de cada pedido.
 */
function conversoes(app, inicio, fim, scrollId) {
	const args = [`purchaseTimeStart: ${Math.floor(inicio)}`, `purchaseTimeEnd: ${Math.floor(fim)}`, 'limit: 100'];
	if (scrollId) args.push(`scrollId: ${JSON.stringify(scrollId)}`);
	const data = graphql(
		app,
		`{ conversionReport(${args.join(', ')}) { nodes { purchaseTime clickTime conversionId totalCommission utmContent orders { orderId orderStatus items { itemId itemName itemPrice qty itemTotalCommission } } } pageInfo { hasNextPage scrollId } } }`
	);
	const conn = data.conversionReport || {};
	const itens = [];
	for (const n of conn.nodes || []) {
		for (const o of n.orders || []) {
			for (const it of o.items || []) {
				itens.push({
					conversao_id: String(n.conversionId || ''),
					pedido_id: String(o.orderId || ''),
					status: String(o.orderStatus || ''),
					data_compra: n.purchaseTime ? Number(n.purchaseTime) * 1000 : 0,
					data_clique: n.clickTime ? Number(n.clickTime) * 1000 : 0,
					item_id: String(it.itemId || ''),
					item_nome: String(it.itemName || ''),
					qtd: num(it.qty) || 1,
					valor: Math.round(num(it.itemPrice) * (num(it.qty) || 1) * 100) / 100,
					comissao: num(it.itemTotalCommission),
					sub_id: String(n.utmContent || '')
				});
			}
		}
	}
	const pi = conn.pageInfo || {};
	return { itens, temMais: !!pi.hasNextPage, scrollId: pi.scrollId || '' };
}

/** Teste rápido das credenciais. */
function testar(app) {
	const r = buscarOfertas(app, { palavra: 'fone', limite: 1 });
	return { ok: true, exemplo: r.ofertas[0] ? r.ofertas[0].titulo : '' };
}

module.exports = {
	id: 'shopee',
	nome: 'Shopee',
	assinatura,
	normalizar,
	extrairIds,
	ehLinkShopee,
	buscarOfertas,
	produto,
	produtoOuNulo,
	importarPorLink,
	gerarLinkAfiliado,
	conversoes,
	testar
};
