import { createHash } from 'node:crypto';
/**
 * Dublês de teste da Shopee Affiliate API e do WAHA, para rodar o fluxo
 * completo sem credenciais reais (usado por tests/api.test.mjs).
 *
 *   node tests/mock-servicos.mjs   → escuta em 127.0.0.1:8787
 *
 * A Shopee falsa confere a assinatura exatamente como a real
 * (sha256(appId + timestamp + payload + secret)) com APP_ID=123 / SECRET=segredo.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORTA = Number(process.env.MOCK_PORT || 8787);
const APP_ID = '123';
const SECRET = 'segredo';
// horário de referência das mensagens das fontes (fixo durante o teste)
const AGORA_FONTES = Math.floor(Date.now() / 1000);

export const estado = {
	enviados: [],
	sessao: 'WORKING',
	falharEnvio: 0,
	precoFone: '59.9',
	precoPanela: '299',
	subIdVenda: '',
	ntfy: []
};

const produtos = [
	{
		itemId: 22334455667,
		shopId: 111222,
		productName: 'Fone Bluetooth TWS com Case',
		productCatIds: [100636, 100637, 100640],
		shopName: 'Loja Som',
		imageUrl: 'https://cf.shopee.com.br/file/fone.jpg',
		productLink: 'https://shopee.com.br/product/111222/22334455667',
		offerLink: 'https://s.shopee.com.br/longo1',
		priceMin: '59.9',
		priceMax: '59.9',
		priceDiscountRate: 40,
		commissionRate: '0.08',
		commission: '4.79',
		sales: 1520,
		ratingStar: '4.8'
	},
	{
		itemId: 99887766554,
		shopId: 333444,
		productName: 'Panela de Pressão Elétrica 5L',
		productCatIds: [100700, 100701],
		shopName: 'Casa Top',
		imageUrl: 'https://cf.shopee.com.br/file/panela.jpg',
		productLink: 'https://shopee.com.br/product/333444/99887766554',
		offerLink: 'https://s.shopee.com.br/longo2',
		priceMin: '299',
		priceMax: '299',
		priceDiscountRate: 10,
		commissionRate: '0.05',
		commission: '14.95',
		sales: 87,
		ratingStar: '4.6',
		// a Shopee manda 01/01/3000 para item sem prazo de promoção
		periodEndTime: 32503680000
	}
];

function json(res, status, corpo) {
	res.writeHead(status, { 'Content-Type': 'application/json' });
	res.end(JSON.stringify(corpo));
}

function shopee(req, res, corpo) {
	const auth = req.headers['authorization'] || '';
	const m = /^SHA256 Credential=(\w+), Timestamp=(\d+), Signature=([a-f0-9]{64})$/.exec(auth);
	if (!m)
		return json(res, 200, {
			errors: [{ message: 'Invalid Authorization Header', extensions: { code: 10020 } }]
		});
	const esperado = crypto
		.createHash('sha256')
		.update(m[1] + m[2] + corpo + SECRET)
		.digest('hex');
	if (m[1] !== APP_ID || m[3] !== esperado)
		return json(res, 200, {
			errors: [{ message: 'Invalid Signature', extensions: { code: 10020 } }]
		});
	const { query } = JSON.parse(corpo);
	if (query.includes('generateShortLink')) {
		const sub = /subIds: \["([^"]+)"/.exec(query);
		return json(res, 200, {
			data: { generateShortLink: { shortLink: `https://s.shopee.com.br/af${sub ? sub[1] : ''}` } }
		});
	}
	if (query.includes('conversionReport')) {
		const nodes = estado.subIdVenda
			? [
					{
						purchaseTime: Math.floor(Date.now() / 1000) - 3600,
						clickTime: Math.floor(Date.now() / 1000) - 7200,
						conversionId: 9001,
						totalCommission: '4.79',
						utmContent: `${estado.subIdVenda}----`,
						orders: [
							{
								orderId: 'PED1',
								orderStatus: estado.vendaConcluida ? 'COMPLETED' : 'PENDING',
								items: [
									{
										itemId: 22334455667,
										itemName: 'Fone Bluetooth TWS com Case',
										itemPrice: '59.9',
										qty: 1,
										itemTotalCommission: '4.79'
									}
								]
							}
						]
					},
					{
						purchaseTime: Math.floor(Date.now() / 1000) - 1800,
						clickTime: Math.floor(Date.now() / 1000) - 3000,
						conversionId: 9002,
						totalCommission: '0',
						utmContent: 'outro',
						orders: [
							{
								orderId: 'PED2',
								orderStatus: 'CANCELLED',
								items: [
									{
										itemId: 99887766554,
										itemName: 'Panela',
										itemPrice: '299',
										qty: 1,
										itemTotalCommission: '14.95'
									}
								]
							}
						]
					}
				]
			: [];
		return json(res, 200, {
			data: { conversionReport: { nodes, pageInfo: { hasNextPage: false, scrollId: '' } } }
		});
	}
	// como a API real com uma categoria que ela não aceita
	if (query.includes('productOfferV2') && /productCatId: \d/.test(query) && estado.catErro) {
		return json(res, 200, {
			errors: [
				{
					message: 'error [10000]: System Error',
					extensions: { code: 10000, message: 'System Error' }
				}
			]
		});
	}
	// produto que quebra um campo extra do lado da Shopee: "System Error" genérico, sem citar o campo
	if (query.includes('productOfferV2') && estado.erroCampos && /\bproductCatIds\b/.test(query)) {
		return json(res, 200, {
			errors: [
				{
					message: 'error [10000]: System Error',
					extensions: { code: 10000, message: 'System Error' }
				}
			]
		});
	}
	// palavras que a Shopee recusa de qualquer jeito
	if (
		query.includes('productOfferV2') &&
		(estado.palavrasErro || []).some((p) => query.includes(`keyword: ${JSON.stringify(p)}`))
	) {
		return json(res, 200, {
			errors: [
				{
					message: 'error [10000]: System Error',
					extensions: { code: 10000, message: 'System Error' }
				}
			]
		});
	}
	// a API real também responde 10000 em algumas combinações de ordem + palavra e em páginas fundas
	if (
		query.includes('productOfferV2') &&
		estado.ordemErro &&
		query.includes('keyword:') &&
		!/sortType: 1\b/.test(query)
	) {
		return json(res, 200, {
			errors: [
				{
					message: 'error [10000]: System Error',
					extensions: { code: 10000, message: 'System Error' }
				}
			]
		});
	}
	if (query.includes('productOfferV2') && query.includes('keyword: "lote"')) {
		// catálogo grande: 30 por página, 4 páginas; respeita productCatId
		const pg = Number((/page: (\d+)/.exec(query) || [])[1] || 1);
		if (estado.paginaErroDe && pg >= estado.paginaErroDe) {
			return json(res, 200, {
				errors: [
					{
						message: 'error [10000]: System Error',
						extensions: { code: 10000, message: 'System Error' }
					}
				]
			});
		}
		const cat = (/productCatId: (\d+)/.exec(query) || [])[1];
		const nodes = [];
		for (let i = 0; i < 30; i++) {
			const n = pg * 1000 + i;
			const c = cat ? Number(cat) : i % 2 ? 11059988 : 11059974;
			nodes.push({
				...produtos[0],
				itemId: 5000000 + n,
				shopId: 777,
				productName: `Produto lote ${n}`,
				productCatIds: [c, c + 1],
				productLink: `https://shopee.com.br/product/777/${5000000 + n}`
			});
		}
		return json(res, 200, {
			data: { productOfferV2: { nodes, pageInfo: { page: pg, limit: 30, hasNextPage: pg < 4 } } }
		});
	}
	if (query.includes('productOfferV2')) {
		const item = /itemId: (\d+)/.exec(query);
		produtos[0].priceMin = estado.precoFone;
		produtos[1].priceMin = estado.precoPanela;
		const nodes = item ? produtos.filter((p) => String(p.itemId) === item[1]) : produtos;
		return json(res, 200, {
			data: { productOfferV2: { nodes, pageInfo: { page: 1, limit: 30, hasNextPage: false } } }
		});
	}
	return json(res, 200, { errors: [{ message: 'query desconhecida' }] });
}

function waha(req, res, corpo) {
	if (req.headers['x-api-key'] !== 'chave-waha') return json(res, 401, { message: 'Unauthorized' });
	const url = req.url;
	if (url === '/api/sessions/reserva' && req.method === 'GET') {
		return json(res, 200, {
			name: 'reserva',
			status: estado.sessaoReserva || 'STOPPED',
			me: { id: '5581888888888@c.us', pushName: 'Reserva' }
		});
	}
	if (url === '/api/sessions/default' && req.method === 'GET') {
		return json(res, 200, {
			name: 'default',
			status: estado.sessao,
			me: estado.sessao === 'WORKING' ? { id: '5581999999999@c.us', pushName: 'Ofertas' } : null
		});
	}
	if (url === '/api/default/groups')
		return json(res, 200, [
			{ id: { _serialized: '120363000000000001@g.us' }, subject: 'Ofertas VIP' },
			{ id: '120363000000000002@g.us', name: 'Casa & Cozinha' },
			...(estado.gruposExtras || [])
		]);
	// convite de grupo: só o código GrupoAchados12345 existe
	if (url.startsWith('/api/default/groups/join-info')) {
		if (!url.includes('code=GrupoAchados12345')) return json(res, 404, { message: 'not found' });
		return json(res, 200, { JID: '120363000000000077@g.us', Name: 'Achadinhos da Galera' });
	}
	if (url === '/api/default/groups/join') {
		const b = JSON.parse(corpo);
		if (b.code !== 'GrupoAchados12345') return json(res, 404, { message: 'not found' });
		estado.entrouNoGrupo = (estado.entrouNoGrupo || 0) + 1;
		estado.gruposExtras = [
			...(estado.gruposExtras || []),
			{ id: '120363000000000077@g.us', subject: 'Achadinhos da Galera' }
		];
		return json(res, 200, { id: '120363000000000077@g.us' });
	}
	// canal com muitas ofertas de uma vez (35 links): a leitura continua de onde parou
	if (url.startsWith('/api/default/chats/muitos%40newsletter/messages')) {
		const agora = AGORA_FONTES; // fixo: reler não pode "rejuvenescer" as mensagens
		return json(
			res,
			200,
			Array.from({ length: 35 }, (_, i) => ({
				id: 'mm' + i,
				timestamp: agora - 3000 + i * 60,
				body: `Oferta ${i + 1}: https://shopee.com.br/product/333444/99887766554?m=${i}`
			}))
		);
	}
	// mensagens do grupo de achadinhos (fonte): a panela (já é oferta, com fonte e cupom)
	if (url.startsWith('/api/default/chats/120363000000000077%40g.us/messages')) {
		const agora = AGORA_FONTES; // fixo: reler não pode "rejuvenescer" as mensagens
		return json(res, 200, [
			{
				id: 'g1',
				timestamp: agora - 200,
				body: 'Panela baratinha! https://shopee.com.br/product/333444/99887766554'
			}
		]);
	}
	if (url === '/api/default/channels')
		return json(res, 200, [
			{ id: '120363999999999999@newsletter', name: 'Canal Ofertas', role: 'OWNER' },
			{ id: 'x@newsletter', name: 'Canal de outro', role: 'SUBSCRIBER' }
		]);
	if (url === '/api/default/channels/0029VaPromo123')
		return json(res, 200, {
			id: '120363888888888888@newsletter',
			name: 'Achadinhos Oficial',
			role: 'OWNER'
		});
	if (url === '/api/default/channels/0029VaAlheio99')
		return json(res, 200, {
			id: '120363777777777777@newsletter',
			name: 'Canal de outro',
			role: 'SUBSCRIBER'
		});
	if (
		url.startsWith('/api/default/chats/x%40newsletter/messages') ||
		url.startsWith('/api/default/chats/x@newsletter/messages')
	) {
		const agora = AGORA_FONTES; // fixo: reler não pode "rejuvenescer" as mensagens
		return json(res, 200, [
			{
				id: 'antiga',
				timestamp: agora - 3 * 86400,
				body: 'velha https://shopee.com.br/product/111222/22334455667'
			},
			{
				id: 'm1',
				timestamp: agora - 600,
				body: '🔥 Panela top!\n🎟️ Cupom: ACHEI10\nhttps://shopee.com.br/Panela-de-Pressao-i.333444.99887766554?smtt=0.0.9'
			},
			{
				id: 'm2',
				timestamp: agora - 300,
				body: '📦 Kindle na Amazon https://amzn.to/abc e de novo a panela https://shopee.com.br/product/333444/99887766554'
			},
			{ id: 'm3', timestamp: agora - 120, body: 'Bom dia, pessoal! Sem link hoje.' }
		]);
	}
	if (url === '/api/startTyping' || url === '/api/stopTyping') {
		const b = JSON.parse(corpo || '{}');
		if (String(b.chatId).endsWith('@newsletter')) estado.digitandoEmCanal = true;
		return json(res, 200, {});
	}
	// sessão FAILED: /start não faz nada (como no WAHA); /restart volta a funcionar se o login ainda vale; /logout limpa e gera QR
	if (url === '/api/sessions/default/start' && req.method === 'POST') {
		estado.chamadasSessao = (estado.chamadasSessao || []).concat('start');
		if (estado.sessao === 'STOPPED') estado.sessao = 'SCAN_QR_CODE';
		return json(res, 201, { name: 'default', status: estado.sessao });
	}
	if (url === '/api/sessions/default/restart' && req.method === 'POST') {
		estado.chamadasSessao = (estado.chamadasSessao || []).concat('restart');
		// presoIniciando: o WhatsApp não termina de carregar (só login novo resolve)
		estado.sessao = estado.presoIniciando
			? 'STARTING'
			: estado.loginInvalido
				? 'FAILED'
				: 'WORKING';
		return json(res, 201, { name: 'default', status: estado.sessao });
	}
	if (url === '/api/sessions/default/logout' && req.method === 'POST') {
		estado.chamadasSessao = (estado.chamadasSessao || []).concat('logout');
		estado.loginInvalido = false;
		estado.presoIniciando = false;
		estado.sessao = 'SCAN_QR_CODE';
		return json(res, 201, { name: 'default', status: estado.sessao });
	}
	if (url.startsWith('/api/contacts/check-exists')) {
		const tel = new URL('http://x' + url).searchParams.get('phone') || '';
		if (tel.endsWith('0000')) return json(res, 200, { numberExists: false });
		// como o WhatsApp real: número antigo sem o 9 depois do DDD
		return json(res, 200, {
			numberExists: true,
			chatId: tel.replace(/^(55\d{2})9(\d{8})$/, '$1$2') + '@c.us'
		});
	}
	// mensagens de um chat nosso: o que foi enviado para ele (conferência anti-repetição)
	{
		const m = /^\/api\/[^/]+\/chats\/([^/]+)\/messages/.exec(url);
		if (m) {
			const chat = decodeURIComponent(m[1]);
			return json(
				res,
				200,
				estado.enviados
					.filter((e) => e.chatId === chat)
					.map((e, i) => ({ id: 'e' + i, timestamp: e.em || 0, fromMe: true, body: e.text || '' }))
			);
		}
	}
	if (url === '/api/send/link-custom-preview') {
		const b = JSON.parse(corpo);
		estado.enviados.push({ ...b, previa: b.preview, em: Math.floor(Date.now() / 1000) });
		// como o WAHA demorando com a foto em alta: a mensagem SAI, mas a resposta é erro
		if (estado.previaSaiComErro > 0) {
			estado.previaSaiComErro--;
			return json(res, 500, { message: 'timeout baixando a imagem' });
		}
		// como o WhatsApp às vezes faz: a mensagem sai só com a miniatura pequena
		const semHQ = estado.previaSemHQ > 0;
		if (semHQ) estado.previaSemHQ--;
		return json(res, 201, {
			id: { _serialized: 'true_' + b.chatId + '_LNK' + estado.enviados.length },
			_data: {
				Message: {
					extendedTextMessage: semHQ
						? { text: b.text, JPEGThumbnail: 'AAAA' }
						: { text: b.text, JPEGThumbnail: 'AAAA', thumbnailDirectPath: '/o1/v/t62' }
				}
			}
		});
	}
	if (url === '/api/sendImage') {
		const b = JSON.parse(corpo);
		estado.enviados.push({ ...b, text: b.caption, imagem: b.file && b.file.url });
		return json(res, 201, {
			id: { _serialized: 'true_' + b.chatId + '_IMG' + estado.enviados.length }
		});
	}
	if (url === '/api/sendText') {
		if (estado.falharEnvio > 0) {
			estado.falharEnvio--;
			return json(res, 500, { message: 'falha simulada' });
		}
		const b = JSON.parse(corpo);
		estado.enviados.push({ ...b, em: Math.floor(Date.now() / 1000) });
		return json(res, 201, {
			id: { _serialized: 'true_' + b.chatId + '_MSG' + estado.enviados.length }
		});
	}
	if (url === '/api/default/auth/request-code' && req.method === 'POST') {
		if (estado.sessao !== 'SCAN_QR_CODE')
			return json(res, 422, {
				statusCode: 422,
				message: `Can request code only in SCAN_QR_CODE status. The current status is ${estado.sessao}`
			});
		const b = JSON.parse(corpo || '{}');
		estado.pareamento = b.phoneNumber;
		return json(res, 201, { code: 'ABCD1234' });
	}
	if (url.startsWith('/api/default/auth/qr'))
		return json(res, 200, { mimetype: 'image/png', data: 'iVBORw0KGgo=' });
	return json(res, 404, { message: 'not found ' + url });
}

/** API do Mercado Livre falsa (OAuth + itens + catálogo). */
function mercadoLivre(req, res, corpo) {
	const url = req.url.slice(3);
	estado.ml = estado.ml || { refreshes: 0, chamadas: [] };
	if (url === '/oauth/token' && req.method === 'POST') {
		const f = Object.fromEntries(new URLSearchParams(corpo));
		if (f.client_id !== 'app-ml' || f.client_secret !== 'segredo-ml')
			return json(res, 401, { error: 'invalid_client', message: 'invalid client' });
		if (
			f.grant_type === 'authorization_code' &&
			f.code === 'code-ok' &&
			/\/api\/app\/ml\/callback$/.test(f.redirect_uri)
		) {
			// PKCE: o desafio enviado na autorização tem de bater com o verifier
			const desafio = createHash('sha256')
				.update(f.code_verifier || '')
				.digest('base64url');
			if (estado.mlDesafio && desafio !== estado.mlDesafio)
				return json(res, 400, { error: 'invalid_grant', message: 'code_verifier inválido' });
			return json(res, 200, {
				access_token: 'at-1',
				refresh_token: 'rt-1',
				expires_in: 21600,
				user_id: 99
			});
		}
		if (f.grant_type === 'refresh_token' && f.refresh_token === 'rt-' + (estado.ml.refreshes + 1)) {
			estado.ml.refreshes++;
			const n = estado.ml.refreshes + 1;
			return json(res, 200, {
				access_token: 'at-' + n,
				refresh_token: 'rt-' + n,
				expires_in: 21600,
				user_id: 99
			});
		}
		return json(res, 400, { error: 'invalid_grant', message: 'invalid grant' });
	}
	const auth = req.headers['authorization'] || '';
	const valido =
		auth === 'Bearer at-' + (estado.ml.refreshes + 1) &&
		!(estado.mlExpirar && estado.ml.refreshes === 0);
	estado.ml.chamadas.push(url);
	if (!valido) return json(res, 401, { message: 'invalid access token' });
	if (url === '/users/me') return json(res, 200, { id: 99, nickname: 'AFILIADO_TESTE' });
	if (url.startsWith('/users/')) return json(res, 200, { id: 7, nickname: 'LOJA_ML' });
	if (url === '/items/MLB3846018133') {
		return json(res, 200, {
			id: 'MLB3846018133',
			title: 'Fone Bluetooth ML Pro',
			price: 200,
			original_price: null,
			status: 'active',
			permalink: 'https://produto.mercadolivre.com.br/MLB-3846018133-fone-bluetooth-ml-pro-_JM',
			pictures: [{ secure_url: 'https://http2.mlstatic.com/fone.jpg' }],
			seller_id: 7,
			official_store_id: 55,
			category_id: 'MLB3697',
			shipping: { free_shipping: true }
		});
	}
	if (url.startsWith('/items/MLB3846018133/sale_price'))
		return json(res, 200, { amount: Number(estado.precoMl || 139.9), regular_amount: 200 });
	if (url.startsWith('/items/')) return json(res, 404, { message: 'not found' });
	if (url.startsWith('/products/search')) {
		const q = new URL('http://x' + url).searchParams.get('q') || '';
		return json(res, 200, {
			paging: { total: q ? 1 : 0 },
			results: q ? [{ id: 'MLB19615296', name: 'Air Fryer 4L' }] : []
		});
	}
	if (url === '/products/MLB19615296') {
		return json(res, 200, {
			id: 'MLB19615296',
			name: 'Air Fryer Fritadeira 4L',
			permalink: 'https://www.mercadolivre.com.br/air-fryer/p/MLB19615296',
			domain_id: 'MLB-AIR_FRYERS',
			pictures: [{ url: 'https://http2.mlstatic.com/air.jpg' }],
			buy_box_winner: {
				item_id: 'MLB5550001',
				price: 279.9,
				original_price: 449.9,
				seller_id: 7,
				shipping: { free_shipping: false }
			}
		});
	}
	return json(res, 404, { message: 'not found ' + url });
}

