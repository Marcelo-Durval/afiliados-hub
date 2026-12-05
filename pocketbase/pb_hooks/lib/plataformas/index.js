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

const CATALOGO = [
	{ id: 'shopee', nome: 'Shopee', disponivel: true },
	{ id: 'amazon', nome: 'Amazon', disponivel: true },
	{ id: 'mercadolivre', nome: 'Mercado Livre', disponivel: true }
];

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

module.exports = { CATALOGO, obter, detectar };
