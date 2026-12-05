/// <reference path="../../../pb_data/types.d.ts" />

/**
 * Amazon (Brasil).
 *
 * Dados: Creators API (sucessora da PA-API 5, desligada em 2026). O afiliado
 * cria uma credencial em Associates Central → Ferramentas → Creators API e
 * informa: Credential ID, Credential Secret, a versão da credencial (2.x usa
 * login Cognito; 3.x usa Login with Amazon — o Brasil fica na região das
 * Américas, versão 3.1/2.1) e a tag de associado (ex.: minhaloja-20).
 *
 *   token: POST {endpoint da versão} client_credentials, escopo creatorsapi::default (3.x)
 *          ou creatorsapi/default (2.x); vale ~1 h (guardado em memória)
 *   chamadas: POST https://creatorsapi.amazon/catalog/v1/{searchItems|getItems}
 *          Authorization: Bearer {token} (2.x: "Bearer {token}, Version 2.1")
 *          x-marketplace: www.amazon.com.br · corpo em camelCase com partnerTag
 *
 * Link de afiliado: URL do produto + ?tag={tag}. A Amazon não tem Sub ID por
 * canal (cada canal precisaria de uma tag própria). A API não informa comissão
 * nem vendas: esses campos ficam "sem dado" (null), como no Mercado Livre.
 * Acesso à Creators API exige conta de Associados com vendas qualificadas.
 */

const MARKETPLACE = 'www.amazon.com.br';
const DOMINIO = 'https://www.amazon.com.br';
const RECURSOS = [
	'itemInfo.title',
	'itemInfo.byLineInfo',
	'images.primary.large',
	'offersV2.listings.price',
	'offersV2.listings.availability',
	'offersV2.listings.merchantInfo',
	'offersV2.listings.dealDetails',
	'offersV2.listings.isBuyBoxWinner',
	'customerReviews.starRating',
	'customerReviews.count',
	'browseNodeInfo.browseNodes'
];
const ORDEM = {
	relevancia: 'Relevance',
	mais_vendidos: 'Featured',
	menor_preco: 'Price:LowToHigh',
	maior_comissao: 'Relevance' // a Amazon não ordena por comissão
};
const TOKEN_POR_VERSAO = {
	'2.1': 'https://creatorsapi.auth.us-east-1.amazoncognito.com/oauth2/token',
	'2.2': 'https://creatorsapi.auth.eu-south-2.amazoncognito.com/oauth2/token',
	'2.3': 'https://creatorsapi.auth.us-west-2.amazoncognito.com/oauth2/token',
	'3.1': 'https://api.amazon.com/auth/o2/token',
	'3.2': 'https://api.amazon.co.uk/auth/o2/token',
	'3.3': 'https://api.amazon.co.jp/auth/o2/token'
};

function util() {
	return require(`${__hooks}/lib/util.js`);
}
function demo() {
	return require(`${__hooks}/lib/demo.js`);
}
function num(v) {
	const n = Number(v);
	return isFinite(n) ? n : 0;
}
function apiBase() {
	return ($os.getenv('AMAZON_API_URL') || 'https://creatorsapi.amazon').replace(/\/+$/, '');
}

function credenciais(app) {
	const u = util();
	const cfg = u.config(app);
	const versao = cfg.getString('amazon_versao').trim() || '3.1';
	return {
		id: cfg.getString('amazon_credential_id').trim(),
		secret: u.segredo(app, 'amazon_secret'),
		versao: TOKEN_POR_VERSAO[versao] ? versao : '3.1',
		tag: cfg.getString('amazon_tag').trim()
	};
}

/** Credencial + tag preenchidas (ou demonstração). */
function configurada(app) {
	if (demo().ativo()) return true;
	const c = credenciais(app);
	return !!(c.id && c.secret && c.tag);
}

function exigirCredenciais(app) {
	const c = credenciais(app);
	if (!c.id || !c.secret) throw new BadRequestError('Preencha o Credential ID e o Secret da Creators API da Amazon (Configurações → Amazon).');
	if (!c.tag) throw new BadRequestError('Falta a tag de associado da Amazon (ex.: minhaloja-20) em Configurações → Amazon.');
	return c;
}