export function iniciar() {
	const srv = http.createServer((req, res) => {
		let corpo = '';
		req.on('data', (c) => (corpo += c));
		req.on('end', () => {
			if (req.url === '/_estado') return json(res, 200, estado);
			if (req.url === '/_controle' && req.method === 'POST') {
				Object.assign(estado, JSON.parse(corpo));
				return json(res, 200, estado);
			}
			if (req.url === '/graphql') return shopee(req, res, corpo);
			if (req.url.startsWith('/ml/')) return mercadoLivre(req, res, corpo);
			// API do Claude falsa
			if (req.url === '/v1/messages') {
				if (req.headers['x-api-key'] !== 'sk-teste')
					return json(res, 401, {
						type: 'error',
						error: { type: 'authentication_error', message: 'invalid x-api-key' }
					});
				const b = JSON.parse(corpo);
				estado.ia = estado.ia || [];
				estado.ia.push({ body: b, beta: req.headers['anthropic-beta'] || '' });
				// Tarefas do agente operador: responde JSON
				const pergunta = JSON.stringify(b.messages || []);
				const tarefa = (pergunta.match(/\[tarefa:(\w+)\]/) || [])[1];
				if (tarefa) {
					estado.agenteIa = estado.agenteIa || [];
					estado.agenteIa.push(tarefa);
					let resposta = {};
					if (estado.agenteIaQuebrada) {
						resposta = 'não sei responder em JSON';
					} else if (tarefa === 'palavras') {
						const cat = (pergunta.match(/\\"categoria\\":\\"([a-z0-9]{15})\\"/) || [])[1];
						resposta = { buscas: [{ categoria: cat, palavra: 'fone agente' }] };
					} else if (tarefa === 'categorizar') {
						const cat = (pergunta.match(/Categorias: \[\{\\"id\\":\\"([a-z0-9]{15})\\"/) || [])[1];
						const prods = pergunta.split('Produtos:')[1] || '';
						const ids = [...prods.matchAll(/\\"id\\":\\"([a-z0-9]{15})\\"/g)].map((m) => m[1]);
						resposta = { itens: ids.map((id) => ({ id, categoria: cat })) };
					} else if (tarefa === 'escolher') {
						const ids = [...pergunta.matchAll(/\\"id\\":\\"([a-z0-9]{15})\\"/g)].map((m) => m[1]);
						resposta = {
							ordem: ids.reverse(),
							observacao: 'Escolhi as de maior desconto primeiro (teste).'
						};
					}
					return json(res, 200, {
						id: 'msg_agente',
						type: 'message',
						role: 'assistant',
						model: b.model,
						stop_reason: 'end_turn',
						content: [
							{
								type: 'text',
								text:
									typeof resposta === 'string'
										? resposta
										: '```json\n' + JSON.stringify(resposta) + '\n```'
							}
						],
						usage: { input_tokens: 900, output_tokens: 120 }
					});
				}
				return json(res, 200, {
					id: 'msg_teste',
					type: 'message',
					role: 'assistant',
					model: b.model,
					stop_reason: 'end_turn',
					content: [
						{ type: 'thinking', thinking: '' },
						{
							type: 'text',
							text: '🤖 *{titulo}* por apenas *{preco}*\nCorre!\n{link}\n_Preço pode mudar._'
						}
					],
					usage: { input_tokens: 500, output_tokens: 80 }
				});
			}
			// Amazon Creators API falsa: token (Login with Amazon, JSON) + catálogo
			if (req.url === '/amazon/token') {
				const b = JSON.parse(corpo || '{}');
				estado.amazonTokens = (estado.amazonTokens || 0) + 1;
				if (b.client_id !== 'amzn-cred' || b.client_secret !== 'amzn-segredo')
					return json(res, 400, {
						error: 'invalid_client',
						error_description: 'Client authentication failed'
					});
				if (b.grant_type !== 'client_credentials' || b.scope !== 'creatorsapi::default')
					return json(res, 400, { error: 'invalid_scope' });
				return json(res, 200, {
					access_token: 'amzn-token',
					token_type: 'bearer',
					expires_in: 3600
				});
			}
			if (req.url.startsWith('/amazon/catalog/v1/')) {
				const b = JSON.parse(corpo || '{}');
				estado.amazon = estado.amazon || [];
				estado.amazon.push({ url: req.url, body: b, mp: req.headers['x-marketplace'] });
				if (req.headers.authorization !== 'Bearer amzn-token')
					return json(res, 401, { type: 'UnauthorizedException', message: 'expired token' });
				if (req.headers['x-marketplace'] !== 'www.amazon.com.br' || b.partnerTag !== 'loja-20')
					return json(res, 400, { type: 'ValidationException', message: 'partnerTag inválida' });
				if (estado.amazonInvalido)
					return json(res, 403, {
						type: 'AccessDeniedException',
						reason: 'InvalidAssociate',
						message: 'not eligible'
					});
				const item = (asin, titulo, preco, de, extra = {}) => ({
					asin,
					detailPageURL: `https://www.amazon.com.br/dp/${asin}?tag=loja-20`,
					itemInfo: { title: { displayValue: titulo } },
					images: {
						primary: { large: { url: `https://m.media-amazon.com/images/I/${asin}.jpg` } }
					},
					customerReviews: { count: 900, starRating: { value: 4.6 } },
					offersV2: {
						listings: [
							{
								isBuyBoxWinner: false,
								merchantInfo: { name: 'Outra Loja' },
								price: { money: { amount: preco + 50 } }
							},
							{
								isBuyBoxWinner: true,
								merchantInfo: { name: 'Amazon.com.br' },
								price: {
									money: { amount: preco, currency: 'BRL' },
									savingBasis: { money: { amount: de, currency: 'BRL' } },
									savings: { percentage: Math.round((1 - preco / de) * 100) }
								},
								...extra
							}
						]
					}
				});
				if (req.url === '/amazon/catalog/v1/searchItems') {
					if (!b.keywords)
						return json(res, 400, { type: 'ValidationException', message: 'keywords' });
					return json(res, 200, {
						searchResult: {
							totalResultCount: 3,
							items: [
								item('B0AMZFONE1', 'Fone Bluetooth Amazon Basics', 99.9, 199.9),
								item('B0AMZCAFE2', 'Cafeteira Expresso 20 bar', 449, 499),
								{ asin: 'B0SEMOFERT', itemInfo: { title: { displayValue: 'Sem oferta' } } }
							]
						}
					});
				}
				if (req.url === '/amazon/catalog/v1/getItems') {
					const asin = (b.itemIds || [])[0];
					if (asin === 'B0SUMIU000')
						return json(res, 404, { type: 'ResourceNotFoundException', message: 'not found' });
					const preco = estado.amazonPreco || 89.9;
					return json(res, 200, {
						itemsResult: {
							items: [
								item(asin, 'Echo Dot 5ª geração', preco, 399, {
									dealDetails: { endTime: '2099-01-01T00:00:00Z', badge: 'Oferta relâmpago' }
								})
							]
						}
					});
				}
				return json(res, 404, {});
			}
			// OpenRouter falso (chat/completions no formato da OpenAI + lista pública de modelos)
			if (req.url.startsWith('/openrouter/api/v1/')) {
				if (req.url === '/openrouter/api/v1/models') {
					return json(res, 200, {
						data: [
							{
								id: 'openai/gpt-5-mini',
								name: 'OpenAI: GPT-5 Mini',
								created: 1754000000,
								pricing: { prompt: '0.00000025', completion: '0.000002' },
								architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }
							},
							{
								id: 'meta-llama/llama-3.3-70b-instruct:free',
								name: 'Meta: Llama 3.3 70B Instruct (free)',
								created: 1733000000,
								pricing: { prompt: '0', completion: '0' },
								architecture: { input_modalities: ['text'], output_modalities: ['text'] }
							},
							{
								id: 'google/gemini-2.5-flash-image',
								name: 'Google: Nano Banana',
								created: 1756000000,
								pricing: { prompt: '0.0000003', completion: '0.0000025' },
								architecture: {
									input_modalities: ['text', 'image'],
									output_modalities: ['image', 'text']
								}
							},
							{
								id: 'openai/gpt-image-1',
								name: 'OpenAI: GPT Image',
								created: 1757000000,
								pricing: { prompt: '0.000005', completion: '0.00004' },
								architecture: { input_modalities: ['text'], output_modalities: ['image'] }
							}
						]
					});
				}
				if (req.headers['authorization'] !== 'Bearer sk-or-teste')
					return json(res, 401, { error: { message: 'No auth credentials found', code: 401 } });
				if (req.url === '/openrouter/api/v1/chat/completions') {
					const b = JSON.parse(corpo);
					if (b.model === 'x/sumiu')
						return json(res, 400, {
							error: { message: 'x/sumiu is not a valid model ID', code: 400 }
						});
					if (estado.openrouterSemCredito)
						return json(res, 402, {
							error: {
								message: 'This request requires more credits, or fewer max_tokens.',
								code: 402
							}
						});
					estado.openrouter = estado.openrouter || [];
					estado.openrouter.push({ corpo: b, headers: req.headers });
					return json(res, 200, {
						id: 'gen-teste',
						model: b.model === 'openrouter/auto' ? 'openai/gpt-5-mini' : b.model,
						choices: [
							{
								finish_reason: 'stop',
								message: {
									role: 'assistant',
									content: '🟣 *{titulo}* por *{preco}*\n{link}\n_Preço pode mudar._'
								}
							}
						],
						usage: { prompt_tokens: 500, completion_tokens: 60 }
					});
				}
			}
			// OpenAI falsa (API Responses + lista de modelos)
			if (req.url.startsWith('/openai/v1/')) {
				if (req.headers['authorization'] !== 'Bearer sk-openai-teste')
					return json(res, 401, {
						error: {
							message: 'Incorrect API key provided',
							type: 'invalid_request_error',
							code: 'invalid_api_key'
						}
					});
				if (req.url === '/openai/v1/models') {
					return json(res, 200, {
						object: 'list',
						data: [
							{ id: 'gpt-5-mini', object: 'model', created: 1754000000 },
							{ id: 'gpt-5', object: 'model', created: 1754000001 },
							{ id: 'gpt-4o-mini-tts', object: 'model', created: 1750000000 },
							{ id: 'text-embedding-3-small', object: 'model', created: 1700000000 },
							{ id: 'dall-e-3', object: 'model', created: 1690000000 },
							{ id: 'o4-mini', object: 'model', created: 1745000000 }
						]
					});
				}
				if (req.url === '/openai/v1/responses') {
					const b = JSON.parse(corpo);
					if (b.model === 'gpt-sumiu')
						return json(res, 404, {
							error: {
								message: 'The model `gpt-sumiu` does not exist',
								type: 'invalid_request_error',
								code: 'model_not_found'
							}
						});
					if (estado.openaiSemCredito)
						return json(res, 429, {
							error: {
								message: 'You exceeded your current quota',
								type: 'insufficient_quota',
								code: 'insufficient_quota'
							}
						});
					estado.openai = estado.openai || [];
					estado.openai.push(b);
					return json(res, 200, {
						id: 'resp_teste',
						object: 'response',
						status: 'completed',
						model: b.model,
						output: [
							{ id: 'rs_1', type: 'reasoning', summary: [] },
							{
								id: 'msg_1',
								type: 'message',
								role: 'assistant',
								content: [
									{
										type: 'output_text',
										text: '🟢 *{titulo}* por *{preco}*\n{link}\n_Preço pode mudar._',
										annotations: []
									}
								]
							}
						],
						usage: { input_tokens: 400, output_tokens: 90 }
					});
				}
				return json(res, 404, { error: { message: 'not found' } });
			}
			// Google Gemini falso (generateContent + lista de modelos)
			if (req.url.startsWith('/gemini/v1beta/models')) {
				if (req.headers['x-goog-api-key'] !== 'AIza-teste')
					return json(res, 400, {
						error: {
							code: 400,
							message: 'API key not valid. Please pass a valid API key.',
							status: 'INVALID_ARGUMENT'
						}
					});
				if (req.method === 'GET') {
					return json(res, 200, {
						models: [
							{
								name: 'models/gemini-flash-latest',
								displayName: 'Gemini Flash Latest',
								supportedGenerationMethods: ['generateContent', 'countTokens']
							},
							{
								name: 'models/gemini-pro-latest',
								displayName: 'Gemini Pro Latest',
								supportedGenerationMethods: ['generateContent']
							},
							{
								name: 'models/gemini-embedding-001',
								displayName: 'Embedding',
								supportedGenerationMethods: ['embedContent']
							},
							{
								name: 'models/gemini-flash-image',
								displayName: 'Image',
								supportedGenerationMethods: ['generateContent']
							}
						]
					});
				}
				const m = /^\/gemini\/v1beta\/models\/([\w.\-]+):generateContent$/.exec(req.url);
				if (!m) return json(res, 404, { error: { code: 404, message: 'not found' } });
				if (m[1] === 'gemini-sumiu')
					return json(res, 404, {
						error: { code: 404, message: 'models/gemini-sumiu is not found' }
					});
				const b = JSON.parse(corpo);
				estado.gemini = estado.gemini || [];
				estado.gemini.push({ modelo: m[1], body: b });
				return json(res, 200, {
					candidates: [
						{
							content: {
								role: 'model',
								parts: [
									{ text: 'pensando…', thought: true },
									{ text: '💎 *{titulo}* só *{preco}*\n{link}\n_Preço pode mudar._' }
								]
							},
							finishReason: 'STOP'
						}
					],
					usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 60 }
				});
			}
			// link encurtado falso: 2 redirecionamentos até a página do produto
			// provedor OAuth2/OIDC falso (faz o papel do Google no teste)
			if (req.url === '/oidc/token')
				return json(res, 200, { access_token: 'tok-oidc', token_type: 'Bearer', expires_in: 3600 });
			if (req.url === '/oidc/userinfo') {
				return json(res, 200, {
					sub: 'g-123',
					email: 'cliente.google@gmail.com',
					email_verified: true,
					name: 'Cliente Google',
					picture: 'https://lh3.googleusercontent.com/a/foto'
				});
			}
			if (req.url === '/curto/abc') {
				// como o s.shopee.com.br real: para navegador, página genérica sem o produto
				if (/Mozilla/.test(req.headers['user-agent'] || '')) {
					res.writeHead(200, { 'Content-Type': 'text/html' });
					return res.end('<html><title>Shopee Brasil</title></html>');
				}
				res.writeHead(302, {
					Location:
						'http://127.0.0.1:8787/universal-link?redir=https%3A%2F%2Fshopee.com.br%2Fopaanlp%2F333444%2F99887766554%3Fsmtt%3D0'
				});
				return res.end();
			}
			if (req.url.startsWith('/universal-link')) {
				res.writeHead(302, { Location: 'https://shopee.com.br/Panela-i.333444.99887766554' });
				return res.end();
			}
			if (req.url === '/ntfy' || req.url === '/ntfy/') {
				estado.ntfy.push({
					auth: req.headers['authorization'] || '',
					...JSON.parse(corpo || '{}')
				});
				return json(res, 200, { id: 'x' });
			}
			return waha(req, res, corpo);
		});
	});
	return new Promise((ok) => srv.listen(PORTA, '127.0.0.1', () => ok(srv)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
	iniciar().then(() => console.log(`mock em http://127.0.0.1:${PORTA}`));
}
