/// <reference path="../../pb_data/types.d.ts" />

/**
 * Cliente do WAHA (WhatsApp HTTP API, edição Core/gratuita), que roda como
 * serviço `waha` no mesmo docker-compose e só é acessível pela rede interna.
 *
 * WAHA_URL      padrão http://waha:3000
 * WAHA_API_KEY  a mesma chave configurada no container do WAHA
 */

function base() {
	return ($os.getenv('WAHA_URL') || 'http://waha:3000').replace(/\/+$/, '');
}

function sessao(app) {
	const util = require(`${__hooks}/lib/util.js`);
	return util.config(app).getString('waha_sessao') || 'default';
}

function chamar(metodo, caminho, corpo, extraHeaders) {
	const demo = require(`${__hooks}/lib/demo.js`);
	if (demo.ativo()) return demo.waha(metodo, caminho);
	const headers = Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json' }, extraHeaders || {});
	const key = $os.getenv('WAHA_API_KEY');
	if (key) headers['X-Api-Key'] = key;
	let res;
	try {
		res = $http.send({
			url: base() + caminho,
			method: metodo,
			body: corpo == null ? '' : JSON.stringify(corpo),
			headers: headers,
			timeout: 30
		});
	} catch (err) {
		throw new BadRequestError('WhatsApp (WAHA) fora do ar ou inacessível.');
	}
	let json = res.json;
	if (json == null) {
		try {
			json = JSON.parse(toString(res.body));
		} catch (_) {
			json = null;
		}
	}
	return { status: res.statusCode, json: json };
}

/**
 * Envio de mensagem: espera mais (foto em alta pode demorar) e, quando não dá para
 * saber se saiu (sem resposta, tempo esgotado ou erro 5xx do WAHA), lança um erro
 * marcado `incerto` — quem chamou confere no chat antes de tentar de novo,
 * para não mandar a mesma oferta duas vezes.
 */
function enviarComConfirmacao(caminho, corpo, contexto) {
	const demo = require(`${__hooks}/lib/demo.js`);
	if (demo.ativo()) return demo.waha('POST', caminho);
	const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
	const key = $os.getenv('WAHA_API_KEY');
	if (key) headers['X-Api-Key'] = key;
	let res;
	try {
		res = $http.send({ url: base() + caminho, method: 'POST', body: JSON.stringify(corpo), headers: headers, timeout: 120 });
	} catch (err) {
		const e = new Error(`${contexto}: sem resposta do WhatsApp (pode ter saído)`);
		e.incerto = true;
		throw e;
	}
	let json = res.json;
	if (json == null) {
		try {
			json = JSON.parse(toString(res.body));
		} catch (_) {
			json = null;
		}
	}
	const r = { status: res.statusCode, json: json };
	if (r.status >= 500) {
		const e = new Error(falhou(r, contexto).message + ' (pode ter saído)');
		e.incerto = true;
		throw e;
	}
	if (r.status >= 400) throw falhou(r, contexto);
	return r;
}

