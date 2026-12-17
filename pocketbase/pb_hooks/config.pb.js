/// <reference path="../pb_data/types.d.ts" />

/**
 * Configurações, segredos e conexão com o Mercado Livre.
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- configurações / segredos

routerAdd('GET', '/api/app/segredos', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, { shopee_secret: !!u.segredo(e.app, 'shopee_secret'), ntfy_token: !!u.segredo(e.app, 'ntfy_token'), ia_key: !!u.segredo(e.app, 'ia_key'), gemini_key: !!u.segredo(e.app, 'gemini_key'), openai_key: !!u.segredo(e.app, 'openai_key'), openrouter_key: !!u.segredo(e.app, 'openrouter_key'), ml_client_secret: !!u.segredo(e.app, 'ml_client_secret'), amazon_secret: !!u.segredo(e.app, 'amazon_secret') });
});

routerAdd('POST', '/api/app/segredos', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const b = u.corpo(e);
	if (b.shopee_secret !== undefined) {
		u.salvarSegredo(e.app, 'shopee_secret', String(b.shopee_secret || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Secret da Shopee ' + (b.shopee_secret ? 'alterado' : 'removido'), '');
	}
	if (b.ia_key !== undefined) {
		u.salvarSegredo(e.app, 'ia_key', String(b.ia_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave da IA ' + (b.ia_key ? 'alterada' : 'removida'), '');
	}
	if (b.gemini_key !== undefined) {
		u.salvarSegredo(e.app, 'gemini_key', String(b.gemini_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave do Gemini ' + (b.gemini_key ? 'alterada' : 'removida'), '');
	}
	if (b.openrouter_key !== undefined) {
		u.salvarSegredo(e.app, 'openrouter_key', String(b.openrouter_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave do OpenRouter ' + (b.openrouter_key ? 'alterada' : 'removida'), '');
	}
	if (b.openai_key !== undefined) {
		u.salvarSegredo(e.app, 'openai_key', String(b.openai_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave da OpenAI (ChatGPT) ' + (b.openai_key ? 'alterada' : 'removida'), '');
	}
	if (b.amazon_secret !== undefined) {
		u.salvarSegredo(e.app, 'amazon_secret', String(b.amazon_secret || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Secret da Creators API da Amazon ' + (b.amazon_secret ? 'alterado' : 'removido'), '');
	}
	if (b.ml_client_secret !== undefined) {
		u.salvarSegredo(e.app, 'ml_client_secret', String(b.ml_client_secret || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Secret do app do Mercado Livre ' + (b.ml_client_secret ? 'alterado' : 'removido'), '');
	}
	if (b.ntfy_token !== undefined) {
		u.salvarSegredo(e.app, 'ntfy_token', String(b.ntfy_token || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Token do ntfy ' + (b.ntfy_token ? 'alterado' : 'removido'), '');
	}
	return e.json(200, { ok: true });
});

/** Modelos do Gemini disponíveis para a chave salva (para escolher em Configurações). */
routerAdd('GET', '/api/app/ia/modelos-gemini', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/ia.js`).modelosGemini(e.app));
});

/** Modelos da OpenAI (ChatGPT) disponíveis para a chave salva. */
routerAdd('GET', '/api/app/ia/modelos-openai', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/ia.js`).modelosOpenAI(e.app));
});

