/// <reference path="../../../pb_data/types.d.ts" />

/**
 * Mercado Livre.
 *
 * Dados: API oficial (api.mercadolibre.com). Desde 2025 tudo exige token, e a
 * busca pública de anúncios (/sites/MLB/search) fica bloqueada (403) até para
 * apps com token — por isso a busca usa o catálogo (/products/search) e o preço
 * vem do "ganhador" de cada produto (buy_box_winner).
 * Conexão: o afiliado cria um app em developers.mercadolivre.com.br e conecta a
 * conta por OAuth (authorization_code); o token (6 h) se renova sozinho.
 *
 * Link de afiliado: o Programa de Afiliados não tem API. O link leva a
 * etiqueta da conta nos parâmetros matt_word e matt_tool (iguais em todos os
 * links gerados no Gerador de links do portal) — o afiliado cola um link
 * gerado lá e o sistema guarda a etiqueta. Não há Sub ID por canal.
 *
 * Ids: anúncio = MLB1234567890 (shop_id vazio); produto de catálogo
 * (/p/MLB12345) = item_id MLB12345 com shop_id "p".
 */

function util() {
	return require(`${__hooks}/lib/util.js`);
}

function apiBase() {
	return ($os.getenv('ML_API_URL') || 'https://api.mercadolibre.com').replace(/\/+$/, '');
}
function authBase() {
	return ($os.getenv('ML_AUTH_URL') || 'https://auth.mercadolivre.com.br').replace(/\/+$/, '');
}
function redirectUri(app) {
	return util().linkBase(app) + '/api/app/ml/callback';
}

function num(v) {
	const n = Number(v);
	return isFinite(n) ? n : 0;
}

function demo() {
	return require(`${__hooks}/lib/demo.js`);
}

// ------------------------------------------------------------------ OAuth

function lerTokens(app) {
	try {
		return JSON.parse(util().segredo(app, 'ml_tokens') || '{}') || {};
	} catch (_) {
		return {};
	}
}
function salvarTokens(app, j) {
	const t = {
		access_token: j.access_token,
		refresh_token: j.refresh_token,
		expira: Date.now() + Math.max(60, num(j.expires_in) || 21600) * 1000,
		user_id: j.user_id ? String(j.user_id) : ''
	};
	util().salvarSegredo(app, 'ml_tokens', JSON.stringify(t));
	return t;
}

function conectado(app) {
	if (demo().ativo()) return true;
	return !!lerTokens(app).refresh_token;
}

/** Endereço da tela de autorização do ML (o state evita que outro site conecte a conta). */
function urlConectar(app) {
	const u = util();
	const cfg = u.config(app);
	const clientId = cfg.getString('ml_client_id');
	if (!clientId || !u.segredo(app, 'ml_client_secret')) throw new BadRequestError('Preencha o App ID e o Secret Key do app do Mercado Livre.');
	if (!u.linkBase(app)) throw new BadRequestError('Preencha o “Endereço público” (link base) antes de conectar.');
	const state = $security.randomString(32);
	// PKCE (S256): obrigatório quando a aplicação do ML tem PKCE ligado; inofensivo quando não tem
	const verifier = $security.randomString(64);
	u.salvarSegredo(app, 'ml_state', state + ':' + Date.now() + ':' + verifier);
	return `${authBase()}/authorization?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri(app))}&state=${state}&code_challenge=${desafioPkce(verifier)}&code_challenge_method=S256`;
}

/** base64url(sha256(verifier)) — o $security.sha256 devolve hex. */
function desafioPkce(verifier) {
	const hex = $security.sha256(verifier);
	const ALF = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
	const bytes = [];
	for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.substr(i, 2), 16));
	let out = '';
	for (let i = 0; i < bytes.length; i += 3) {
		const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
		out += ALF[(n >> 18) & 63] + ALF[(n >> 12) & 63];
		if (i + 1 < bytes.length) out += ALF[(n >> 6) & 63];
		if (i + 2 < bytes.length) out += ALF[n & 63];
	}
	return out;
}

