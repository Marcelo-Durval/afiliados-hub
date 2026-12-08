/// <reference path="../../pb_data/types.d.ts" />

/**
 * Modo demonstração (APP_DEMO=1): para o vendedor mostrar o sistema sem
 * conectar Shopee nem WhatsApp. As chamadas à Shopee e ao WAHA são simuladas
 * aqui dentro (nada sai do servidor) e, na primeira vez, a instância se
 * preenche com ofertas, canais, posts, cliques e vendas de exemplo.
 */

function ativo() {
	return $os.getenv('APP_DEMO') === '1';
}

const PRODUTOS = [
	['Fone Bluetooth TWS com Case Carregador e Cancelamento de Ruído', 'Loja Som Oficial', 89.9, 45, 0.08, 15200, 4.8, true],
	['Smartwatch Esportivo à Prova d’Água com Monitor Cardíaco', 'TechStore', 149.9, 38, 0.07, 4300, 4.6, false],
	['Carregador Turbo 20W USB-C com Cabo', 'Mega Eletrônicos Oficial', 39.9, 52, 0.09, 22000, 4.9, true],
	['Caixa de Som Bluetooth 20W Resistente à Água', 'Som Total', 119.9, 33, 0.06, 2800, 4.7, false],
	['Air Fryer 4L Digital 1400W', 'Casa Top Oficial', 279.9, 41, 0.05, 9800, 4.8, true],
	['Kit Organizador de Gaveta 12 Peças', 'Organiza Já', 49.9, 30, 0.1, 1500, 4.5, false],
	['Jogo de Lençol Casal 4 Peças Algodão', 'Lar Doce Lar', 89.9, 35, 0.08, 3100, 4.6, false],
	['Panela de Pressão Elétrica 5L Inox', 'Casa Top Oficial', 299.9, 22, 0.05, 870, 4.6, true],
	['Brinquedo Blocos de Montar 500 Peças', 'Kids Mundo', 79.9, 48, 0.09, 6400, 4.8, false],
	['Mochila Infantil Escolar com Rodinhas', 'Kids Mundo', 129.9, 27, 0.08, 1200, 4.5, false],
	['Pelúcia Urso Gigante 80cm', 'Fofuras', 99.9, 40, 0.1, 2400, 4.7, false],
	['Carrinho de Controle Remoto 4x4 Recarregável', 'Kids Mundo Oficial', 159.9, 36, 0.07, 3900, 4.6, true],
	// só aparecem pelas fontes (canais seguidos), não na busca
	['Mop Giratório com Balde e 2 Refis', 'Limpa Fácil', 69.9, 44, 0.09, 7300, 4.7, false],
	['Teclado Mecânico Gamer RGB Switch Azul', 'Gamer Zone Oficial', 189.9, 39, 0.08, 2100, 4.8, true],
	['Kit 10 Potes Herméticos de Vidro', 'Casa Top Oficial', 99.9, 37, 0.07, 5600, 4.8, true]
];
const NA_BUSCA = 12;

function produtoNode(i) {
	const p = PRODUTOS[i];
	// preço "anda" um pouco ao longo do dia para aparecerem quedas no histórico
	const oscilacao = 1 + (((new Date().getHours() + i) % 5) - 2) / 100;
	const preco = Math.round(p[2] * oscilacao * 100) / 100;
	return {
		itemId: 900000000 + i,
		shopId: 7000 + i,
		productName: p[0],
		shopName: p[1],
		imageUrl: `https://picsum.photos/seed/afiliados${i}/400/400`,
		productLink: `https://shopee.com.br/product/${7000 + i}/${900000000 + i}`,
		offerLink: `https://s.shopee.com.br/demo${i}`,
		priceMin: String(preco),
		priceMax: String(preco),
		priceDiscountRate: p[3],
		commissionRate: String(p[4]),
		commission: String(Math.round(preco * p[4] * 100) / 100),
		sales: p[5],
		ratingStar: String(p[6]),
		shopType: p[7] ? [1] : [],
		// algumas promoções terminam hoje (para a tela Relâmpago)
		periodEndTime: i % 3 === 0 ? Math.floor(Date.now() / 1000) + (2 + i) * 1800 : i % 3 === 1 ? 32503680000 : 0
	};
}