routerAdd('GET', '/api/app/ia/modelos-openrouter', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/ia.js`).modelosOpenRouter(e.app));
});

/** Compras fechadas: busca agora o relatório de conversões (padrão: últimos 30 dias). */
routerAdd('POST', '/api/app/vendas/sincronizar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('vendas', 'O relatório de compras fechadas');
	const r = require(`${__hooks}/lib/vendas.js`).sincronizar(e.app, u.corpo(e).dias || 30);
	u.auditar(e.app, user.id, 'vendas.sincronizar', r.mensagem, '');
	return e.json(200, r);
});

routerAdd('POST', '/api/app/ntfy/testar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	require(`${__hooks}/lib/ntfy.js`).enviar(e.app, 'teste', 'Teste de aviso', 'Se você recebeu isto, os avisos estão funcionando. 👍', { forcar: true, tags: ['white_check_mark'] });
	return e.json(200, { ok: true });
});

routerAdd('POST', '/api/app/plataformas/{id}/testar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(e.request.pathValue('id'));
	return e.json(200, plat.testar(e.app));
});

// ---------------------------------------------------------------- Mercado Livre (OAuth + etiqueta)
routerAdd('GET', '/api/app/ml', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const ml = require(`${__hooks}/lib/plataformas/mercadolivre.js`);
	const cfg = u.config(e.app);
	return e.json(200, {
		conectado: ml.conectado(e.app),
		usuario: cfg.getString('ml_usuario'),
		redirect: u.linkBase(e.app) ? ml.redirectUri(e.app) : '',
		tem_secret: !!u.segredo(e.app, 'ml_client_secret'),
		matt_word: cfg.getString('ml_matt_word'),
		matt_tool: cfg.getString('ml_matt_tool'),
		ultimo_erro: ml.ultimoErro(e.app)
	});
});

/** Começa a conexão: devolve o endereço da tela de autorização do ML. */
routerAdd('POST', '/api/app/ml/conectar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, { url: require(`${__hooks}/lib/plataformas/mercadolivre.js`).urlConectar(e.app) });
});

/** Volta da autorização do ML (público: o ML redireciona o navegador para cá). */
routerAdd('GET', '/api/app/ml/callback', (e) => {
	const q = e.request.url.query();
	const ml = require(`${__hooks}/lib/plataformas/mercadolivre.js`);
	const u = require(`${__hooks}/lib/util.js`);
	// o erro fica registrado (auditoria + Configurações): antes só ia no endereço e se perdia
	const falhou = (msg) => {
		msg = String(msg || 'Falha ao conectar').slice(0, 400);
		try {
			ml.registrarErro(e.app, msg);
		} catch (_) {}
		u.auditar(e.app, '', 'ml.erro', 'Falha ao conectar o Mercado Livre: ' + msg, '');
		return e.redirect(302, '/configuracoes?ml=erro&msg=' + encodeURIComponent(msg));
	};
	if (q.get('error')) return falhou(ml.explicarErroCallback(e.app, q.get('error'), q.get('error_description')));
	try {
		ml.concluirConexao(e.app, q.get('code'), q.get('state'));
		u.auditar(e.app, '', 'config.segredo', 'Conectou a conta do Mercado Livre', '');
		return e.redirect(302, '/configuracoes?ml=ok');
	} catch (err) {
		return falhou((err && err.message) || err);
	}
});

routerAdd('POST', '/api/app/ml/desconectar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	require(`${__hooks}/lib/plataformas/mercadolivre.js`).desconectar(e.app);
	u.auditar(e.app, user.id, 'config.segredo', 'Desconectou a conta do Mercado Livre', '');
	return e.json(200, { ok: true });
});

/** Guarda a etiqueta de afiliado: cola um link do Gerador de links (ou informa os valores). */
routerAdd('POST', '/api/app/ml/etiqueta', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const b = u.corpo(e);
	let w = String(b.matt_word || '').trim();
	let t = String(b.matt_tool || '').trim();
	if (b.link) {
		const r = require(`${__hooks}/lib/plataformas/mercadolivre.js`).etiquetaDoLink(b.link);
		if (!r || !r.matt_word) throw new BadRequestError('Não achei a etiqueta (matt_word) neste link. Gere um link no Gerador de links do portal de afiliados e cole aqui.');
		w = r.matt_word;
		t = r.matt_tool || t;
	}
	if (w && !/^[A-Za-z0-9_.-]{2,80}$/.test(w)) throw new BadRequestError('Etiqueta (matt_word) inválida.');
	if (t && !/^\d{1,20}$/.test(t)) throw new BadRequestError('matt_tool deve ter só números.');
	const cfg = u.config(e.app);
	cfg.set('ml_matt_word', w);
	cfg.set('ml_matt_tool', t);
	e.app.save(cfg);
	u.auditar(e.app, user.id, 'configuracoes.editar', 'Etiqueta de afiliado do Mercado Livre', '');
	return e.json(200, { matt_word: w, matt_tool: t });
});

/** Roda a busca automática agora (mesma lógica do cron). */
routerAdd('POST', '/api/app/busca-automatica/rodar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const r = require(`${__hooks}/lib/busca.js`).rodar(e.app, true);
	u.auditar(e.app, user.id, 'oferta.busca_automatica', r.mensagem, '');
	return e.json(200, r);
});