function pedirToken(app, campos) {
	const u = util();
	const corpo = Object.keys(campos)
		.map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(campos[k]))
		.join('&');
	let res;
	try {
		res = $http.send({
			url: apiBase() + '/oauth/token',
			method: 'POST',
			body: corpo,
			headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
			timeout: 20
		});
	} catch (err) {
		throw new BadRequestError('Mercado Livre fora do ar ou inacessível.');
	}
	let j = res.json;
	if (j == null) {
		try {
			j = JSON.parse(toString(res.body));
		} catch (_) {
			j = {};
		}
	}
	if (res.statusCode >= 400 || !j.access_token) {
		const e = new BadRequestError(explicarErroToken(app, j || {}, res.statusCode));
		e.codigoMl = (j && j.error) || '';
		throw e;
	}
	void u;
	return j;
}

/** Recusa do /oauth/token em português, com o que conferir no app do ML (o código original vai entre parênteses). */
function explicarErroToken(app, j, status) {
	const cod = String(j.error || '').toLowerCase();
	const desc = String(j.error_description || j.message || '');
	const txt = (cod + ' ' + desc).toLowerCase();
	const original = [j.error, desc && desc !== j.error ? desc : ''].filter(Boolean).join(': ') || `HTTP ${status}`;
	const url = redirectUri(app);
	let msg;
	if (cod === 'invalid_client') msg = 'O App ID e o Secret Key não conferem. Copie os dois do MESMO app no painel de desenvolvedores do Mercado Livre (sem espaços), salve e conecte de novo.';
	else if (/code_verifier|code_challenge|pkce/.test(txt)) msg = 'A verificação de segurança (PKCE) falhou. Clique em Conectar de novo, uma vez só, e conclua a autorização em até 15 minutos.';
	else if (/redirect/.test(txt)) msg = `A URL de redirecionamento cadastrada no app do Mercado Livre não é exatamente ${url}. Corrija no painel do ML e conecte de novo.`;
	else if (cod === 'invalid_grant') msg = `O código de autorização venceu ou já foi usado, ou a URL de redirecionamento cadastrada no app do ML não é exatamente ${url}. Confira a URL e clique em Conectar de novo (uma vez só).`;
	else if (cod === 'unauthorized_client' || cod === 'unsupported_grant_type' || /grant.?type/.test(txt))
		msg = 'No app do Mercado Livre, marque os fluxos “Authorization Code” e “Refresh Token”, salve e conecte de novo.';
	else if (cod === 'invalid_scope' || /scope/.test(txt)) msg = 'O app do Mercado Livre não tem as permissões necessárias: marque leitura (read) e acesso offline (offline_access), salve e conecte de novo.';
	else msg = 'O Mercado Livre recusou a autorização. Confira o App ID, o Secret Key e a URL de redirecionamento e conecte de novo.';
	return `${msg} (${original})`;
}

/** Erro que o ML mandou na volta da autorização (?error=…): mesmo texto claro. */
function explicarErroCallback(app, erro, descricao) {
	const cod = String(erro || '').toLowerCase();
	if (cod === 'access_denied') return `A autorização foi recusada na tela do Mercado Livre. Clique em Conectar e escolha “Permitir”. (${erro}${descricao ? ': ' + descricao : ''})`;
	return explicarErroToken(app, { error: erro, error_description: descricao }, 400);
}

/** Último erro de conexão (aparece em Configurações → Mercado Livre). */
function registrarErro(app, msg) {
	const u = util();
	u.salvarSegredo(app, 'ml_ultimo_erro', msg ? JSON.stringify({ quando: new Date().toISOString(), msg: String(msg).slice(0, 500) }) : '');
}
function ultimoErro(app) {
	try {
		return JSON.parse(util().segredo(app, 'ml_ultimo_erro') || 'null');
	} catch (_) {
		return null;
	}
}

