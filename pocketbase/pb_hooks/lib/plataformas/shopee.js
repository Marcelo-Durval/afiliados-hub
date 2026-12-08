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
const CAMPOS_EXTRA = 'shopType periodEndTime productCatIds';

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
		if (/shopType|periodEndTime|productCatIds|Cannot query field|unknown field/i.test(msg) && camposOferta() !== CAMPOS_OFERTA) {
			try {
				$app.store().set('shopee_sem_extra', true);
			} catch (_) {}
			console.log('[shopee] campos extras recusados, seguindo sem eles:', msg);
			return graphql(app, montar(CAMPOS_OFERTA));
		}
		// "System Error [10000]" genérico: em algumas listas um produto quebra um campo extra do lado da
		// Shopee. Repete só com os campos básicos (só nesta consulta; as outras seguem completas).
		if (/10000|system error/i.test(msg) && camposOferta() !== CAMPOS_OFERTA) {
			console.log('[shopee] erro 10000 com campos extras, repetindo só com os básicos');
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

/**
 * Fim da promoção (ms) ou 0. A Shopee manda 01/01/3000 (32503680000) para item sem prazo;
 * qualquer data a mais de um ano é tratada como "sem prazo".
 */
function fimDaPromocao(seg) {
	const ms = num(seg) * 1000;
	return ms > 0 && ms < Date.now() + 365 * 86400000 ? ms : 0;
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
		oferta_fim: fimDaPromocao(n.periodEndTime),
		// categorias da Shopee (da mais geral à mais específica) — base da classificação que aprende
		shopee_cats: Array.isArray(n.productCatIds) ? n.productCatIds.map((x) => String(x)).filter(Boolean) : []
	};
}

/** Busca ofertas por palavra-chave. Devolve { ofertas, temMais }. */
function buscarOfertas(app, opcoes) {
	const palavra = String(opcoes.palavra || '').trim();
	const ordem = ORDEM[opcoes.ordem] || ORDEM.relevancia;
	const pagina = Math.max(1, Number(opcoes.pagina || 1));
	const limite = Math.min(50, Math.max(1, Number(opcoes.limite || 20)));
	const cat = /^\d+$/.test(String(opcoes.categoria || '')) ? String(opcoes.categoria) : '';
	const args = [`sortType: ${ordem}`, `page: ${pagina}`, `limit: ${limite}`];
	const consultar = (extra) => {
		const a = args.concat(extra);
		return consultarOfertas(app, (campos) => `{ productOfferV2(${a.join(', ')}) { nodes { ${campos} } pageInfo { page limit hasNextPage } } }`);
	};
	const montar = (data, filtroPorNome) => {
		const conn = data.productOfferV2 || {};
		let ofertas = (conn.nodes || []).map(normalizar);
		// busca pelo nome: só filtra pelo número da categoria se a Shopee usar a mesma numeração nos produtos
		if (cat && filtroPorNome && ofertas.some((o) => o.shopee_cats.indexOf(cat) >= 0)) ofertas = ofertas.filter((o) => o.shopee_cats.indexOf(cat) >= 0);
		return { ofertas, temMais: !!(conn.pageInfo && conn.pageInfo.hasNextPage), filtroPorNome: !!filtroPorNome };
	};
	const comPalavra = (p) => (p ? [`keyword: ${JSON.stringify(p)}`] : []);

	// 1) filtro de categoria da própria API (productCatId)
	let recusado = false;
	try {
		const quando = $app.store().get('shopee_sem_cat');
		recusado = !!quando && Date.now() - Number(quando) < 6 * 3600000; // tenta o filtro da API de novo a cada 6 h
	} catch (_) {}
	if (cat && !recusado) {
		try {
			return montar(consultar(comPalavra(palavra).concat([`productCatId: ${cat}`])), false);
		} catch (err) {
			// a API de afiliados devolve "System Error [10000]" (ou "Unknown argument") para categorias que ela não aceita
			console.log('[shopee] filtro de categoria recusado pela API, buscando pelo nome da categoria:', String((err && err.message) || err));
			try {
				$app.store().set('shopee_sem_cat', Date.now());
			} catch (_) {}
		}
	}
	// 2) sem o filtro da API: busca pela palavra (ou pelo nome da categoria)
	if (cat) {
		const termo = palavra || String(opcoes.nomeCategoria || '').trim();
		// tentativas: a palavra como está e sem acento; na ordem escolhida e por relevância
		const semAcento = termo.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
		const termos = semAcento !== termo ? [termo, semAcento] : [termo];
		const ordens = ordem === ORDEM.relevancia ? [ordem] : [ordem, ORDEM.relevancia];
		let ultimo = null;
		for (const o of ordens) {
			for (const t of termos) {
				args[0] = `sortType: ${o}`;
				try {
					return montar(consultar(comPalavra(t)), true);
				} catch (err) {
					ultimo = err;
					const msg = String((err && err.message) || err);
					if (!/10000|system error/i.test(msg)) throw err;
					console.log('[shopee] busca pelo nome recusada:', JSON.stringify(t), 'ordem', o, msg);
				}
			}
		}
		void ultimo;
		throw new BadRequestError('A Shopee não respondeu para esta categoria (erro 10000, da própria Shopee). Digite uma palavra-chave junto ou escolha outra categoria.');
	}
	return montar(consultar(comPalavra(palavra)), false);
}

/** Categorias da Shopee para o filtro da busca. */
function categorias() {
	return require(`${__hooks}/lib/plataformas/shopee_categorias.js`);
}

