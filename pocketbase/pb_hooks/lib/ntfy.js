/// <reference path="../../pb_data/types.d.ts" />

/**
 * Avisos por ntfy (https://ntfy.sh ou servidor próprio): o dono instala o app
 * ntfy no celular e assina o tópico. Tipos: whatsapp (caiu/voltou), erros
 * (post que não saiu, busca automática falhando) e vendas (compras novas).
 * O token (opcional, para tópico protegido) fica em `segredos`.
 */
function enviar(app, tipo, titulo, mensagem, opcoes) {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(app);
	const forcar = opcoes && opcoes.forcar;
	if (!forcar) {
		if (!cfg.getBool('ntfy_ativo')) return false;
		if (tipo === 'whatsapp' && !cfg.getBool('ntfy_whatsapp')) return false;
		if (tipo === 'erros' && !cfg.getBool('ntfy_erros')) return false;
		if (tipo === 'vendas' && !cfg.getBool('ntfy_vendas')) return false;
	}
	const topico = cfg.getString('ntfy_topico').trim();
	if (!topico) {
		if (forcar) throw new BadRequestError('Informe o tópico do ntfy.');
		return false;
	}
	const base = (cfg.getString('ntfy_url') || 'https://ntfy.sh').replace(/\/+$/, '');
	const headers = { 'Content-Type': 'application/json' };
	const token = u.segredo(app, 'ntfy_token');
	if (token) headers['Authorization'] = `Bearer ${token}`;
	const corpo = {
		topic: topico,
		title: `${cfg.getString('nome_empresa') || 'Afiliados Hub'}: ${titulo}`,
		message: mensagem,
		priority: (opcoes && opcoes.prioridade) || 3,
		tags: (opcoes && opcoes.tags) || []
	};
	const link = u.linkBase(app);
	if (link) corpo.click = link + ((opcoes && opcoes.caminho) || '/');
	try {
		const res = $http.send({ url: base, method: 'POST', body: JSON.stringify(corpo), headers: headers, timeout: 15 });
		if (res.statusCode >= 400) {
			if (forcar) throw new BadRequestError(`ntfy respondeu HTTP ${res.statusCode}.`);
			console.log('[ntfy] HTTP', res.statusCode);
			return false;
		}
		return true;
	} catch (err) {
		if (forcar) throw err instanceof BadRequestError ? err : new BadRequestError('Não consegui falar com o servidor ntfy.');
		console.log('[ntfy] falhou:', err);
		return false;
	}
}

module.exports = { enviar };