/** Callback do OAuth: confere o state, troca o code por tokens e guarda o apelido da conta. */
function concluirConexao(app, code, state) {
	const u = util();
	const salvo = u.segredo(app, 'ml_state');
	const [esperado, quando, verifier] = salvo.split(':');
	if (!code) throw new BadRequestError('O Mercado Livre voltou sem o código de autorização. Clique em Conectar de novo. (sem code)');
	if (!state || !esperado || state !== esperado)
		throw new BadRequestError('Pedido de conexão não encontrado: provavelmente clicou em Conectar mais de uma vez (só o último vale) ou trocou o App ID/Secret no meio. Clique em Conectar de novo, uma vez só. (state)');
	if (Date.now() - num(quando) > 15 * 60000) throw new BadRequestError('Pedido de conexão vencido: passaram mais de 15 minutos desde o clique em Conectar. Clique em Conectar de novo, uma vez só. (state vencido)');
	u.salvarSegredo(app, 'ml_state', '');
	const cfg = u.config(app);
	const j = pedirToken(app, {
		grant_type: 'authorization_code',
		client_id: cfg.getString('ml_client_id'),
		client_secret: u.segredo(app, 'ml_client_secret'),
		code: code,
		redirect_uri: redirectUri(app),
		code_verifier: verifier || ''
	});
	salvarTokens(app, j);
	registrarErro(app, '');
	let apelido = '';
	try {
		apelido = chamar(app, 'GET', '/users/me').json.nickname || '';
	} catch (_) {}
	const c = u.config(app);
	c.set('ml_usuario', apelido);
	c.set('ml_conectado_em', u.dataPB(Date.now()));
	app.save(c);
	return apelido;
}

function desconectar(app) {
	const u = util();
	u.salvarSegredo(app, 'ml_tokens', '');
	const c = u.config(app);
	c.set('ml_usuario', '');
	c.set('ml_conectado_em', '');
	app.save(c);
}

/** Token válido (renova quando falta menos de 5 min). */
function tokenAtual(app, forcarRenovacao) {
	const u = util();
	let t = lerTokens(app);
	if (!t.refresh_token) throw new BadRequestError('Conecte a conta do Mercado Livre em Configurações.');
	if (!forcarRenovacao && t.access_token && t.expira - Date.now() > 5 * 60000) return t.access_token;
	const cfg = u.config(app);
	try {
		t = salvarTokens(
			app,
			pedirToken(app, { grant_type: 'refresh_token', client_id: cfg.getString('ml_client_id'), client_secret: u.segredo(app, 'ml_client_secret'), refresh_token: t.refresh_token })
		);
	} catch (err) {
		// outra rotina pode ter renovado ao mesmo tempo (o refresh token só vale uma vez): relê
		const novo = lerTokens(app);
		if (novo.access_token && novo.refresh_token !== t.refresh_token && novo.expira > Date.now()) return novo.access_token;
		throw err;
	}
	return t.access_token;
}

/** Chamada autenticada à API. Devolve { status, json }. 401 → renova o token e tenta de novo. */
function chamar(app, metodo, caminho) {
	if (demo().ativo()) return demo().mercadolivre(metodo, caminho);
	let tentou = false;
	for (;;) {
		const token = tokenAtual(app, tentou);
		let res;
		try {
			res = $http.send({ url: apiBase() + caminho, method: metodo, headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, timeout: 20 });
		} catch (err) {
			throw new BadRequestError('Mercado Livre fora do ar ou inacessível.');
		}
		if (res.statusCode === 401 && !tentou) {
			tentou = true;
			continue;
		}
		let j = res.json;
		if (j == null) {
			try {
				j = JSON.parse(toString(res.body));
			} catch (_) {
				j = null;
			}
		}
		return { status: res.statusCode, json: j };
	}
}

function exigirOk(r, contexto) {
	if (r.status >= 400) throw new BadRequestError(descreverFalha(r, contexto));
	return r.json || {};
}

/** Texto de uma resposta de erro da API, com a dica do que conferir quando é bloqueio (403). */
function descreverFalha(r, contexto) {
	const j = r.json || {};
	const det = j.message || j.error || '';
	const base = `${contexto} (Mercado Livre HTTP ${r.status}${det ? ': ' + det : ''})`;
	if (r.status === 403)
		return (
			base +
			'. O Mercado Livre bloqueou esta consulta para o seu app (PolicyAgent). Confira no painel de desenvolvedores do ML se o app está ativo, com as permissões de leitura marcadas, e conecte a conta de novo.'
		);
	return base;
}

// ------------------------------------------------------------------ links