/** Tira formatação e espaços para comparar textos do WhatsApp. */
function textoComparavel(t) {
	return String(t || '')
		.replace(/[*_~`]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 80);
}

/**
 * A mensagem já está no chat? true = achou · false = conferiu e não está ·
 * null = não deu para conferir. `desde` em segundos (unix).
 */
function jaEnviada(app, chatId, texto, nomeSessao, desde) {
	try {
		const lista = mensagens(app, chatId, 15, nomeSessao);
		const alvo = textoComparavel(texto);
		if (!alvo) return null;
		return lista.some((m) => (!m.ts || m.ts >= desde - 120) && textoComparavel(m.texto) === alvo);
	} catch (_) {
		return null;
	}
}

function falhou(r, contexto) {
	const msg = r.json && (r.json.message || r.json.error) ? `: ${r.json.message || r.json.error}` : '';
	return new BadRequestError(`${contexto} (WAHA HTTP ${r.status})${msg}`);
}

/** Estado da sessão: STOPPED | STARTING | SCAN_QR_CODE | WORKING | FAILED | INEXISTENTE. */
function status(app, nomeSessao) {
	const s = nomeSessao || sessao(app);
	const r = chamar('GET', `/api/sessions/${encodeURIComponent(s)}`);
	if (r.status === 404) return { sessao: s, status: 'INEXISTENTE', conta: null };
	if (r.status >= 400) throw falhou(r, 'Não consegui ler o status do WhatsApp');
	const j = r.json || {};
	return {
		sessao: s,
		status: j.status || 'DESCONHECIDO',
		conta: j.me ? { id: j.me.id || '', nome: j.me.pushName || '' } : null
	};
}

/** Espera a sessão sair de STARTING (até `segundos`). */
function aguardar(app, s, segundos) {
	let st = status(app, s);
	for (let i = 0; i < segundos && st.status === 'STARTING'; i++) {
		sleep(1000);
		st = status(app, s);
	}
	return st;
}

/**
 * Cria (se preciso) e inicia a sessão.
 * Sessão em FAILED continua carregada no WAHA — ali o /start não faz nada
 * ("already running"). Então: reinicia; se continuar falhando (ex.: o
 * aparelho foi desconectado pelo celular e o login salvo não vale mais),
 * apaga o login antigo e reinicia, o que gera um QR novo.
 */
function iniciar(app, nomeSessao, opcoes) {
	const s = nomeSessao || sessao(app);
	const atual = status(app, s);
	const sid = encodeURIComponent(s);
	const novoLogin = !!(opcoes && opcoes.novoLogin);
	if (atual.status === 'STARTING') {
		// preso em "Iniciando" (o WAHA reiniciou e o WhatsApp não terminou de carregar):
		// reinicia mantendo o login; se continuar preso e a pessoa pediu, apaga o login e gera QR novo
		if (!novoLogin) {
			const r = chamar('POST', `/api/sessions/${sid}/restart`);
			if (r.status >= 400) throw falhou(r, 'Não consegui reiniciar a sessão do WhatsApp');
			const st = aguardar(app, s, 15);
			if (st.status === 'STARTING') st.travado = true;
			return st;
		}
		return refazerLogin(app, s);
	}
	if (atual.status === 'INEXISTENTE') {
		const r = chamar('POST', '/api/sessions', { name: s, start: true });
		if (r.status >= 400) throw falhou(r, 'Não consegui criar a sessão do WhatsApp');
	} else if (atual.status === 'STOPPED') {
		const r = chamar('POST', `/api/sessions/${sid}/start`);
		if (r.status >= 400) throw falhou(r, 'Não consegui iniciar a sessão do WhatsApp');
	} else if (atual.status === 'FAILED') {
		const r = chamar('POST', `/api/sessions/${sid}/restart`);
		if (r.status >= 400) throw falhou(r, 'Não consegui reiniciar a sessão do WhatsApp');
		let st = aguardar(app, s, 8);
		if (st.status !== 'FAILED') return st;
		return refazerLogin(app, s);
	}
	return status(app, s);
}

/** Apaga o login salvo e inicia de novo: a sessão volta pedindo QR (ou código). */
function refazerLogin(app, s) {
	const sid = encodeURIComponent(s);
	let st;
	const l = chamar('POST', `/api/sessions/${sid}/logout`);
	if (l.status >= 400) throw falhou(l, 'Não consegui limpar o login antigo do WhatsApp');
	st = status(app, s);
	if (st.status === 'STOPPED' || st.status === 'FAILED')
		chamar('POST', `/api/sessions/${sid}/start`);
	st = aguardar(app, s, 8);
	if (st.status === 'FAILED' || st.status === 'STARTING') {
		throw new BadRequestError(
			'O WhatsApp continua sem iniciar mesmo com um login novo — quase sempre é o WAHA do servidor desatualizado (o WhatsApp recusa versões antigas: "Client outdated (405)" no log). Peça para atualizar a instância (SaaS Hub → Atualizar, que baixa o WAHA novo) e conecte de novo.'
		);
	}
	st.relogin = true; // o login antigo foi apagado: precisa ler o QR (ou digitar o código) de novo
	return st;
}

/**
 * Vigia (cron): sessão presa em "Iniciando" não envia nada. Passou de 10 min
 * assim, reinicia (mantendo o login) — no máximo 1 vez a cada 30 min.
 * Devolve true quando reiniciou.
 */
function destravar(app, s, st) {
	const chave = 'wa_iniciando_' + s;
	const loja = app.store();
	if (!st || st.status !== 'STARTING') {
		loja.remove(chave);
		return false;
	}
	const agora = Date.now();
	const reg = loja.get(chave) || { desde: agora, tentativa: 0 };
	if (!loja.has(chave)) loja.set(chave, reg);
	if (agora - reg.desde < 10 * 60000 || agora - reg.tentativa < 30 * 60000) return false;
	loja.set(chave, { desde: reg.desde, tentativa: agora });
	const r = chamar('POST', `/api/sessions/${encodeURIComponent(s)}/restart`);
	console.log('[whatsapp] sessão', s, 'presa em STARTING desde', new Date(reg.desde).toISOString(), '→ restart', r.status);
	return r.status < 400;
}

/** QR code para parear (PNG em base64). */
function qr(app, nomeSessao) {
	const s = nomeSessao || sessao(app);
	const r = chamar('GET', `/api/${encodeURIComponent(s)}/auth/qr?format=image`);
	if (r.status >= 400 || !r.json) throw falhou(r, 'QR code indisponível — inicie a conexão e aguarde alguns segundos');
	return { mimetype: r.json.mimetype || 'image/png', data: r.json.data || '' };
}

/**
 * Código de pareamento (alternativa ao QR): o WhatsApp do celular pede um
 * código de 8 caracteres em "Conectar com número de telefone". Só funciona
 * com a sessão aguardando pareamento (SCAN_QR_CODE).
 */
function codigoPareamento(app, nomeSessao, telefone) {
	const s = nomeSessao || sessao(app);
	let fone = String(telefone || '').replace(/\D/g, '');
	if (fone.length === 10 || fone.length === 11) fone = '55' + fone; // número brasileiro sem o 55
	if (fone.length < 12 || fone.length > 15) throw new BadRequestError('Informe o número com DDD (ex.: 11 91234-5678).');
	const r = chamar('POST', `/api/${encodeURIComponent(s)}/auth/request-code`, { phoneNumber: fone });
	if (r.status === 422) throw new BadRequestError('Clique em “Conectar WhatsApp” e aguarde aparecer o QR code antes de pedir o código.');
	if (r.status >= 400) throw falhou(r, 'Não consegui gerar o código');
	const bruto = String((r.json && r.json.code) || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
	if (!bruto) throw new BadRequestError('O WhatsApp não devolveu o código — tente de novo em alguns segundos.');
	return { codigo: bruto.length === 8 ? bruto.slice(0, 4) + '-' + bruto.slice(4) : bruto, telefone: fone };
}

function sair(app, nomeSessao) {
	const s = nomeSessao || sessao(app);
	const r = chamar('POST', `/api/sessions/${encodeURIComponent(s)}/logout`);
	if (r.status >= 400 && r.status !== 404) throw falhou(r, 'Não consegui desconectar o WhatsApp');
	return true;
}

function idDe(v) {
	if (!v) return '';
	if (typeof v === 'string') return v;
	return v._serialized || v.id || v.JID || v.jid || '';
}

/** Lista grupos e canais (só canais em que a conta é dona/admin). */
/** Grupos de que o número participa: [{ chat_id, nome, tipo: 'grupo' }]. */
function listarGrupos(app) {
	const s = sessao(app);
	const out = [];
	const g = chamar('GET', `/api/${encodeURIComponent(s)}/groups`);
	if (g.status >= 400) throw falhou(g, 'Não consegui listar os grupos');
	let grupos = g.json || [];
	if (!Array.isArray(grupos)) grupos = Object.keys(grupos).map((k) => Object.assign({ id: k }, grupos[k]));
	for (const it of grupos) {
		const id = idDe(it.id) || idDe(it.JID) || idDe(it);
		if (!id) continue;
		out.push({ chat_id: id, nome: it.subject || it.name || it.Name || (it.groupMetadata && it.groupMetadata.subject) || id, tipo: 'grupo' });
	}
	return out;
}

function listarChats(app) {
	const s = sessao(app);
	const out = listarGrupos(app);
	// canais: nem todo motor suporta — falha aqui não impede os grupos
	const c = chamar('GET', `/api/${encodeURIComponent(s)}/channels`);
	if (c.status < 400 && Array.isArray(c.json)) {
		for (const it of c.json) {
			const role = String(it.role || '').toUpperCase();
			if (role && role !== 'OWNER' && role !== 'ADMIN') continue;
			const id = idDe(it.id);
			if (id) out.push({ chat_id: id, nome: it.name || id, tipo: 'canal' });
		}
	}
	return out;
}

function ehCanal(chatId) {
	return /@newsletter$/.test(String(chatId || ''));
}

function digitando(app, chatId, ligado, nomeSessao) {
	if (ehCanal(chatId)) return;
	try {
		chamar('POST', ligado ? '/api/startTyping' : '/api/stopTyping', { session: nomeSessao || sessao(app), chatId: chatId });
	} catch (_) {}
}

/** Envia texto com prévia do link. Devolve o id da mensagem (quando o WAHA informa). */
function enviarTexto(app, chatId, texto, nomeSessao) {
	const r = enviarComConfirmacao(
		'/api/sendText',
		{
			session: nomeSessao || sessao(app),
			chatId: chatId,
			text: texto,
			linkPreview: true,
			linkPreviewHighQuality: true
		},
		'Falha ao enviar'
	);
	const j = r.json || {};
	return idDe(j.id) || idDe(j.key && j.key.id) || '';
}

/**
 * Acha um canal pelo link de convite (https://whatsapp.com/channel/<código>),
 * pelo código ou pelo id (...@newsletter). A conta precisa ser dona/admin para postar.
 */
function canalPorConvite(app, entrada) {
	const txt = String(entrada || '').trim();
	let ref = txt;
	const m = /whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i.exec(txt);
	if (m) ref = m[1];
	if (!/^[A-Za-z0-9_-]+(@newsletter)?$/.test(ref) && !/^\d+@newsletter$/.test(ref)) {
		throw new BadRequestError('Cole o link do canal (whatsapp.com/channel/...) ou o id que termina em @newsletter.');
	}
	const s = sessao(app);
	const r = chamar('GET', `/api/${encodeURIComponent(s)}/channels/${encodeURIComponent(ref)}`);
	if (r.status === 404) throw new BadRequestError('Canal não encontrado. Confira o link.');
	if (r.status >= 400 || !r.json) throw falhou(r, 'Não consegui consultar o canal');
	const id = idDe(r.json.id);
	if (!ehCanal(id)) throw new BadRequestError('O WhatsApp não devolveu o id do canal.');
	const role = String(r.json.role || '').toUpperCase();
	return { chat_id: id, nome: r.json.name || id, tipo: 'canal', role: role, podePostar: !role || role === 'OWNER' || role === 'ADMIN' };
}

/**
 * Grupo pelo link de convite (chat.whatsapp.com/CODIGO). Se o número ainda não
 * participa, entra no grupo (para conseguir ler as mensagens).
 * Devolve { chat_id, nome, tipo: 'grupo', entrou }.
 */
function grupoPorConvite(app, entrada) {
	const txt = String(entrada || '').trim();
	const m = /chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,40})/i.exec(txt);
	if (!m) throw new BadRequestError('Cole o link de convite do grupo (chat.whatsapp.com/...).');
	const codigo = m[1];
	const s = encodeURIComponent(sessao(app));
	let id = '';
	let nome = '';
	const info = chamar('GET', `/api/${s}/groups/join-info?code=${encodeURIComponent(codigo)}`);
	if (info.status === 404) throw new BadRequestError('Convite inválido ou expirado. Peça um link novo ao dono do grupo.');
	if (info.status < 400 && info.json) {
		const j = info.json;
		id = idDe(j.id) || idDe(j.JID) || idDe(j.jid) || '';
		nome = j.subject || j.name || j.Name || j.Subject || '';
	}
	const jaParticipa = id ? listarGrupos(app).some((g) => g.chat_id === id) : false;
	let entrou = false;
	if (!jaParticipa) {
		const r = chamar('POST', `/api/${s}/groups/join`, { code: codigo });
		if (r.status >= 400) {
			if (r.status === 404 || r.status === 410) throw new BadRequestError('Convite inválido ou expirado. Peça um link novo ao dono do grupo.');
			throw falhou(r, 'Não consegui entrar no grupo');
		}
		const j = r.json || {};
		id = idDe(j.id) || idDe(j.JID) || idDe(j.jid) || idDe(j.groupId) || (typeof j === 'string' ? j : '') || id;
		entrou = true;
	}
	if (!/@g\.us$/.test(id)) throw new BadRequestError('O WhatsApp não devolveu o id do grupo. Confira o link.');
	if (!nome) {
		const g = listarGrupos(app).filter((x) => x.chat_id === id)[0];
		nome = (g && g.nome) || id;
	}
	return { chat_id: id, nome: nome, tipo: 'grupo', entrou: entrou };
}

/**
 * Texto com o cartão de prévia GRANDE do link (foto em alta qualidade em cima,
 * título e descrição embaixo). preview: { url, titulo, descricao, imagem }.
 * `url` precisa aparecer no texto. Motores GOWS/NOWEB (WAHA Core).
 */
function imagemLeve(url) {
	// a Shopee entrega a mesma foto reduzida (640 px, ~4x mais leve): o WAHA baixa e sobe mais rápido,
	// e falha menos ao gerar a foto grande da prévia
	const s = String(url || '');
	if (/^https:\/\/(cf\.shopee\.com\.br|down-[a-z]+\.img\.susercontent\.com)\/file\/[A-Za-z0-9_-]+$/.test(s)) return s + '@resize_w640_nl';
	return s;
}

/** A resposta do WAHA traz a mensagem com só a miniatura pequena (sem a foto grande)? */
function previaSemFotoGrande(j) {
	let s = '';
	try {
		s = JSON.stringify(j || {}).toLowerCase();
	} catch (_) {
		return false;
	}
	return s.indexOf('jpegthumbnail') >= 0 && s.indexOf('thumbnaildirectpath') < 0;
}

function enviarPreviaGrande(app, chatId, texto, preview, nomeSessao, info) {
	const corpo = {
		session: nomeSessao || sessao(app),
		chatId: chatId,
		text: texto,
		linkPreviewHighQuality: true,
		preview: { url: preview.url, title: preview.titulo || '', description: preview.descricao || '' }
	};
	if (preview.imagem) corpo.preview.image = { url: imagemLeve(preview.imagem) };
	const r = enviarComConfirmacao('/api/send/link-custom-preview', corpo, 'Falha ao enviar a prévia grande');
	const j = r.json || {};
	if (info) info.semFotoGrande = previaSemFotoGrande(j);
	return idDe(j.id) || idDe(j.key && j.key.id) || '';
}

/** Envia a foto do produto (grande) com o texto na legenda. */
function enviarImagem(app, chatId, urlImagem, legenda, nomeSessao) {
	const r = enviarComConfirmacao(
		'/api/sendImage',
		{
			session: nomeSessao || sessao(app),
			chatId: chatId,
			file: { url: urlImagem, mimetype: 'image/jpeg', filename: 'oferta.jpg' },
			caption: legenda
		},
		'Falha ao enviar a imagem'
	);
	const j = r.json || {};
	return idDe(j.id) || idDe(j.key && j.key.id) || '';
}

/** Canais que a conta SEGUE (não é dona/admin) — candidatos a fonte de ofertas. */
function canaisSeguidos(app) {
	const s = sessao(app);
	const c = chamar('GET', `/api/${encodeURIComponent(s)}/channels`);
	if (c.status >= 400) throw falhou(c, 'Não consegui listar os canais');
	const out = [];
	for (const it of Array.isArray(c.json) ? c.json : []) {
		const role = String(it.role || '').toUpperCase();
		if (role === 'OWNER' || role === 'ADMIN') continue;
		const id = idDe(it.id);
		if (id) out.push({ chat_id: id, nome: it.name || id, tipo: 'canal' });
	}
	return out;
}

/** Converte uma mensagem do WAHA (formatos variam por motor) em { id, ts, texto }. */
function normalizarMensagem(m) {
	if (!m) return null;
	const msg = m.message || m._data || {};
	const texto =
		m.body ||
		m.text ||
		m.caption ||
		(msg.conversation || '') ||
		(msg.extendedTextMessage && msg.extendedTextMessage.text) ||
		(msg.imageMessage && msg.imageMessage.caption) ||
		'';
	let ts = Number(m.timestamp || m.messageTimestamp || m.t || 0);
	if (ts > 1e12) ts = Math.floor(ts / 1000); // veio em ms
	return { id: idDe(m.id) || String(m.serverId || ''), ts: ts, texto: String(texto || '') };
}

/**
 * Últimas mensagens de um canal/grupo (mais antigas primeiro). Tenta a lista de
 * mensagens do chat e, para canais, a prévia de mensagens do canal.
 */
function mensagens(app, chatId, limite, nomeSessao) {
	const s = encodeURIComponent(nomeSessao || sessao(app));
	const n = Math.min(100, Math.max(1, Number(limite || 30)));
	const tentativas = [`/api/${s}/chats/${encodeURIComponent(chatId)}/messages?limit=${n}&downloadMedia=false`];
	if (ehCanal(chatId)) tentativas.push(`/api/${s}/channels/${encodeURIComponent(chatId)}/messages/preview?limit=${n}&todayOnly=false`);
	let ultimo = null;
	for (const caminho of tentativas) {
		const r = chamar('GET', caminho);
		if (r.status < 400 && Array.isArray(r.json)) {
			return r.json
				.map(normalizarMensagem)
				.filter((m) => m && m.texto)
				.sort((a, b) => a.ts - b.ts);
		}
		ultimo = r;
	}
	throw falhou(ultimo || { status: 0, json: null }, 'Não consegui ler as mensagens');
}

/** Nome da sessão do número reserva ('' = sem reserva). */
/**
 * Confere se o número tem WhatsApp e devolve o chatId certo (o WhatsApp
 * resolve sozinho números antigos sem o 9). null = número sem WhatsApp.
 */
function chatDoNumero(app, digitos) {
	const s = sessao(app);
	const r = chamar('GET', `/api/contacts/check-exists?phone=${encodeURIComponent(digitos)}&session=${encodeURIComponent(s)}`);
	if (r.status >= 400) throw falhou(r, 'Não consegui conferir o número');
	const j = r.json || {};
	if (j.numberExists === false) return null;
	return idDe(j.chatId) || digitos + '@c.us';
}

function sessaoReserva(app) {
	const util = require(`${__hooks}/lib/util.js`);
	return util.config(app).getString('waha_sessao_reserva').trim();
}

module.exports = { destravar, listarGrupos, grupoPorConvite, imagemLeve, previaSemFotoGrande, jaEnviada, codigoPareamento, chatDoNumero, enviarPreviaGrande, enviarImagem, canaisSeguidos, mensagens, normalizarMensagem, sessaoReserva, status, iniciar, qr, sair, listarChats, digitando, enviarTexto, ehCanal, canalPorConvite };