/** Respostas simuladas da Shopee Affiliate API (mesmo formato da real). */
function shopee(app, query) {
	if (query.indexOf('generateShortLink') >= 0) {
		return { generateShortLink: { shortLink: `https://s.shopee.com.br/demo${$security.randomStringWithAlphabet(8, 'abcdefghijkmnpqrstuvwxyz23456789')}` } };
	}
	if (query.indexOf('conversionReport') >= 0) return { conversionReport: { nodes: [], pageInfo: { hasNextPage: false, scrollId: '' } } };
	if (query.indexOf('productOfferV2') >= 0) {
		const m = /itemId: (\d+)/.exec(query);
		if (m) {
			const i = Number(m[1]) - 900000000;
			return { productOfferV2: { nodes: PRODUTOS[i] ? [produtoNode(i)] : [] } };
		}
		return { productOfferV2: { nodes: PRODUTOS.slice(0, NA_BUSCA).map((_, i) => produtoNode(i)), pageInfo: { page: 1, limit: 50, hasNextPage: false } } };
	}
	return {};
}

/** Respostas simuladas do WAHA: conectado, com 3 canais; envio não sai de verdade. */
/** Mercado Livre falso: catálogo pequeno com preço do anúncio ganhador. */
const PRODUTOS_ML = [
	['MLB19615296', 'Air Fryer Fritadeira Elétrica 4L Antiaderente', 279.9, 449.9],
	['MLB22118734', 'Kit 3 Camisetas Básicas Algodão Premium', 79.9, 119.9],
	['MLB18846521', 'Caixa de Som Bluetooth à Prova d’Água 20W', 149.9, 249.9],
	['MLB23387410', 'Jogo de Panelas Antiaderente 5 Peças', 189.9, 329.9]
];
function produtoMl(p) {
	const queda = 1 - (new Date().getMinutes() % 4) * 0.02;
	return {
		id: p[0],
		name: p[1],
		permalink: `https://www.mercadolivre.com.br/p/${p[0]}`,
		domain_id: 'MLB-DEMO',
		pictures: [{ url: `https://placehold.co/600x600/png?text=${encodeURIComponent(p[1].split(' ')[0])}` }],
		buy_box_winner: { item_id: 'MLB' + p[0].slice(3) + '0', price: Math.round(p[2] * queda * 100) / 100, original_price: p[3], seller_id: 1, official_store_id: null, shipping: { free_shipping: true } }
	};
}
function mercadolivre(metodo, caminho) {
	if (caminho.startsWith('/users/')) return { status: 200, json: { id: 1, nickname: 'LOJA_DEMO' } };
	if (caminho.startsWith('/products/search')) return { status: 200, json: { paging: { total: PRODUTOS_ML.length }, results: PRODUTOS_ML.map((p) => ({ id: p[0], name: p[1] })) } };
	const m = /^\/products\/(MLB\d+)/.exec(caminho);
	if (m) {
		const p = PRODUTOS_ML.find((x) => x[0] === m[1]) || [m[1], 'Produto de demonstração do Mercado Livre', 99.9, 149.9];
		return { status: 200, json: produtoMl(p) };
	}
	const i = /^\/items\/(MLB\d+)(\/sale_price)?/.exec(caminho);
	if (i) {
		if (i[2]) return { status: 404, json: {} };
		return { status: 200, json: { id: i[1], title: 'Anúncio de demonstração do Mercado Livre', price: 129.9, original_price: 199.9, status: 'active', permalink: `https://produto.mercadolivre.com.br/${i[1].replace('MLB', 'MLB-')}`, pictures: [{ secure_url: 'https://placehold.co/600x600/png?text=ML' }], seller_id: 1, shipping: { free_shipping: true } } };
	}
	return { status: 404, json: { message: 'demo' } };
}

const PRODUTOS_AMZ = [
	['B0DEMOAMZ1', 'Echo Dot 5ª geração Smart Speaker com Alexa', 379.05, 499],
	['B0DEMOAMZ2', 'Kindle 16 GB com iluminação embutida', 474.05, 599],
	['B0DEMOAMZ3', 'Air Fryer 4L Antiaderente 1500W', 299.9, 449.9],
	['B0DEMOAMZ4', 'Garrafa Térmica Inox 1L Mantém 24h', 89.9, 139.9]
];
function itemAmz(p) {
	const queda = 1 - (new Date().getMinutes() % 4) * 0.02;
	const preco = Math.round(p[2] * queda * 100) / 100;
	return {
		asin: p[0],
		detailPageURL: `https://www.amazon.com.br/dp/${p[0]}?tag=demo-20`,
		itemInfo: { title: { displayValue: p[1] }, byLineInfo: { brand: { displayValue: 'Marca Demo' } } },
		images: { primary: { large: { url: `https://placehold.co/600x600/png?text=${encodeURIComponent(p[1].split(' ')[0])}`, width: 500, height: 500 } } },
		customerReviews: { count: 1200, starRating: { value: 4.7 } },
		offersV2: {
			listings: [
				{
					isBuyBoxWinner: true,
					merchantInfo: { name: 'Amazon.com.br' },
					price: { money: { amount: preco, currency: 'BRL' }, savingBasis: { money: { amount: p[3], currency: 'BRL' } }, savings: { percentage: Math.round((1 - preco / p[3]) * 100) } }
				}
			]
		}
	};
}
/** Creators API falsa (modo demonstração). */
function amazon(operacao, corpo) {
	if (operacao === 'searchItems') return { json: { searchResult: { totalResultCount: PRODUTOS_AMZ.length, items: PRODUTOS_AMZ.map(itemAmz) } } };
	if (operacao === 'getItems') {
		const asin = ((corpo && corpo.itemIds) || [])[0] || 'B0DEMOAMZ1';
		const p = PRODUTOS_AMZ.find((x) => x[0] === asin) || [asin, 'Produto de demonstração da Amazon', 99.9, 149.9];
		return { json: { itemsResult: { items: [itemAmz(p)] } } };
	}
	return { naoEncontrado: true, json: {} };
}