function ehLink(url) {
	return /^https?:\/\/([a-z0-9-]+\.)*(mercadolivre\.com\.br|mercadolivre\.com|mercadolibre\.com|meli\.la)(\/|$)/i.test(String(url || '').trim());
}

/** { tipo: 'item'|'produto', id } a partir de um link do ML. */
function extrairIds(url) {
	let s = String(url || '');
	try {
		s = s + ' ' + decodeURIComponent(s) + ' ' + decodeURIComponent(decodeURIComponent(s));
	} catch (_) {}
	// anúncio escolhido dentro da página de catálogo (…/p/MLB123?pdp_filters=item_id:MLB456 ou wid=MLB456)
	let m = /(?:item_id[:=]|[?&]wid=)(MLB\d{6,})/i.exec(s);
	if (m) return { tipo: 'item', id: m[1].toUpperCase() };
	m = /\/p\/(MLB\d{5,})/i.exec(s);
	if (m) return { tipo: 'produto', id: m[1].toUpperCase() };
	m = /\b(MLB)-?(\d{6,})/i.exec(s);
	if (m) return { tipo: 'item', id: 'MLB' + m[2] };
	return null;
}

/** Segue links curtos (meli.la, mercadolivre.com/sec/…) um salto por vez. */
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
		// a tela de verificação do ML carrega o destino em ?go=…
		const ids = extrairIds(destino);
		if (ids) return { ids: ids, url: destino };
		atual = destino;
	}
	return { ids: null, url: atual };
}