function lerJson(res) {
	let j = res.json;
	if (j == null) {
		try {
			j = JSON.parse(toString(res.body));
		} catch (_) {
			j = null;
		}
	}
	return j;
}

/** Token de acesso (cache em memória por credencial, renovado 1 min antes de vencer). */
function token(app, forcar) {
	const c = exigirCredenciais(app);
	const chave = 'amazon_token:' + c.id + ':' + c.versao;
	if (!forcar) {
		try {
			const salvo = JSON.parse($app.store().get(chave) || 'null');
			if (salvo && salvo.exp > Date.now() + 60000) return salvo.t;
		} catch (_) {}
	}
	const lwa = c.versao.indexOf('3.') === 0;
	const url = $os.getenv('AMAZON_AUTH_URL') || TOKEN_POR_VERSAO[c.versao];
	const campos = { grant_type: 'client_credentials', client_id: c.id, client_secret: c.secret, scope: lwa ? 'creatorsapi::default' : 'creatorsapi/default' };
	let res;
	try {
		res = $http.send({
			url: url,
			method: 'POST',
			body: lwa
				? JSON.stringify(campos)
				: Object.keys(campos)
						.map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(campos[k]))
						.join('&'),
			headers: { 'Content-Type': lwa ? 'application/json' : 'application/x-www-form-urlencoded', Accept: 'application/json' },
			timeout: 20
		});
	} catch (err) {
		throw new BadRequestError('Login da Amazon fora do ar ou inacessível.');
	}
	const j = lerJson(res) || {};
	if (res.statusCode >= 400 || !j.access_token) {
		const det = j.error_description || j.error || '';
		throw new BadRequestError(
			'A Amazon recusou a credencial da Creators API' + (det ? ` (${String(det).slice(0, 160)})` : '') + '. Confira o Credential ID, o Secret e a versão da credencial.'
		);
	}
	try {
		$app.store().set(chave, JSON.stringify({ t: j.access_token, exp: Date.now() + Math.max(120, num(j.expires_in) || 3600) * 1000 }));
	} catch (_) {}
	return j.access_token;
}

function mensagemErro(status, j) {
	const det = j ? [j.reason, j.message].filter(Boolean).join(' — ') : '';
	if (j && j.reason === 'InvalidAssociate') {
		return 'A Amazon ainda não liberou a Creators API para esta conta (InvalidAssociate). O acesso exige vendas qualificadas recentes no Associados e a tag precisa ser do Brasil (termina em -20).';
	}
	if (status === 429) return 'A Amazon limitou as consultas agora (muitas chamadas). Tente de novo em alguns minutos.';
	if (status === 401 || status === 403) return 'A Amazon negou o acesso à Creators API' + (det ? `: ${det.slice(0, 200)}` : '') + '.';
	return `A Amazon respondeu com erro (HTTP ${status})` + (det ? `: ${det.slice(0, 200)}` : '') + '.';
}

/** POST autenticado na Creators API. 401 → renova o token e tenta uma vez. */
function chamar(app, operacao, corpo) {
	if (demo().ativo()) return demo().amazon(operacao, corpo);
	const c = exigirCredenciais(app);
	const body = JSON.stringify(Object.assign({ partnerTag: c.tag }, corpo));
	for (let tentativa = 0; tentativa < 2; tentativa++) {
		const t = token(app, tentativa > 0);
		let res;
		try {
			res = $http.send({
				url: apiBase() + '/catalog/v1/' + operacao,
				method: 'POST',
				body: body,
				headers: {
					Authorization: c.versao.indexOf('3.') === 0 ? 'Bearer ' + t : `Bearer ${t}, Version ${c.versao}`,
					'Content-Type': 'application/json; charset=utf-8',
					Accept: 'application/json',
					'x-marketplace': MARKETPLACE
				},
				timeout: 25
			});
		} catch (err) {
			throw new BadRequestError('Amazon fora do ar ou inacessível.');
		}
		if (res.statusCode === 401 && tentativa === 0) continue;
		const j = lerJson(res);
		if (res.statusCode === 404) return { naoEncontrado: true, json: j || {} };
		if (res.statusCode >= 400) throw new BadRequestError(mensagemErro(res.statusCode, j));
		return { json: j || {} };
	}
	throw new BadRequestError(mensagemErro(401, null));
}

// ------------------------------------------------------------------ links