function waha(metodo, caminho) {
	if (/\/api\/sessions\/[^/]+$/.test(caminho) && metodo === 'GET') {
		return { status: 200, json: { name: 'default', status: 'WORKING', me: { id: '5500000000000@c.us', pushName: 'Demonstração' } } };
	}
	if (/\/groups$/.test(caminho)) return { status: 200, json: [] };
	if (/\/channels$/.test(caminho)) {
		return {
			status: 200,
			json: [
				{ id: '120363000000000101@newsletter', name: 'Achadinhos Tech', role: 'OWNER' },
				{ id: '120363000000000102@newsletter', name: 'Achadinhos Lar', role: 'OWNER' },
				{ id: '120363000000000103@newsletter', name: 'Achadinhos Kids', role: 'OWNER' },
				{ id: '120363000000000201@newsletter', name: 'Achados do Zé (concorrente)', role: 'SUBSCRIBER' },
				{ id: '120363000000000202@newsletter', name: 'Promo Relâmpago BR', role: 'SUBSCRIBER' }
			]
		};
	}
	if (/\/messages/.test(caminho)) {
		const agora = Math.floor(Date.now() / 1000);
		// um produto que só existe na fonte + um que já é oferta
		const i = NA_BUSCA + ((new Date().getMinutes() + caminho.length) % (PRODUTOS.length - NA_BUSCA));
		const j = (new Date().getMinutes() + 3) % NA_BUSCA;
		return {
			status: 200,
			json: [
				{ id: 'd1', timestamp: agora - 900, body: `🔥 ${PRODUTOS[i][0]}\nCupom: DEMO10\nhttps://shopee.com.br/product/${7000 + i}/${900000000 + i}` },
				{ id: 'd2', timestamp: agora - 300, body: `⚡ Achado: https://shopee.com.br/x-i.${7000 + j}.${900000000 + j}` }
			]
		};
	}
	if (/\/auth\/request-code$/.test(caminho)) return { status: 200, json: { code: 'DEMO1234' } };
	if (/check-exists/.test(caminho)) {
		const tel = (/phone=(\d+)/.exec(caminho) || [])[1] || '5511999999999';
		return { status: 200, json: { numberExists: true, chatId: tel + '@c.us' } };
	}
	if (/\/channels\//.test(caminho)) return { status: 200, json: { id: '120363000000000104@newsletter', name: 'Canal de demonstração', role: 'OWNER' } };
	if (caminho === '/api/sendText' || caminho === '/api/sendImage' || caminho === '/api/send/link-custom-preview') return { status: 201, json: { id: 'demo_' + Date.now() } };
	if (/auth\/qr/.test(caminho)) return { status: 404, json: { message: 'Demonstração: já conectado' } };
	return { status: 200, json: {} };
}

function popular(app) {
	const u = require(`${__hooks}/lib/util.js`);
	if (app.countRecords('ofertas') > 0) return false;
	const cfg = u.config(app);
	cfg.set('nome_empresa', cfg.getString('nome_empresa') || 'Achadinhos (demonstração)');
	cfg.set('shopee_app_id', 'demo');
	app.save(cfg);
	u.salvarSegredo(app, 'shopee_secret', 'demo');

	// ofertas
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const lista = require(`${__hooks}/lib/plataformas/shopee.js`).buscarOfertas(app, { palavra: '', limite: 50 }).ofertas;
	const ids = [];
	for (const o of lista) ids.push(ofertas.gravar(app, o, { origem: 'busca' }).rec.id);

	// canais e categorias → canal
	const col = app.findCollectionByNameOrId('grupos');
	const canais = {};
	for (const [id, nome] of [
		['120363000000000101@newsletter', 'Achadinhos Tech'],
		['120363000000000102@newsletter', 'Achadinhos Lar'],
		['120363000000000103@newsletter', 'Achadinhos Kids']
	]) {
		const g = new Record(col);
		g.set('chat_id', id);
		g.set('nome', nome);
		g.set('tipo', 'canal');
		g.set('ativo', true);
		app.save(g);
		canais[nome.split(' ')[1]] = g;
	}
	for (const c of app.findRecordsByFilter('categorias', '', '', 50, 0)) {
		if (canais[c.getString('nome')]) {
			c.set('destinos', [canais[c.getString('nome')].id]);
			app.save(c);
		}
	}

	// uma fonte (canal de outro afiliado que a conta segue)
	const fonte = new Record(app.findCollectionByNameOrId('fontes'));
	fonte.set('chat_id', '120363000000000201@newsletter');
	fonte.set('nome', 'Achados do Zé (concorrente)');
	fonte.set('tipo', 'canal');
	fonte.set('ativa', true);
	fonte.set('importadas', 0);
	app.save(fonte);

	// histórico de 14 dias: posts enviados, cliques e vendas
	const fila = require(`${__hooks}/lib/fila.js`);
	const agora = Date.now();
	const db = app.db();
	let n = 0;
	for (const id of ids) {
		const of = app.findRecordById('ofertas', id);
		if (!of.getString('categoria')) continue;
		let destinos;
		try {
			destinos = fila.destinosDaCategoria(app, of);
		} catch (_) {
			continue;
		}
		const grupo = app.findRecordById('grupos', destinos[0]);
		const quando = new Date(agora - (1 + (n % 13)) * 86400000 - (n % 7) * 3600000);
		const montado = fila.montarTexto(app, of, grupo, {});
		const p = new Record(app.findCollectionByNameOrId('posts'));
		p.set('oferta', of.id);
		p.set('grupo', grupo.id);
		p.set('texto', montado.texto);
		p.set('texto_base', montado.base);
		p.set('variacao', montado.variacao);
		p.set('modelo', montado.modelo ? montado.modelo.id : '');
		p.set('link', montado.link.rec.id);
		p.set('agendado_para', u.dataPB(quando));
		p.set('enviado_em', u.dataPB(quando));
		p.set('status', 'enviado');
		app.save(p);
		of.set('status', 'aprovada');
		app.save(of);
		const cliques = 15 + ((n * 37) % 60);
		const link = montado.link.rec;
		for (let k = 0; k < cliques; k++) {
			const c = new Record(app.findCollectionByNameOrId('cliques'));
			c.set('link', link.id);
			c.set('oferta', of.id);
			c.set('grupo', grupo.id);
			c.set('dispositivo', k % 5 === 0 ? 'computador' : 'celular');
			app.save(c);
			const dia = new Date(quando.getTime() + ((k % 48) * 3600000) / 2);
			db.newQuery('UPDATE cliques SET created = {:d} WHERE id = {:id}').bind({ d: u.dataPB(Math.min(dia.getTime(), agora)), id: c.id }).execute();
		}
		link.set('cliques', cliques);
		app.save(link);
		const vendas = Math.floor(cliques / 18);
		for (let k = 0; k < vendas; k++) {
			const v = new Record(app.findCollectionByNameOrId('vendas'));
			v.set('chave', `demo:${of.id}:${k}`);
			v.set('plataforma', 'shopee');
			v.set('pedido_id', `DEMO${n}${k}`);
			// compras da última semana ainda pendentes (a Shopee só conclui depois da entrega)
			v.set('status', k === 0 && n % 4 === 0 ? 'CANCELLED' : agora - quando.getTime() < 7 * 86400000 ? 'PENDING' : 'COMPLETED');
			v.set('cancelada', k === 0 && n % 4 === 0);
			v.set('data_compra', u.dataPB(quando.getTime() + 3 * 3600000));
			v.set('item_id', of.getString('item_id'));
			v.set('item_nome', of.getString('titulo'));
			v.set('qtd', 1);
			v.set('valor', of.getFloat('preco'));
			v.set('comissao', of.getFloat('comissao_valor'));
			v.set('sub_id', 'g' + grupo.id);
			v.set('grupo', grupo.id);
			v.set('oferta', of.id);
			app.save(v);
		}
		n++;
	}
	// e algumas na fila para hoje
	let fila_ = 0;
	for (const id of ids.slice(0, 4)) {
		try {
			fila_ += fila.agendar(app, null, id, { grupos: [], quando: 'proximo', forcar: true }).criados.length;
		} catch (_) {}
	}
	console.log(`[demo] instância preenchida: ${ids.length} ofertas, ${n} posts enviados, ${fila_} na fila`);
	return true;
}

module.exports = { ativo, shopee, waha, mercadolivre, amazon, popular };
