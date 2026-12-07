/// <reference path="../pb_data/types.d.ts" />

/**
 * API para a IA pessoal do usuário (Claude, ChatGPT, Gemini…).
 *
 *   POST /mcp            servidor MCP (Streamable HTTP, JSON) — token no cabeçalho Authorization: Bearer
 *   POST /mcp/{token}    o mesmo, com o token no endereço (conectores do claude.ai / ChatGPT)
 *   GET  /api/ia/openapi.json   esquema OpenAPI (Ações de GPT personalizado)
 *   POST /api/ia/{ferramenta}   chama uma ferramenta direto (REST)
 *   POST /api/app/api-tokens    cria um token (mostrado uma vez só)
 *
 * As ferramentas agem em nome do dono do token, com o mesmo perfil dele.
 */

routerAdd('POST', '/mcp', (e) => {
	const f = require(`${__hooks}/lib/ferramentas.js`);
	return f.responderMcp(e, f.tokenDoPedido(e));
});

routerAdd('POST', '/mcp/{token}', (e) => {
	return require(`${__hooks}/lib/ferramentas.js`).responderMcp(e, e.request.pathValue('token'));
});

// Sem SSE: quem tentar abrir o canal GET recebe 405 (permitido pela especificação).
routerAdd('GET', '/mcp', (e) => e.json(405, { erro: 'Use POST.' }));
routerAdd('GET', '/mcp/{token}', (e) => e.json(405, { erro: 'Use POST.' }));
routerAdd('DELETE', '/mcp', (e) => e.noContent(405));
routerAdd('DELETE', '/mcp/{token}', (e) => e.noContent(405));

routerAdd('GET', '/api/ia/openapi.json', (e) => {
	const f = require(`${__hooks}/lib/ferramentas.js`);
	return e.json(200, f.openapi(e.app, e));
});

routerAdd('POST', '/api/ia/{ferramenta}', (e) => {
	const f = require(`${__hooks}/lib/ferramentas.js`);
	const u = require(`${__hooks}/lib/util.js`);
	const user = f.usuarioDoToken(e.app, f.tokenDoPedido(e));
	const r = f.executar(e.app, user, e.request.pathValue('ferramenta'), u.corpo(e));
	return e.json(200, r);
});

routerAdd('POST', '/api/app/api-tokens', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const f = require(`${__hooks}/lib/ferramentas.js`);
	const user = u.exigir(e);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('api', 'A API para IA pessoal');
	const b = u.corpo(e);
	const r = f.criarToken(e.app, user, b.nome);
	u.auditar(e.app, user.id, 'api_token', `Criou o token de API "${r.nome}"`, r.id);
	return e.json(200, Object.assign(r, { base: f.baseUrl(e.app, e) }));
});
