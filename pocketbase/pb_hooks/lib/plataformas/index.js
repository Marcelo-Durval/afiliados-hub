/// <reference path="../../../pb_data/types.d.ts" />

/**
 * Registro das plataformas de afiliados.
 *
 * Cada plataforma implementa o mesmo contrato:
 *   buscarOfertas(app, { palavra, ordem, pagina, limite }) → { ofertas: Oferta[], temMais }
 *   importarPorLink(app, url) → Oferta
 *   gerarLinkAfiliado(app, urlProduto, subIds) → string
 *   ehLink(url) → boolean
 *   testar(app) → { ok, exemplo }
 *
 * Hoje: Shopee, Mercado Livre (API oficial + etiqueta matt_word/matt_tool) e
 * Amazon (Creators API + tag de associado).
 */

/**
 * O que cada loja oferece. As telas e as regras perguntam pelo recurso
 * ("a loja informa comissão?") em vez de testar o nome da loja.
 * - busca_vazia: busca sem palavra (destaques) · categorias_loja: filtro por categoria da própria loja
 * - comissao / vendas / avaliacao / frete: dados que vêm em cada produto
 * - relampago: tem fim de promoção por item · conversoes: relatório de vendas fechadas
 * - sub_id: link diferente por canal · pix: desconto no Pix (por % configurado)
 */
const RECURSOS = {
	shopee: { busca_vazia: true, categorias_loja: true, comissao: true, vendas: true, avaliacao: true, frete: false, relampago: true, conversoes: true, sub_id: true, pix: true, ordens: ['mais_vendidos', 'maior_comissao', 'relevancia', 'menor_preco'], por_pagina: 50 },
	amazon: { busca_vazia: false, categorias_loja: false, comissao: false, vendas: false, avaliacao: true, frete: false, relampago: false, conversoes: false, sub_id: false, pix: false, ordens: ['relevancia', 'menor_preco'], por_pagina: 10 },
	mercadolivre: { busca_vazia: false, categorias_loja: false, comissao: false, vendas: false, avaliacao: false, frete: true, relampago: false, conversoes: false, sub_id: false, pix: false, ordens: ['relevancia'], por_pagina: 20 }
};

const CATALOGO = [
	{ id: 'shopee', nome: 'Shopee', disponivel: true, recursos: RECURSOS.shopee },
	{ id: 'amazon', nome: 'Amazon', disponivel: true, recursos: RECURSOS.amazon },
	{ id: 'mercadolivre', nome: 'Mercado Livre', disponivel: true, recursos: RECURSOS.mercadolivre }
];

/** "da Shopee", "do Mercado Livre", "da Amazon" — para mensagens. */
const DE = { shopee: 'da Shopee', amazon: 'da Amazon', mercadolivre: 'do Mercado Livre' };
function nome(id) {
	const p = CATALOGO.find((x) => x.id === (id || 'shopee'));
	return p ? p.nome : id;
}
function de(id) {
	return DE[id || 'shopee'] || 'da loja';
}

/** Consegue ler produtos da loja (credenciais / conta conectada)? */
function podeLer(app, id) {
	const u = require(`${__hooks}/lib/util.js`);
	if (id === 'shopee') {
		const cfg = u.config(app);
		return !!(cfg.getString('shopee_app_id') && u.segredo(app, 'shopee_secret'));
	}
	if (id === 'mercadolivre') return require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(app);
	if (id === 'amazon') return require(`${__hooks}/lib/plataformas/amazon.js`).configurada(app);
	return false;
}

/** Pronta para uso: lê produtos e gera link de afiliado (no ML, falta a etiqueta). */
function pronta(app, id) {
	if (!podeLer(app, id)) return false;
	if (id === 'mercadolivre') return !!require(`${__hooks}/lib/util.js`).config(app).getString('ml_matt_word');
	return true;
}

/**
 * Lojas prontas, na ordem do catálogo. `automatica`: só as marcadas para a busca automática
 * (a Shopee entra sempre que pronta; ML e Amazon dependem de busca_ml / busca_amazon).
 */
function prontas(app, automatica) {
	const cfg = automatica ? require(`${__hooks}/lib/util.js`).config(app) : null;
	return CATALOGO.map((p) => p.id).filter((id) => {
		if (automatica && id === 'mercadolivre') return cfg.getBool('busca_ml') && podeLer(app, id);
		if (automatica && id === 'amazon') return cfg.getBool('busca_amazon') && podeLer(app, id);
		return pronta(app, id);
	});
}

/** A loja tem o recurso? (`tem('amazon', 'comissao')` → false) */
function tem(id, recurso) {
	const r = RECURSOS[id || 'shopee'];
	return !!(r && r[recurso]);
}

function obter(id) {
	if (id === 'shopee') {
		const s = require(`${__hooks}/lib/plataformas/shopee.js`);
		s.ehLink = s.ehLinkShopee;
		return s;
	}
	if (id === 'mercadolivre') return require(`${__hooks}/lib/plataformas/mercadolivre.js`);
	if (id === 'amazon') return require(`${__hooks}/lib/plataformas/amazon.js`);
	const item = CATALOGO.find((p) => p.id === id);
	throw new BadRequestError(`${item ? item.nome : 'Plataforma'} ainda não está disponível — em breve.`);
}

/** Descobre a plataforma pelo link colado. */
function detectar(url) {
	const u = String(url || '');
	if (/shopee\.com\.br|shope\.ee|shp\.ee/i.test(u)) return 'shopee';
	if (/amazon\.com\.br|amzn\.to|\ba\.co\//i.test(u)) return 'amazon';
	if (/mercadolivre\.com|mercadolibre\.|meli\.la/i.test(u)) return 'mercadolivre';
	return '';
}

module.exports = { CATALOGO, RECURSOS, tem, nome, de, podeLer, pronta, prontas, obter, detectar };
