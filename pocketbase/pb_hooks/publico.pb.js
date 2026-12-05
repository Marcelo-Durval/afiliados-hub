/// <reference path="../pb_data/types.d.ts" />

/**
 * Rotas públicas: marca, vitrine, alertas de preço e encurtador (/r/<código>).
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- marca e vitrine (públicas)

/** Nome, cor e logo da empresa — usados no login e na vitrine (sem login). */
routerAdd('GET', '/api/app/publico', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(e.app);
	const logo = cfg.getString('logo');
	return e.json(200, {
		nome: cfg.getString('nome_empresa'),
		cor: cfg.getString('cor_marca'),
		logo: logo ? `/api/files/configuracoes/${cfg.id}/${logo}` : '',
		vitrine: cfg.getBool('vitrine_ativa')
	});
});

/** Ofertas do dia para a vitrine pública (cada uma com link curto próprio, Sub ID "avulso"). */
routerAdd('GET', '/api/app/vitrine', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(e.app);
	if (!cfg.getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	const fila = require(`${__hooks}/lib/fila.js`);
	const vistos = {};
	const ofertas = [];
	const posts = e.app.findRecordsByFilter('posts', "status = 'enviado' && enviado_em >= {:d}", '-enviado_em', 200, 0, { d: u.dataPB(Date.now() - 72 * 3600000) });
	const candidatas = posts.map((p) => p.getString('oferta'));
	if (candidatas.length < 12) {
		for (const o of e.app.findRecordsByFilter('ofertas', "status = 'aprovada'", '-updated', 30, 0)) candidatas.push(o.id);
	}
	const cats = {};
	for (const c of e.app.findRecordsByFilter('categorias', '', '', 100, 0)) cats[c.id] = { nome: c.getString('nome'), cor: c.getString('cor') };
	for (const id of candidatas) {
		if (vistos[id] || ofertas.length >= 24) continue;
		vistos[id] = true;
		let o;
		try {
			o = e.app.findRecordById('ofertas', id);
		} catch (_) {
			continue;
		}
		if (o.getString('status') === 'descartada') continue;
		let url = '';
		try {
			url = fila.urlDoLink(e.app, fila.linkCurto(e.app, o, null).rec);
		} catch (err) {
			continue; // sem link de afiliado (plataforma fora do ar): não mostra
		}
		ofertas.push({
			id: o.id,
			titulo: o.getString('titulo'),
			imagem: o.getString('imagem_url'),
			preco: o.getFloat('preco'),
			preco_de: o.getFloat('preco_de'),
			desconto: o.getFloat('desconto'),
			loja: o.getString('loja'),
			loja_oficial: o.getBool('loja_oficial'),
			plataforma: o.getString('plataforma'),
			item_id: o.getString('item_id'),
			shop_id: o.getString('shop_id'),
			vendas: o.getInt('vendas') || null,
			avaliacao: o.getFloat('avaliacao') || null,
			queda_pct: o.getFloat('queda_pct'),
			categoria: cats[o.getString('categoria')] || null,
			url
		});
	}
	const canais = e.app
		.findRecordsByFilter('grupos', "ativo = true && convite != ''", 'nome', 50, 0)
		.map((g) => ({ nome: g.getString('nome'), convite: g.getString('convite') }));
	e.response.header().set('Cache-Control', 'public, max-age=120');
	const logo = cfg.getString('logo');
	return e.json(200, {
		nome: cfg.getString('nome_empresa'),
		titulo: cfg.getString('vitrine_titulo') || 'Ofertas do dia',
		texto: cfg.getString('vitrine_texto'),
		cor: cfg.getString('cor_marca'),
		logo: logo ? `/api/files/configuracoes/${cfg.id}/${logo}` : '',
		canais,
		ofertas,
		alertas: require(`${__hooks}/lib/alertas.js`).disponivel(e.app),
		alertas_ml: require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(e.app) && !!cfg.getString('ml_matt_word'),
		lojas: require(`${__hooks}/lib/vitrine.js`).lojasAtivas(e.app)
	});
});

