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
 * Hoje: Shopee. Próximas (já previstas no banco — campo ofertas.plataforma):
 * Amazon (Creators API + tag de associado) e Mercado Livre (dados pela API de
 * desenvolvedor, link meli.la colado pelo afiliado).
 */

const CATALOGO = [
	{ id: 'shopee', nome: 'Shopee', disponivel: true },
	{ id: 'amazon', nome: 'Amazon', disponivel: false },
	{ id: 'mercadolivre', nome: 'Mercado Livre', disponivel: false }
];

function obter(id) {
	if (id === 'shopee') {
		const s = require(`${__hooks}/lib/plataformas/shopee.js`);
		s.ehLink = s.ehLinkShopee;
		return s;
	}
	const item = CATALOGO.find((p) => p.id === id);
	throw new BadRequestError(`${item ? item.nome : 'Plataforma'} ainda não está disponível — em breve.`);
}

/** Descobre a plataforma pelo link colado. */
function detectar(url) {
	const u = String(url || '');
	if (/shopee\.com\.br|shope\.ee|shp\.ee/i.test(u)) return 'shopee';
	if (/amazon\.com\.br|amzn\.to/i.test(u)) return 'amazon';
	if (/mercadolivre\.com\.br|mercadolibre\.|meli\.la/i.test(u)) return 'mercadolivre';
	return '';
}

module.exports = { CATALOGO, obter, detectar };