/** Etiqueta de afiliado (matt_word/matt_tool) de um link gerado no portal. */
function etiquetaDoLink(url) {
	let alvo = String(url || '').trim();
	const pegar = (s) => {
		const w = /[?&]matt_word=([^&#\s]+)/i.exec(s);
		const t = /[?&]matt_tool=([^&#\s]+)/i.exec(s);
		return w || t ? { matt_word: w ? decodeURIComponent(w[1]) : '', matt_tool: t ? decodeURIComponent(t[1]) : '' } : null;
	};
	let r = pegar(alvo);
	if (r) return r;
	// link curto do Gerador (meli.la/…): segue os redirecionamentos lendo cada destino
	for (let salto = 0; salto < 6 && alvo; salto++) {
		let destino = '';
		try {
			destino = toString($os.cmd('curl', '-s', '-o', '/dev/null', '--max-time', '12', '-A', 'curl/8.5.0', '-w', '%{redirect_url}', alvo).output()).trim();
		} catch (_) {
			break;
		}
		if (!destino) break;
		let dec = destino;
		try {
			dec = destino + ' ' + decodeURIComponent(destino);
		} catch (_) {}
		r = pegar(dec);
		if (r) return r;
		alvo = destino;
	}
	return null;
}

/** Link do produto com a etiqueta de afiliado. Sem etiqueta: erro claro. */
function gerarLinkAfiliado(app, urlOrigem, subIds) {
	void subIds; // o ML não tem Sub ID por canal
	const cfg = util().config(app);
	const w = cfg.getString('ml_matt_word').trim() || (demo().ativo() ? 'demo' : '');
	const t = cfg.getString('ml_matt_tool').trim();
	if (!w) throw new BadRequestError('Falta a etiqueta de afiliado do Mercado Livre (Configurações → Mercado Livre).');
	const base = String(urlOrigem || '').split('#')[0];
	const [semQuery, query] = base.split('?');
	// mantém filtros do catálogo (anúncio escolhido), troca qualquer etiqueta antiga pela da conta
	const manter = String(query || '')
		.split('&')
		.filter((p) => p && /^(pdp_filters|wid)=/i.test(p));
	manter.push('matt_word=' + encodeURIComponent(w));
	if (t) manter.push('matt_tool=' + encodeURIComponent(t));
	return semQuery + '?' + manter.join('&');
}

// ------------------------------------------------------------------ produtos

function imagemDe(o) {
	const pics = o.pictures || [];
	const p = pics[0] || {};
	return String(p.secure_url || p.url || o.secure_thumbnail || o.thumbnail || '').replace(/^http:/, 'https:');
}

function montar(base) {
	const preco = num(base.preco);
	const de = num(base.preco_de) > preco ? num(base.preco_de) : 0;
	return {
		plataforma: 'mercadolivre',
		item_id: base.item_id,
		shop_id: base.shop_id || '',
		titulo: String(base.titulo || '').trim(),
		imagem_url: base.imagem_url || '',
		preco: preco,
		preco_de: de,
		desconto: de > 0 ? Math.round((1 - preco / de) * 1000) / 10 : 0,
		// o ML não informa comissão, vendas nem nota pela API: null = “sem dado” (os filtros ignoram)
		comissao_taxa: null,
		comissao_valor: null,
		vendas: null,
		avaliacao: null,
		loja: base.loja || '',
		loja_oficial: !!base.loja_oficial,
		frete_gratis: !!base.frete_gratis,
		link_produto: base.link_produto || '',
		link_oferta: '',
		shopee_cats: base.categoria ? [String(base.categoria)] : []
	};
}

function nomeDoVendedor(app, sellerId) {
	if (!sellerId) return '';
	try {
		const r = chamar(app, 'GET', `/users/${sellerId}`);
		return (r.status < 400 && r.json && r.json.nickname) || '';
	} catch (_) {
		return '';
	}
}

/** Anúncio (MLB…): dados + preço promocional atual. null = não existe/inativo. */
function anuncio(app, id) {
	const r = chamar(app, 'GET', `/items/${encodeURIComponent(id)}`);
	if (r.status === 404) return null;
	const it = exigirOk(r, 'Não consegui ler o anúncio');
	if (it.status && it.status !== 'active') return null;
	let preco = num(it.price);
	let de = num(it.original_price);
	// preço com promoção vigente (a API de itens às vezes mostra o preço cheio)
	try {
		const sp = chamar(app, 'GET', `/items/${encodeURIComponent(id)}/sale_price?context=channel_marketplace`);
		if (sp.status < 400 && sp.json && num(sp.json.amount) > 0) {
			preco = num(sp.json.amount);
			if (num(sp.json.regular_amount) > preco) de = num(sp.json.regular_amount);
		}
	} catch (_) {}
	return montar({
		item_id: String(it.id || id),
		titulo: it.title,
		imagem_url: imagemDe(it),
		preco: preco,
		preco_de: de,
		loja: nomeDoVendedor(app, it.seller_id),
		loja_oficial: !!it.official_store_id,
		frete_gratis: !!(it.shipping && it.shipping.free_shipping),
		link_produto: it.permalink || `https://produto.mercadolivre.com.br/${String(id).replace(/^MLB/, 'MLB-')}`,
		categoria: it.category_id
	});
}

/** Produto de catálogo (/p/MLB…): preço do anúncio ganhador. null = sem anúncio ativo. */
function produtoCatalogo(app, id, jaTemDados) {
	let p = jaTemDados;
	if (!p) {
		const r = chamar(app, 'GET', `/products/${encodeURIComponent(id)}`);
		if (r.status === 404) return null;
		p = exigirOk(r, 'Não consegui ler o produto');
	}
	let bw = p.buy_box_winner;
	if (!bw) {
		try {
			const r2 = chamar(app, 'GET', `/products/${encodeURIComponent(id)}/items?limit=1`);
			if (r2.status < 400 && r2.json && r2.json.results && r2.json.results.length) bw = r2.json.results[0];
		} catch (_) {}
	}
	// sem vencedor e sem acesso aos anúncios (o ML bloqueia /items para muitos apps):
	// usa o menor preço da faixa do produto, quando o ML informa
	if (!bw) {
		const min = precoDaFaixa(p);
		if (min > 0) bw = { price: min };
	}
	if (!bw || !(num(bw.price) > 0)) return null;
	return montar({
		item_id: String(p.id || id),
		shop_id: 'p',
		titulo: p.name,
		imagem_url: imagemDe(p),
		preco: num(bw.price),
		preco_de: num(bw.original_price),
		loja: nomeDoVendedor(app, bw.seller_id),
		loja_oficial: !!bw.official_store_id,
		frete_gratis: !!(bw.shipping && bw.shipping.free_shipping),
		link_produto: p.permalink || `https://www.mercadolivre.com.br/p/${p.id || id}`,
		categoria: p.domain_id || bw.category_id
	});
}

/** Menor preço da faixa do produto (buy_box_winner_price_range / price_range), 0 se não houver. */
function precoDaFaixa(p) {
	for (const k of ['buy_box_winner_price_range', 'price_range']) {
		const f = p && p[k];
		if (!f) continue;
		const v = num((f.min && (f.min.price || f.min.amount)) || f.min_price || f.min);
		if (v > 0) return v;
	}
	return 0;
}

/** Mesmo contrato da Shopee: (itemId, shopId) → Oferta ou null. */
function produtoOuNulo(app, itemId, shopId) {
	return shopId === 'p' ? produtoCatalogo(app, itemId) : anuncio(app, itemId);
}

function produto(app, itemId, shopId) {
	const r = produtoOuNulo(app, itemId, shopId);
	if (!r) throw new BadRequestError('O Mercado Livre não tem mais este produto ativo.');
	return r;
}

function importarPorLink(app, url) {
	url = String(url || '').trim();
	if (!ehLink(url)) throw new BadRequestError('Isso não parece um link do Mercado Livre.');
	let ids = extrairIds(url);
	if (!ids) ids = resolverEncurtado(url).ids;
	if (!ids) throw new BadRequestError('Não consegui identificar o produto neste link do Mercado Livre. Abra o produto e copie o link de novo.');
	const dados = ids.tipo === 'produto' ? produtoCatalogo(app, ids.id) : anuncio(app, ids.id);
	if (!dados) throw new BadRequestError('Este produto não está mais à venda no Mercado Livre.');
	return dados;
}

/**
 * Busca no catálogo do ML (a busca de anúncios é bloqueada pela API).
 * Cada resultado precisa de uma consulta de preço, então as páginas são menores.
 */
function buscarOfertas(app, opcoes) {
	opcoes = opcoes || {};
	const palavra = String(opcoes.palavra || '').trim();
	// o ML não tem "destaques" sem palavra pela API
	if (!palavra) throw new BadRequestError('No Mercado Livre a busca precisa de uma palavra-chave (ex.: fone bluetooth). Digite uma palavra ou escolha uma categoria com palavras de busca.');
	const limite = Math.min(20, Math.max(1, Number(opcoes.limite || 20)));
	const offset = (Math.max(1, Number(opcoes.pagina || 1)) - 1) * limite;
	const r = chamar(app, 'GET', `/products/search?status=active&site_id=MLB&q=${encodeURIComponent(palavra)}&limit=${limite}&offset=${offset}`);
	const j = exigirOk(r, 'A busca no Mercado Livre falhou');
	const ofertas = [];
	let falhas = 0;
	let primeiroErro = '';
	for (const p of j.results || []) {
		try {
			const o = produtoCatalogo(app, p.id, p.buy_box_winner ? p : null);
			if (o) ofertas.push(o);
		} catch (err) {
			falhas++;
			if (!primeiroErro) primeiroErro = String((err && err.message) || err);
		}
	}
	// todas as consultas de preço falharam: avisa (antes voltava vazio, sem explicação)
	if (!ofertas.length && falhas && falhas === (j.results || []).length) throw new BadRequestError(primeiroErro);
	const total = num(j.paging && j.paging.total);
	return { ofertas: ofertas, temMais: offset + limite < total };
}

/** Sem API de vendas para afiliados (relatório só no portal). */
function conversoes() {
	return { itens: [], temMais: false, scrollId: '' };
}

/**
 * Diagnóstico passo a passo: conta, busca no catálogo e preço de um produto.
 * Mostra em qual etapa o ML bloqueia (status HTTP + mensagem).
 */
function testar(app) {
	const cfg = util().config(app);
	const passos = [];
	const passo = (nome, fn) => {
		try {
			const r = fn();
			passos.push({ nome, ok: true, detalhe: r.detalhe || '' });
			return r;
		} catch (err) {
			passos.push({ nome, ok: false, detalhe: String((err && err.message) || err).slice(0, 700) });
			return null;
		}
	};
	const me = passo('Conta', () => {
		const j = exigirOk(chamar(app, 'GET', '/users/me'), 'Não consegui ler a conta');
		return { detalhe: `conectado como ${j.nickname || j.id}`, j };
	});
	let produtoId = '';
	if (me)
		passo('Busca no catálogo', () => {
			const j = exigirOk(chamar(app, 'GET', '/products/search?status=active&site_id=MLB&q=fone&limit=1'), 'A busca no catálogo falhou');
			const p = (j.results || [])[0];
			if (!p) throw new BadRequestError('A busca por “fone” não trouxe nenhum produto');
			produtoId = p.id;
			return { detalhe: `${num(j.paging && j.paging.total)} produtos para “fone”` };
		});
	if (produtoId)
		passo('Preço do produto', () => {
			// 10 produtos de "fone": quantos o ML entrega com preço para este app
			const j = exigirOk(chamar(app, 'GET', '/products/search?status=active&site_id=MLB&q=fone&limit=10'), 'A busca no catálogo falhou');
			let comVencedor = 0;
			let comFaixa = 0;
			let semPreco = 0;
			let erroProduto = '';
			let exemplo = '';
			let itemId = '';
			const chaves = {};
			for (const r of j.results || []) {
				const rp = chamar(app, 'GET', `/products/${encodeURIComponent(r.id)}`);
				if (rp.status >= 400) {
					if (!erroProduto) erroProduto = `HTTP ${rp.status}`;
					continue;
				}
				const p = rp.json || {};
				for (const k of Object.keys(p)) if (/price|winner/i.test(k)) chaves[k] = true;
				if (p.buy_box_winner && num(p.buy_box_winner.price) > 0) {
					comVencedor++;
					if (!itemId) itemId = p.buy_box_winner.item_id || '';
					if (!exemplo) exemplo = `${p.id}: R$ ${num(p.buy_box_winner.price).toFixed(2).replace('.', ',')}`;
				} else if (precoDaFaixa(p) > 0) comFaixa++;
				else semPreco++;
			}
			const st = (c) => {
				try {
					return chamar(app, 'GET', c).status;
				} catch (_) {
					return 'falhou';
				}
			};
			const tecnico =
				`anúncios do produto: HTTP ${st(`/products/${encodeURIComponent(produtoId)}/items?limit=1`)}` +
				(itemId ? ` · anúncio: HTTP ${st(`/items/${encodeURIComponent(itemId)}`)}` : '') +
				` · busca do site: HTTP ${st('/sites/MLB/search?q=fone&limit=1')}` +
				` · campos de preço: ${Object.keys(chaves).join(', ') || 'nenhum'}` +
				(erroProduto ? ` · leitura do produto: ${erroProduto}` : '');
			const det = `de 10 produtos, ${comVencedor} com preço do vendedor e ${comFaixa} com faixa de preço; ${semPreco} sem preço liberado para o app${exemplo ? ' (ex.: ' + exemplo + ')' : ''}. Técnico: ${tecnico}`;
			if (!comVencedor && !comFaixa) throw new BadRequestError('O Mercado Livre não liberou o preço de nenhum produto para o seu app — ' + det);
			return { detalhe: det };
		});
	const etiqueta = cfg.getString('ml_matt_word');
	passos.push({ nome: 'Etiqueta de afiliado', ok: !!etiqueta, detalhe: etiqueta ? etiqueta : 'falta colar um link do Gerador de links' });
	const falhou = passos.filter((p) => !p.ok);
	const resumo = passos.map((p) => `${p.ok ? '✓' : '✗'} ${p.nome}: ${p.detalhe}`).join(' · ');
	if (!me) throw new BadRequestError(resumo);
	return { ok: !falhou.length, exemplo: resumo, passos };
}

module.exports = {
	id: 'mercadolivre',
	nome: 'Mercado Livre',
	ehLink,
	extrairIds,
	resolverEncurtado,
	etiquetaDoLink,
	urlConectar,
	concluirConexao,
	explicarErroCallback,
	registrarErro,
	ultimoErro,
	desconectar,
	conectado,
	redirectUri,
	buscarOfertas,
	produto,
	produtoOuNulo,
	importarPorLink,
	gerarLinkAfiliado,
	conversoes,
	testar
};