/** Busca pública nas lojas cadastradas (Shopee / Mercado Livre). */
routerAdd('GET', '/api/app/vitrine/buscar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const v = require(`${__hooks}/lib/vitrine.js`);
	if (!u.config(e.app).getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	v.limitar(e, 'busca', 20, 60000);
	const q = e.request.url.query();
	const loja = q.get('loja');
	const r = v.buscar(e.app, q.get('q'), { ordem: q.get('ordem'), loja: loja === 'shopee' || loja === 'mercadolivre' ? loja : '' });
	e.response.header().set('Cache-Control', 'public, max-age=300');
	return e.json(200, r);
});

/** Detalhe do produto na vitrine (com histórico de preço quando acompanhado). */
routerAdd('GET', '/api/app/vitrine/produto', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const v = require(`${__hooks}/lib/vitrine.js`);
	if (!u.config(e.app).getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	v.limitar(e, 'produto', 60, 60000);
	const q = e.request.url.query();
	e.response.header().set('Cache-Control', 'public, max-age=120');
	return e.json(200, v.produto(e.app, q.get('p'), q.get('i'), q.get('s')));
});

/** "Ir para a loja": gera o link de afiliado na hora do clique e redireciona. */
routerAdd('GET', '/api/app/vitrine/ir', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const v = require(`${__hooks}/lib/vitrine.js`);
	if (!u.config(e.app).getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	v.limitar(e, 'ir', 40, 60000);
	const q = e.request.url.query();
	const destino = v.linkAfiliado(e.app, q.get('p'), q.get('i'), q.get('s'));
	e.response.header().set('Cache-Control', 'no-store');
	return e.redirect(302, destino);
});

// ---------------------------------------------------------------- alertas de preço (clientes da vitrine)
// Cliente = login com Google na coleção `clientes` (separado da equipe).
routerAdd('GET', '/api/app/vitrine/eu', (e) => {
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	return e.json(200, al.perfil(e.auth));
});

routerAdd('POST', '/api/app/vitrine/whatsapp', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	if (!al.disponivel(e.app)) throw new NotFoundError('Alertas desligados.');
	const b = u.corpo(e);
	const cliente = e.app.findRecordById('clientes', e.auth.id);
	return e.json(200, al.enviarCodigo(e.app, cliente, b.numero, !!b.aceite));
});

routerAdd('POST', '/api/app/vitrine/whatsapp/confirmar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	const cliente = e.app.findRecordById('clientes', e.auth.id);
	return e.json(200, al.confirmarCodigo(e.app, cliente, u.corpo(e).codigo));
});

routerAdd('POST', '/api/app/vitrine/alertas', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	if (!al.disponivel(e.app)) throw new NotFoundError('Alertas desligados.');
	const b = u.corpo(e);
	const cliente = e.app.findRecordById('clientes', e.auth.id);
	const item = b.plataforma ? { plataforma: String(b.plataforma), item_id: String(b.item_id || ''), shop_id: String(b.shop_id || '') } : null;
	const a = al.criar(e.app, cliente, String(b.url || '').trim(), b.preco_alvo, item);
	return e.json(200, a);
});

// equipe: login com Google (Client ID/Secret do Google Cloud)
routerAdd('GET', '/api/app/google', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const al = require(`${__hooks}/lib/alertas.js`);
	const base = u.linkBase(e.app);
	return e.json(200, {
		client_id: u.config(e.app).getString('google_client_id'),
		configurado: al.googleConfigurado(e.app),
		redirect: (base || '') + '/api/oauth2-redirect',
		origem: base || ''
	});
});

routerAdd('POST', '/api/app/google', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const quem = u.exigir(e, ['dono']);
	const b = u.corpo(e);
	require(`${__hooks}/lib/alertas.js`).configurarGoogle(e.app, b.client_id, b.client_secret);
	u.auditar(e.app, quem.id, 'config.segredo', b.client_id ? 'Login com Google (vitrine)' : 'Desligou login com Google', '');
	return e.json(200, { ok: true });
});

routerAdd('POST', '/api/app/alertas/verificar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/alertas.js`).verificar(e.app));
});