function ehLink(url) {
	return /^https?:\/\/([a-z0-9-]+\.)*(amazon\.com\.br|amzn\.to|a\.co)(\/|$)/i.test(String(url || '').trim());
}

/** ASIN de um link da Amazon (/dp/, /gp/product/, /gp/aw/d/, ?asin=). */
function extrairAsin(url) {
	let s = String(url || '');
	try {
		s = s + ' ' + decodeURIComponent(s);
	} catch (_) {}
	const m = /\/(?:dp|gp\/product|gp\/aw\/d|o\/ASIN|exec\/obidos\/ASIN)\/([A-Z0-9]{10})(?:[/?#&]|$)/i.exec(s) || /[?&](?:asin|ASIN)=([A-Z0-9]{10})\b/.exec(s);
	return m ? m[1].toUpperCase() : '';
}

/** Segue links curtos (amzn.to, a.co) um salto por vez até achar o ASIN. */
function resolverEncurtado(url) {
	let atual = url;
	for (let salto = 0; salto < 6; salto++) {
		let destino = '';
		try {
			destino = toString($os.cmd('curl', '-s', '-o', '/dev/null', '--max-time', '12', '-A', 'curl/8.5.0', '-w', '%{redirect_url}', atual).output()).trim();
		} catch (_) {
			break;
		}
		if (!destino) break;
		const asin = extrairAsin(destino);
		if (asin) return asin;
		atual = destino;
	}
	return '';
}

/** Link do produto com a tag de associado (troca qualquer tag antiga). */
function gerarLinkAfiliado(app, urlOrigem, subIds) {
	void subIds; // sem Sub ID por canal na Amazon
	const tag = credenciais(app).tag || (demo().ativo() ? 'demo-20' : '');
	if (!tag) throw new BadRequestError('Falta a tag de associado da Amazon (Configurações → Amazon).');
	const asin = extrairAsin(urlOrigem);
	if (asin) return `${DOMINIO}/dp/${asin}?tag=${encodeURIComponent(tag)}`;
	const base = String(urlOrigem || '').split('#')[0];
	const [semQuery, query] = base.split('?');
	const manter = String(query || '')
		.split('&')
		.filter((p) => p && !/^tag=/i.test(p));
	manter.push('tag=' + encodeURIComponent(tag));
	return semQuery + '?' + manter.join('&');
}

// ------------------------------------------------------------------ produtos

/** Item da Creators API → oferta interna. null se não tem preço (indisponível). */
function normalizar(it) {
	if (!it || !it.asin) return null;
	const listas = (it.offersV2 && it.offersV2.listings) || [];
	const l = listas.find((x) => x && x.isBuyBoxWinner) || listas[0];
	const price = (l && l.price) || {};
	const preco = num(price.money && price.money.amount);
	if (!(preco > 0)) return null;
	let de = num(price.savingBasis && price.savingBasis.money && price.savingBasis.money.amount);
	if (!(de > preco)) de = 0;
	let desconto = num(price.savings && price.savings.percentage);
	if (!desconto && de > 0) desconto = Math.round((1 - preco / de) * 1000) / 10;
	if (!de && desconto > 0 && desconto < 100) de = Math.round((preco / (1 - desconto / 100)) * 100) / 100;
	const info = it.itemInfo || {};
	const titulo = (info.title && info.title.displayValue) || '';
	const marca = info.byLineInfo && info.byLineInfo.brand && info.byLineInfo.brand.displayValue;
	const vendedor = (l && l.merchantInfo && l.merchantInfo.name) || '';
	const img = it.images && it.images.primary && it.images.primary.large;
	const nota = it.customerReviews && it.customerReviews.starRating && it.customerReviews.starRating.value;
	const deal = l && l.dealDetails;
	const fim = deal && deal.endTime ? Date.parse(deal.endTime) : 0;
	const nos = (it.browseNodeInfo && it.browseNodeInfo.browseNodes) || [];
	return {
		plataforma: 'amazon',
		item_id: String(it.asin).toUpperCase(),
		shop_id: '',
		titulo: String(titulo).trim(),
		imagem_url: (img && img.url) || '',
		preco: preco,
		preco_de: de,
		desconto: desconto,
		// a Amazon não informa comissão nem vendas pela API: null = “sem dado” (os filtros ignoram)
		comissao_taxa: null,
		comissao_valor: null,
		vendas: null,
		avaliacao: num(nota) || null,
		loja: String(vendedor || marca || 'Amazon'),
		loja_oficial: /amazon/i.test(vendedor),
		link_produto: `${DOMINIO}/dp/${String(it.asin).toUpperCase()}`,
		link_oferta: '',
		oferta_fim: isFinite(fim) && fim > 0 ? fim : 0,
		shopee_cats: nos.map((n) => String((n && n.id) || '')).filter(Boolean)
	};
}

/** (asin) → oferta ou null (fora de estoque, sem oferta ou fora do programa). */
function produtoOuNulo(app, itemId) {
	const asin = String(itemId || '').toUpperCase();
	if (!/^[A-Z0-9]{10}$/.test(asin)) return null;
	const r = chamar(app, 'getItems', { itemIds: [asin], resources: RECURSOS });
	if (r.naoEncontrado) return null;
	const itens = (r.json.itemsResult && r.json.itemsResult.items) || [];
	return normalizar(itens.find((x) => String(x.asin).toUpperCase() === asin) || itens[0]);
}

function produto(app, itemId) {
	const o = produtoOuNulo(app, itemId);
	if (!o) throw new BadRequestError('A Amazon não tem mais este produto disponível (ou ele está sem oferta).');
	return o;
}

function importarPorLink(app, url) {
	url = String(url || '').trim();
	if (!ehLink(url)) throw new BadRequestError('Isso não parece um link da Amazon.');
	if (!configurada(app)) exigirCredenciais(app);
	// só links curtos (amzn.to, a.co) precisam ser seguidos
	const asin = extrairAsin(url) || (/^https?:\/\/(www\.)?(amzn\.to|a\.co)\//i.test(url) ? resolverEncurtado(url) : '');
	if (!asin) throw new BadRequestError('Não consegui identificar o produto neste link da Amazon. Abra o produto e copie o link de novo.');
	const o = produtoOuNulo(app, asin);
	if (!o) throw new BadRequestError('Este produto está sem oferta (ou indisponível) na Amazon agora.');
	return o;
}

/**
 * Busca por palavra (a Amazon devolve no máximo 10 por página e 10 páginas).
 * Sem palavra a API não lista "destaques": volta vazio.
 */
function buscarOfertas(app, opcoes) {
	opcoes = opcoes || {};
	const palavra = String(opcoes.palavra || '').trim();
	if (!palavra) return { ofertas: [], temMais: false };
	const pagina = Math.min(10, Math.max(1, Number(opcoes.pagina || 1)));
	const corpo = {
		keywords: palavra.slice(0, 200),
		itemCount: 10,
		itemPage: pagina,
		sortBy: ORDEM[opcoes.ordem] || ORDEM.relevancia,
		resources: RECURSOS
	};
	const dm = Math.round(num(opcoes.descontoMin));
	if (dm >= 1 && dm <= 99) corpo.minSavingPercent = dm;
	const r = chamar(app, 'searchItems', corpo);
	if (r.naoEncontrado) return { ofertas: [], temMais: false };
	const sr = r.json.searchResult || {};
	const ofertas = (sr.items || []).map(normalizar).filter(Boolean);
	const total = num(sr.totalResultCount);
	return { ofertas: ofertas, temMais: pagina < 10 && pagina * 10 < total };
}

/** Sem conversões por API para associados (o relatório fica no painel). */
function conversoes() {
	return { itens: [], temMais: false, scrollId: '' };
}

function testar(app) {
	const r = buscarOfertas(app, { palavra: 'fone de ouvido', pagina: 1 });
	const c = credenciais(app);
	return { ok: true, exemplo: (r.ofertas[0] ? r.ofertas[0].titulo : 'Conectado (a busca de teste não trouxe ofertas)') + ` · tag ${c.tag || 'demo-20'}` };
}

module.exports = {
	id: 'amazon',
	nome: 'Amazon',
	MARKETPLACE,
	configurada,
	ehLink,
	extrairAsin,
	resolverEncurtado,
	normalizar,
	buscarOfertas,
	produto,
	produtoOuNulo,
	importarPorLink,
	gerarLinkAfiliado,
	conversoes,
	testar
};