/** Nome da categoria e das subcategorias (para buscar pelo nome quando a API não aceita o filtro). */
function infoCategoria(id) {
	for (const c of categorias()) {
		if (String(c.id) === String(id)) return { nome: c.nome, titulo: c.nome, subs: (c.sub || []).map((x) => x.nome) };
		for (const x of c.sub || []) {
			if (String(x.id) !== String(id)) continue;
			// "Outros"/"Acessórios Adicionais" não servem de palavra de busca: usa a categoria-mãe
			const generico = /^(outros|outras|acess[óo]rios adicionais)$/i.test(String(x.nome).trim());
			return { nome: generico ? c.nome : x.nome, titulo: `${c.nome} › ${x.nome}`, subs: [] };
		}
	}
	return null;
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
/** Extrai shopId/itemId de um link de produto da Shopee (todos os formatos conhecidos). */
function extrairIds(url) {
	let s = String(url || '');
	try {
		s = s + ' ' + decodeURIComponent(s); // links que carregam o destino codificado (?redir=https%3A…)
	} catch (_) {}
	let m = /[-.]i\.(\d+)\.(\d+)/.exec(s); // …/Nome-do-produto-i.SHOP.ITEM
	if (m) return { shopId: m[1], itemId: m[2] };
	m = /\/product\/(\d+)\/(\d+)/.exec(s); // …/product/SHOP/ITEM
	if (m) return { shopId: m[1], itemId: m[2] };
	m = /[?&]shop_?id=(\d+)[\s\S]*?[?&]item_?id=(\d+)/i.exec(s);
	if (m) return { shopId: m[1], itemId: m[2] };
	m = /[?&]item_?id=(\d+)[\s\S]*?[?&]shop_?id=(\d+)/i.exec(s);
	if (m) return { shopId: m[2], itemId: m[1] };
	// …shopee.com.br/{loja}/{SHOP}/{ITEM} (link de compartilhar do app)
	m = /shopee\.com\.br\/[^\/?#\s]+\/(\d{3,})\/(\d{5,})/.exec(s);
	if (m) return { shopId: m[1], itemId: m[2] };
	return null;
}

function ehLinkShopee(url) {
	return /^https?:\/\/([a-z0-9-]+\.)*(shopee\.com\.br|shope\.ee|shp\.ee)(\/|$)/i.test(String(url || '').trim());
}

/**
 * Segue o link encurtado (s.shopee.com.br, shope.ee) um salto por vez, lendo o
 * endereço de destino de cada redirecionamento (o $http do PocketBase segue
 * sozinho e esconde o destino — por isso usa o curl do sistema).
 */
function resolverEncurtado(url) {
	// Importante: NÃO fingir ser navegador. Com user-agent de navegador o
	// s.shopee.com.br responde 200 com uma página genérica (sem o produto);
	// sem ele, responde 301 para …/opaanlp/SHOP/ITEM (ou …-i.SHOP.ITEM).
	const agentes = ['curl/8.5.0', 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36'];
	for (const agente of agentes) {
		let atual = url;
		for (let salto = 0; salto < 6; salto++) {
			let destino = '';
			try {
				const saida = $os
					.cmd('curl', '-s', '-o', '/dev/null', '--max-time', '12', '-A', agente, '-w', '%{redirect_url}', atual)
					.output();
				destino = toString(saida).trim();
			} catch (_) {
				break;
			}
			if (!destino) break;
			const ids = extrairIds(destino);
			if (ids) return ids;
			atual = destino;
		}
		// segue tudo de uma vez e lê o endereço final + o HTML
		try {
			const saida = toString(
				$os.cmd('curl', '-s', '-L', '--max-redirs', '8', '--max-time', '20', '-A', agente, '-w', '\n%{url_effective}', url).output()
			);
			const ids = extrairIds(saida.slice(-3000)) || extrairIds(saida.replace(/\\\//g, '/').replace(/&amp;/g, '&'));
			if (ids) return ids;
		} catch (_) {}
	}
	// sem curl no servidor: tenta pelo cliente HTTP do PocketBase
	try {
		const res = $http.send({ url: url, method: 'GET', timeout: 20, headers: { 'User-Agent': 'curl/8.5.0' } });
		return extrairIds(toString(res.body, 2000000).replace(/\\\//g, '/').replace(/&amp;/g, '&'));
	} catch (_) {
		return null;
	}
}

/** Lê um link (completo ou encurtado) e devolve a oferta consultada na API. */
function importarPorLink(app, url) {
	url = String(url || '').trim();
	if (!ehLinkShopee(url)) throw new BadRequestError('Isso não parece um link da Shopee.');
	const ids = extrairIds(url) || resolverEncurtado(url);
	if (!ids) throw new BadRequestError('Não consegui identificar o produto neste link. Abra o produto no app/site da Shopee e copie o link de novo.');
	const dados = produtoOuNulo(app, ids.itemId, ids.shopId);
	if (!dados) {
		throw new BadRequestError('A Shopee não tem este produto no programa de afiliados (sem comissão para ele) — não dá para gerar o seu link.');
	}
	return dados;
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
	categorias,
	infoCategoria,
	id: 'shopee',
	nome: 'Shopee',
	assinatura,
	normalizar,
	extrairIds,
	ehLinkShopee,
	resolverEncurtado,
	buscarOfertas,
	produto,
	produtoOuNulo,
	importarPorLink,
	gerarLinkAfiliado,
	conversoes,
	testar
};