// clientes só nascem pelo Google (a criação direta pela API é barrada).
// O login social avisa antes qual e-mail vai ser cadastrado; a criação só passa para ele.
onRecordAuthWithOAuth2Request((e) => {
	try {
		if (e.isNewRecord && e.oAuth2User && e.oAuth2User.email) {
			$app.store().set('oauth_novo:' + String(e.oAuth2User.email).toLowerCase(), Date.now());
		}
	} catch (_) {}
	e.next();
}, 'clientes');

onRecordCreateRequest((e) => {
	const chave = 'oauth_novo:' + String(e.record.email() || '').toLowerCase();
	const quando = $app.store().get(chave);
	const peloGoogle = quando && Date.now() - quando < 120000;
	if (peloGoogle) $app.store().remove(chave);
	if (!peloGoogle && !e.hasSuperuserAuth()) throw new ForbiddenError('Cadastro só pelo botão “Entrar com Google”.');
	e.next();
}, 'clientes');

// ---------------------------------------------------------------- encurtador público

routerAdd('GET', '/r/{codigo}', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const codigo = e.request.pathValue('codigo');
	let link;
	try {
		link = e.app.findFirstRecordByFilter('links', 'codigo = {:c}', { c: codigo });
	} catch (_) {
		return e.html(404, '<!doctype html><meta charset="utf-8"><title>Link não encontrado</title><p style="font-family:sans-serif">Link não encontrado ou expirado.</p>');
	}
	const ua = e.request.header.get('User-Agent') || '';
	const robo = !/Mozilla/i.test(ua) || /bot|crawler|spider|facebookexternalhit|Facebot|WhatsApp|TelegramBot|Slackbot|Discordbot|preview|headless/i.test(ua);
	if (robo) {
		// robôs de prévia (WhatsApp, Telegram…): devolve título/foto/preço e não conta clique
		let o = null;
		try {
			o = e.app.findRecordById('ofertas', link.getString('oferta'));
		} catch (_) {}
		const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
		const titulo = o ? o.getString('titulo') : 'Oferta';
		let desc = '';
		if (o && o.getFloat('preco') > 0) {
			desc = 'Por ' + u.brl(o.getFloat('preco'));
			if (o.getFloat('desconto') > 0) desc += ` (${Math.round(o.getFloat('desconto'))}% OFF)`;
		}
		const img = o ? o.getString('imagem_url') : '';
		const destino = link.getString('destino');
		return e.html(
			200,
			`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>` +
				`<meta property="og:type" content="product"><meta property="og:title" content="${esc(titulo)}">` +
				`<meta property="og:description" content="${esc(desc)}">` +
				(img ? `<meta property="og:image" content="${esc(img)}"><meta name="twitter:card" content="summary_large_image">` : '') +
				`<meta http-equiv="refresh" content="0;url=${esc(destino)}"></head><body><a href="${esc(destino)}">${esc(titulo)}</a></body></html>`
		);
	}
	try {
		e.app.runInTransaction((tx) => {
			const l = tx.findRecordById('links', link.id);
			l.set('cliques', l.getInt('cliques') + 1);
			tx.save(l);
			const c = new Record(tx.findCollectionByNameOrId('cliques'));
			c.set('link', link.id);
			c.set('oferta', link.getString('oferta'));
			c.set('grupo', link.getString('grupo'));
			c.set('dispositivo', /Android|iPhone|iPad|Mobile/i.test(ua) ? 'celular' : /Windows|Macintosh|Linux|CrOS/i.test(ua) ? 'computador' : 'outro');
			tx.save(c);
		});
	} catch (err) {
		console.log('[r] clique não registrado:', err);
	}
	e.response.header().set('Cache-Control', 'no-store');
	return e.redirect(302, link.getString('destino'));
});

/** Informações públicas da instância para o painel (modo demonstração, plano). */
routerAdd('GET', '/api/app/info', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	return e.json(200, { demo: require(`${__hooks}/lib/demo.js`).ativo(), plano: require(`${__hooks}/lib/plano.js`).atual(), ia: require(`${__hooks}/lib/ia.js`).disponivel(e.app) });
});
