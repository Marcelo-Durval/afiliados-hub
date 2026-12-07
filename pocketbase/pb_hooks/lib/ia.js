/// <reference path="../../pb_data/types.d.ts" />

/**
 * Texto do post com IA — Claude (API de Mensagens), Google Gemini
 * (generateContent), ChatGPT (API Responses da OpenAI) ou OpenRouter (chat/completions), via HTTP — o runtime dos hooks
 * do PocketBase não é Node, então o SDK oficial não roda aqui).
 *
 * A IA escreve com os campos {titulo} {preco} {preco_de} {cupom} {parcelamento}
 * {link}… no lugar dos valores: preço, cupom e link são sempre preenchidos pelo
 * sistema, então a IA não tem como inventar um preço ou trocar o link.
 * O texto fica guardado na oferta (reaproveitado em todos os canais) e há um
 * teto mensal de gerações. Só é usado no agendamento manual.
 */

const URL_API = () => $os.getenv('IA_API_URL') || 'https://api.anthropic.com/v1/messages';
const URL_OPENAI = () => ($os.getenv('OPENAI_API_URL') || 'https://api.openai.com/v1').replace(/\/+$/, '');
const URL_OPENROUTER = () => ($os.getenv('OPENROUTER_API_URL') || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const URL_GEMINI = () => ($os.getenv('GEMINI_API_URL') || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');

/** Provedor escolhido e a chave dele. */
function provedor(cfg) {
	const p = cfg.getString('ia_provedor');
	return p === 'gemini' || p === 'openai' || p === 'openrouter' ? p : 'claude';
}
const SEGREDO = { claude: 'ia_key', gemini: 'gemini_key', openai: 'openai_key', openrouter: 'openrouter_key' };
function chaveDo(app, prov) {
	return require(`${__hooks}/lib/util.js`).segredo(app, SEGREDO[prov] || 'ia_key');
}

const SISTEMA = [
	'Você escreve posts curtos de ofertas para canais de WhatsApp de achadinhos, em português do Brasil.',
	'Regras obrigatórias:',
	'- Use EXATAMENTE estes campos no lugar dos valores, sem escrever números de preço: {titulo}, {preco}, {preco_de}, {desconto}, {cupom}, {parcelamento}, {preco_pix}, {loja_oficial}, {link}. O sistema troca os campos pelos valores reais.',
	'- {preco} é o preço normal da loja (o do cartão): nunca escreva "à vista" ao lado dele. Se "tem.preco_pix" for verdadeiro, mostre também "{preco_pix} no Pix".',
	'- Inclua {link} uma vez, numa linha própria perto do fim.',
	'- Só use {preco_de}, {desconto}, {cupom}, {parcelamento} ou {loja_oficial} se o dado existir nas informações do produto (o campo "tem" indica). {loja_oficial} vira o texto "Loja oficial" (ex.: "✅ {loja_oficial}").',
	'- Não invente características, avaliações, garantias, frete grátis, "menor preço" ou "últimas unidades" que não estejam nos dados.',
	'- Formatação do WhatsApp: *negrito*, _itálico_, ~riscado~. Sem markdown de títulos (#), sem listas numeradas longas.',
	'- No máximo 600 caracteres. Termine com uma linha curta em itálico dizendo que preço e estoque podem mudar.',
	'- Responda só com o texto do post, sem comentários antes ou depois.'
].join('\n');

function mesAtual() {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Disponível? (ligada, com chave ou em demonstração) */
function disponivel(app) {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(app);
	if (!cfg.getBool('ia_ativa')) return false;
	return require(`${__hooks}/lib/demo.js`).ativo() || !!chaveDo(app, provedor(cfg));
}

function dadosDoProduto(o) {
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const obj = modelo.ofertaParaObjeto(o);
	const vars = modelo.variaveis(obj, 'LINK');
	return {
		titulo: obj.titulo,
		descricao_da_equipe: obj.descricao_curta || '',
		loja: obj.loja,
		loja_oficial: o.getBool('loja_oficial'),
		vendas: obj.vendas,
		avaliacao: obj.avaliacao,
		preco_caiu_desde_a_ultima_vez: o.getFloat('queda_pct') > 0,
		tem: {
			preco_de: !!vars.preco_de,
			desconto: !!vars.desconto,
			cupom: !!vars.cupom,
			parcelamento: !!vars.parcelamento,
			preco_pix: !!vars.preco_pix,
			loja_oficial: !!vars.loja_oficial
		}
	};
}

/** Exemplos de estilo: as primeiras variações dos modelos de post do afiliado. */
function exemplos(app) {
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const out = [];
	for (const m of app.findRecordsByFilter('modelos', 'sorteio = false', 'created', 20, 0)) {
		const v = modelo.variacoesDe(m)[0];
		if (v && out.length < 3) out.push(v);
	}
	return out;
}

/** Instruções do post (com o tom de voz do afiliado). */
function sistemaPadrao(cfg) {
	return SISTEMA + (cfg.getString('ia_tom') ? `\nTom de voz pedido pelo afiliado: ${cfg.getString('ia_tom')}` : '');
}

function chamarClaude(app, cfg, prompt, sis, modelo) {
	const u = require(`${__hooks}/lib/util.js`);
	const chave = u.segredo(app, 'ia_key');
	if (!chave) throw new BadRequestError('Informe a chave da API do Claude em Configurações → Textos e IA.');
	const modeloId = String(modelo || cfg.getString('ia_modelo') || 'claude-opus-5-5').trim();
	if (!/^[\w.:\-]+$/.test(modeloId)) throw new BadRequestError('Código do modelo do Claude inválido.');
	const corpo = {
		model: modeloId,
		max_tokens: 4000,
		output_config: { effort: 'low' }, // texto curto: pouco raciocínio, resposta rápida
		system: sis || sistemaPadrao(cfg),
		messages: [{ role: 'user', content: prompt }]
	};
	const headers = {
		'content-type': 'application/json',
		'x-api-key': chave,
		'anthropic-version': '2023-06-01'
	};
	// se o modelo recusar, a própria API tenta um modelo reserva (Haiku não tem reserva no servidor)
	if (modeloId !== 'claude-haiku-5-5') {
		corpo.fallbacks = 'default';
		headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
	}
	let res;
	try {
		res = $http.send({ url: URL_API(), method: 'POST', body: JSON.stringify(corpo), headers: headers, timeout: 90 });
	} catch (err) {
		throw new BadRequestError('Não consegui falar com a API do Claude (rede).');
	}
	let j = res.json;
	if (!j) {
		try {
			j = JSON.parse(toString(res.body));
		} catch (_) {
			j = {};
		}
	}
	if (res.statusCode === 401) throw new BadRequestError('Chave da API do Claude inválida.');
	if (res.statusCode === 429) throw new BadRequestError('Limite de uso da API do Claude atingido — tente em instantes.');
	if (res.statusCode >= 400) throw new BadRequestError(`API do Claude: ${(j.error && j.error.message) || 'HTTP ' + res.statusCode}`);
	if (j.stop_reason === 'refusal') throw new BadRequestError('A IA recusou escrever este post. Use um modelo pronto.');
	const texto = (j.content || [])
		.filter((b) => b.type === 'text')
		.map((b) => b.text)
		.join('')
		.trim();
	if (!texto) throw new BadRequestError('A IA não devolveu texto.');
	return texto;
}

function lerJson(res) {
	if (res.json) return res.json;
	try {
		return JSON.parse(toString(res.body));
	} catch (_) {
		return {};
	}
}

function chamarGemini(app, cfg, prompt, sis, modelo) {
	const chave = chaveDo(app, 'gemini');
	if (!chave) throw new BadRequestError('Informe a chave da API do Gemini em Configurações → Textos e IA.');
	const modeloId = String(modelo || cfg.getString('ia_modelo_gemini') || 'gemini-flash-latest').replace(/^models\//, '').trim();
	if (!/^[\w.\-]+$/.test(modeloId)) throw new BadRequestError('Código do modelo do Gemini inválido.');
	const corpo = {
		systemInstruction: { parts: [{ text: sis || sistemaPadrao(cfg) }] },
		contents: [{ role: 'user', parts: [{ text: prompt }] }],
		// folga para o "raciocínio" dos modelos que pensam antes de responder (conta nos tokens de saída)
		generationConfig: { maxOutputTokens: 8192, temperature: 0.9 }
	};
	let res;
	try {
		res = $http.send({
			url: `${URL_GEMINI()}/models/${modeloId}:generateContent`,
			method: 'POST',
			body: JSON.stringify(corpo),
			headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
			timeout: 90
		});
	} catch (err) {
		throw new BadRequestError('Não consegui falar com a API do Gemini (rede).');
	}
	const j = lerJson(res);
	const msg = (j.error && j.error.message) || 'HTTP ' + res.statusCode;
	if (res.statusCode === 400 && /api key/i.test(msg)) throw new BadRequestError('Chave da API do Gemini inválida.');
	if (res.statusCode === 401 || res.statusCode === 403) throw new BadRequestError('Chave da API do Gemini inválida ou sem acesso a este modelo.');
	if (res.statusCode === 404) throw new BadRequestError(`O Gemini não encontrou o modelo "${modeloId}". Use "Carregar modelos" em Configurações.`);
	if (res.statusCode === 429) throw new BadRequestError('Limite de uso da API do Gemini atingido — tente em instantes.');
	if (res.statusCode >= 400) throw new BadRequestError(`API do Gemini: ${msg}`);
	if (j.promptFeedback && j.promptFeedback.blockReason) throw new BadRequestError('O Gemini bloqueou este pedido. Use um modelo pronto.');
	const cand = (j.candidates || [])[0] || {};
	const texto = ((cand.content && cand.content.parts) || [])
		.filter((p) => p.text && !p.thought)
		.map((p) => p.text)
		.join('')
		.trim();
	if (!texto) {
		if (cand.finishReason === 'SAFETY' || cand.finishReason === 'PROHIBITED_CONTENT') throw new BadRequestError('O Gemini recusou escrever este post. Use um modelo pronto.');
		if (cand.finishReason === 'MAX_TOKENS') throw new BadRequestError('O Gemini não terminou o texto (limite de tamanho). Tente outro modelo.');
		throw new BadRequestError('A IA não devolveu texto.');
	}
	return texto;
}

/** ChatGPT pela API Responses da OpenAI (funciona com os modelos atuais, com ou sem raciocínio). */
function chamarOpenAI(app, cfg, prompt, sis, modelo) {
	const chave = chaveDo(app, 'openai');
	if (!chave) throw new BadRequestError('Informe a chave da API da OpenAI (ChatGPT) em Configurações → Textos e IA.');
	const escolhido = String(modelo || cfg.getString('ia_modelo_openai') || '').trim();
	const modeloId = !escolhido || escolhido === 'auto' ? modeloOpenAIAutomatico(app) : escolhido;
	if (!/^[\w.:\-]+$/.test(modeloId)) throw new BadRequestError('Código do modelo da OpenAI inválido.');
	const corpo = {
		model: modeloId,
		instructions: sis || sistemaPadrao(cfg),
		input: prompt,
		// folga para o raciocínio dos modelos que pensam antes de responder (conta nos tokens de saída)
		max_output_tokens: 8000,
		store: false
	};
	let res;
	try {
		res = $http.send({
			url: `${URL_OPENAI()}/responses`,
			method: 'POST',
			body: JSON.stringify(corpo),
			headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}` },
			timeout: 90
		});
	} catch (err) {
		throw new BadRequestError('Não consegui falar com a API da OpenAI (rede).');
	}
	const j = lerJson(res);
	const erro = j.error || {};
	const msg = erro.message || 'HTTP ' + res.statusCode;
	if (res.statusCode === 401) throw new BadRequestError('Chave da API da OpenAI inválida.');
	if (res.statusCode === 429 && /quota|billing/i.test(String(erro.code || '') + msg)) throw new BadRequestError('A conta da OpenAI está sem crédito (insufficient_quota). Adicione crédito em platform.openai.com → Billing.');
	if (res.statusCode === 429) throw new BadRequestError('Limite de uso da API da OpenAI atingido — tente em instantes.');
	if (res.statusCode === 404 || erro.code === 'model_not_found') throw new BadRequestError(`A OpenAI não encontrou o modelo "${modeloId}" para esta chave. Use "Carregar modelos" em Configurações.`);
	if (res.statusCode >= 400) throw new BadRequestError(`API da OpenAI: ${msg}`);
	const partes = [];
	let recusou = false;
	for (const item of j.output || []) {
		if (item.type !== 'message') continue;
		for (const c of item.content || []) {
			if (c.type === 'output_text' && c.text) partes.push(c.text);
			if (c.type === 'refusal') recusou = true;
		}
	}
	const texto = partes.join('').trim();
	if (!texto) {
		if (recusou) throw new BadRequestError('O ChatGPT recusou escrever este post. Use um modelo pronto.');
		if (j.status === 'incomplete') throw new BadRequestError('O ChatGPT não terminou o texto (limite de tamanho). Tente outro modelo.');
		throw new BadRequestError('A IA não devolveu texto.');
	}
	return texto;
}

/**
 * OpenRouter: uma chave para vários modelos (GPT, Claude, Gemini, Llama…),
 * no formato chat/completions da OpenAI. "openrouter/auto" deixa o OpenRouter escolher.
 */
function chamarOpenRouter(app, cfg, prompt, sis, modelo) {
	const chave = chaveDo(app, 'openrouter');
	if (!chave) throw new BadRequestError('Informe a chave do OpenRouter em Configurações → Textos e IA.');
	const modeloId = String(modelo || cfg.getString('ia_modelo_openrouter') || 'openrouter/auto').trim();
	if (!/^[\w.:\/\-]+$/.test(modeloId)) throw new BadRequestError('Código do modelo do OpenRouter inválido.');
	const corpo = {
		model: modeloId,
		messages: [
			{ role: 'system', content: sis || sistemaPadrao(cfg) },
			{ role: 'user', content: prompt }
		],
		// folga para modelos que raciocinam antes de responder
		max_tokens: 8000
	};
	let res;
	try {
		res = $http.send({
			url: `${URL_OPENROUTER()}/chat/completions`,
			method: 'POST',
			body: JSON.stringify(corpo),
			// identificação do app no painel do OpenRouter (opcional)
			headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}`, 'x-title': 'Afiliados Hub' },
			timeout: 90
		});
	} catch (err) {
		throw new BadRequestError('Não consegui falar com o OpenRouter (rede).');
	}
	const j = lerJson(res);
	const msg = (j.error && j.error.message) || 'HTTP ' + res.statusCode;
	if (res.statusCode === 401) throw new BadRequestError('Chave do OpenRouter inválida.');
	if (res.statusCode === 402) throw new BadRequestError('A conta do OpenRouter está sem crédito. Adicione em openrouter.ai → Credits, ou use um modelo gratuito (":free").');
	if (res.statusCode === 429) throw new BadRequestError('Limite de uso do OpenRouter atingido (nos modelos gratuitos o limite é menor) — tente em instantes.');
	if ((res.statusCode === 400 || res.statusCode === 404) && /model/i.test(msg)) throw new BadRequestError(`O OpenRouter não encontrou o modelo "${modeloId}". Use "Carregar modelos" em Configurações.`);
	if (res.statusCode >= 400) throw new BadRequestError(`OpenRouter: ${msg}`);
	// erro do provedor por trás pode vir com 200 e "error" dentro da escolha
	const escolha = (j.choices || [])[0] || {};
	if (escolha.error) throw new BadRequestError(`OpenRouter: ${escolha.error.message || 'o modelo falhou'}`);
	const conteudo = escolha.message && escolha.message.content;
	const texto = (Array.isArray(conteudo) ? conteudo.map((c) => c.text || '').join('') : String(conteudo || '')).trim();
	if (!texto) {
		if (escolha.finish_reason === 'length') throw new BadRequestError('O modelo não terminou o texto (limite de tamanho). Tente outro modelo.');
		throw new BadRequestError('A IA não devolveu texto.');
	}
	return texto;
}

/** Modelos do OpenRouter que respondem texto (a lista é pública). */
function modelosOpenRouter(app) {
	const chave = chaveDo(app, 'openrouter');
	let res;
	try {
		res = $http.send({ url: `${URL_OPENROUTER()}/models`, method: 'GET', headers: chave ? { authorization: `Bearer ${chave}` } : {}, timeout: 30 });
	} catch (err) {
		throw new BadRequestError('Não consegui falar com o OpenRouter (rede).');
	}
	const j = lerJson(res);
	if (res.statusCode >= 400) throw new BadRequestError(`OpenRouter: ${(j.error && j.error.message) || 'HTTP ' + res.statusCode}`);
	const lista = [];
	for (const m of j.data || []) {
		const id = String(m.id || '');
		if (!id) continue;
		const saida = (m.architecture && m.architecture.output_modalities) || ['text'];
		if (saida.indexOf('text') < 0 || saida.indexOf('image') >= 0) continue;
		const p = m.pricing || {};
		const entrada = Number(p.prompt) || 0;
		const resp = Number(p.completion) || 0;
		// preço por 1 milhão de tokens, em dólar
		const descricao = !entrada && !resp ? 'grátis' : `US$ ${(entrada * 1e6).toFixed(2)} / ${(resp * 1e6).toFixed(2)} por 1M tokens`;
		lista.push({ id, nome: String(m.name || id), descricao, criado: Number(m.created) || 0 });
	}
	lista.sort((a, b) => b.criado - a.criado || a.id.localeCompare(b.id));
	const saidaFinal = lista.map((m) => ({ id: m.id, nome: m.nome, descricao: m.descricao }));
	if (!saidaFinal.some((m) => m.id === 'openrouter/auto')) saidaFinal.unshift({ id: 'openrouter/auto', nome: 'Automático (o OpenRouter escolhe)', descricao: '' });
	return saidaFinal;
}

/**
 * ChatGPT "automático": o modelo mini mais recente que a chave pode usar (lista da
 * própria OpenAI, guardada por 24 h). Assim o padrão não envelhece. Sem lista: gpt-5-mini.
 */
function modeloOpenAIAutomatico(app) {
	const RESERVA = 'gpt-5-mini';
	try {
		const salvo = JSON.parse($app.store().get('openai_auto') || 'null');
		if (salvo && salvo.id && Date.now() - salvo.em < 24 * 3600000) return salvo.id;
	} catch (_) {}
	let id = RESERVA;
	try {
		const lista = modelosOpenAI(app); // já vem do mais novo para o mais antigo
		const semData = (m) => !/-\d{4}-\d{2}-\d{2}$|-\d{4}$/.test(m.id); // apelido, não versão datada
		const mini = lista.filter((m) => /mini/i.test(m.id) && !/nano/i.test(m.id) && semData(m));
		const qualquer = lista.filter((m) => !/nano/i.test(m.id) && semData(m));
		if (mini.length) id = mini[0].id;
		else if (qualquer.length) id = qualquer[0].id;
	} catch (_) {
		return RESERVA;
	}
	try {
		$app.store().set('openai_auto', JSON.stringify({ id: id, em: Date.now() }));
	} catch (_) {}
	return id;
}

/** Modelos de texto da OpenAI que a chave pode usar. */
function modelosOpenAI(app) {
	const chave = chaveDo(app, 'openai');
	if (!chave) throw new BadRequestError('Salve a chave da API da OpenAI primeiro.');
	let res;
	try {
		res = $http.send({ url: `${URL_OPENAI()}/models`, method: 'GET', headers: { authorization: `Bearer ${chave}` }, timeout: 30 });
	} catch (err) {
		throw new BadRequestError('Não consegui falar com a API da OpenAI (rede).');
	}
	const j = lerJson(res);
	if (res.statusCode === 401) throw new BadRequestError('Chave da API da OpenAI inválida.');
	if (res.statusCode >= 400) throw new BadRequestError(`API da OpenAI: ${(j.error && j.error.message) || 'HTTP ' + res.statusCode}`);
	const lista = [];
	for (const m of j.data || []) {
		const id = String(m.id || '');
		if (!/^(gpt-|o\d|chatgpt-)/i.test(id)) continue;
		if (/audio|realtime|tts|transcribe|image|search|embedding|moderation|instruct|codex|computer-use|deep-research/i.test(id)) continue;
		lista.push({ id: id, nome: id, criado: Number(m.created) || 0 });
	}
	lista.sort((a, b) => b.criado - a.criado || a.id.localeCompare(b.id));
	return lista.map((m) => ({ id: m.id, nome: m.nome, descricao: '' }));
}

/** Modelos do Gemini que a chave pode usar para gerar texto. */
function modelosGemini(app) {
	const chave = chaveDo(app, 'gemini');
	if (!chave) throw new BadRequestError('Salve a chave da API do Gemini primeiro.');
	const lista = [];
	let pagina = '';
	for (let i = 0; i < 5; i++) {
		let res;
		try {
			res = $http.send({
				url: `${URL_GEMINI()}/models?pageSize=200${pagina ? '&pageToken=' + encodeURIComponent(pagina) : ''}`,
				method: 'GET',
				headers: { 'x-goog-api-key': chave },
				timeout: 30
			});
		} catch (err) {
			throw new BadRequestError('Não consegui falar com a API do Gemini (rede).');
		}
		const j = lerJson(res);
		if (res.statusCode >= 400) throw new BadRequestError(res.statusCode === 400 || res.statusCode === 403 ? 'Chave da API do Gemini inválida.' : `API do Gemini: ${(j.error && j.error.message) || 'HTTP ' + res.statusCode}`);
		for (const m of j.models || []) {
			const id = String(m.name || '').replace(/^models\//, '');
			if (!/^gemini/i.test(id) || (m.supportedGenerationMethods || []).indexOf('generateContent') < 0) continue;
			if (/embedding|image|tts|audio|live|robotics|computer-use/i.test(id)) continue;
			lista.push({ id: id, nome: m.displayName || id, descricao: String(m.description || '').slice(0, 200) });
		}
		pagina = j.nextPageToken || '';
		if (!pagina) break;
	}
	return lista;
}

/** Texto falso para o modo demonstração (sem chamar a API). */
function textoDemo(d) {
	return [
		'✨ *{titulo}*',
		'',
		d.descricao_da_equipe ? `• ${d.descricao_da_equipe}` : '• Achado que vale a pena conferir',
		d.loja_oficial ? '• Direto da loja oficial' : '• Bem avaliado por quem comprou',
		'',
		`💰 *${d.tem.preco_de ? 'De ~{preco_de}~ por ' : ''}{preco}*${d.tem.parcelamento ? ' (ou {parcelamento})' : ''}`,
		d.tem.cupom ? '🎟️ Cupom: *{cupom}*' : '',
		'',
		'👉 {link}',
		'',
		'_Preço e estoque podem mudar a qualquer momento._'
	]
		.filter((l, i, a) => l || a[i - 1])
		.join('\n');
}

/**
 * Texto-base (com {campos}) para a oferta. Reaproveita o já gerado, a menos
 * que `novo` seja pedido. Conta no teto mensal só quando gera.
 */
/**
 * Garante o preço e o link no texto da IA, qualquer que seja o modelo: se a IA
 * esquecer {preco}, entra uma linha "💰 Por {preco}" logo antes do link.
 */
function garantirCampos(texto) {
	let t = String(texto || '');
	if (t.indexOf('{preco}') < 0 && t.indexOf('{preco_pix}') < 0) {
		const linha = '💰 Por *{preco}*';
		const i = t.indexOf('{link}');
		if (i < 0) t = `${t}\n\n${linha}`;
		else {
			const ini = t.lastIndexOf('\n', i) + 1; // começo da linha do link
			t = `${t.slice(0, ini)}${linha}\n\n${t.slice(ini)}`;
		}
	}
	if (t.indexOf('{link}') < 0) t = `${t}\n\n👉 {link}`;
	return t;
}

function textoPara(app, oferta, opcoes) {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(app);
	if (!cfg.getBool('ia_ativa')) throw new BadRequestError('Texto com IA está desligado em Configurações.');
	if (!(opcoes && opcoes.novo) && oferta.getString('texto_ia')) return { texto: garantirCampos(oferta.getString('texto_ia')), reaproveitado: true };

	const mes = mesAtual();
	const uso = cfg.getString('ia_mes') === mes ? cfg.getInt('ia_uso_mes') : 0;
	const limite = cfg.getInt('ia_limite_mes');
	if (limite > 0 && uso >= limite) throw new BadRequestError(`Limite de ${limite} textos com IA neste mês atingido (Configurações).`);

	const d = dadosDoProduto(oferta);
	let texto;
	const prov = provedor(cfg);
	if (require(`${__hooks}/lib/demo.js`).ativo() && !chaveDo(app, prov)) {
		texto = textoDemo(d);
	} else {
		const ex = exemplos(app);
		const prompt =
			`Informações do produto:\n${JSON.stringify(d, null, 2)}\n\n` +
			(ex.length ? `Exemplos do estilo do canal (só como referência de tom e estrutura, não copie):\n\n${ex.join('\n\n---\n\n')}\n\n` : '') +
			'Escreva um post novo para este produto.';
		texto = prov === 'gemini' ? chamarGemini(app, cfg, prompt) : prov === 'openai' ? chamarOpenAI(app, cfg, prompt) : prov === 'openrouter' ? chamarOpenRouter(app, cfg, prompt) : chamarClaude(app, cfg, prompt);
	}
	texto = garantirCampos(texto);

	const c = u.config(app);
	c.set('ia_mes', mes);
	c.set('ia_uso_mes', uso + 1);
	app.save(c);
	oferta.set('texto_ia', texto.slice(0, 4000));
	oferta.set('texto_ia_em', u.dataPB(new Date()));
	app.save(oferta);
	return { texto, reaproveitado: false };
}

/**
 * Pergunta genérica para o provedor escolhido (usada pelo agente). Devolve o texto.
 * Os erros são os mesmos da geração de posts (chave, crédito, modelo...).
 */
/** Pergunta livre ao provedor escolhido. `modelo` (opcional) troca o modelo só nesta chamada. */
function perguntar(app, sistema, prompt, modelo) {
	const cfg = require(`${__hooks}/lib/util.js`).config(app);
	const prov = provedor(cfg);
	const m = String(modelo || '').trim();
	if (prov === 'gemini') return chamarGemini(app, cfg, prompt, sistema, m);
	if (prov === 'openai') return chamarOpenAI(app, cfg, prompt, sistema, m);
	if (prov === 'openrouter') return chamarOpenRouter(app, cfg, prompt, sistema, m);
	return chamarClaude(app, cfg, prompt, sistema, m);
}

/** Igual a `perguntar`, mas lê a resposta como JSON (tolera ```json e texto em volta). */
function perguntarJson(app, sistema, prompt, modelo) {
	const txt = perguntar(app, sistema + '\nResponda APENAS com JSON válido, sem comentários nem texto fora do JSON.', prompt, modelo);
	const limpo = String(txt)
		.replace(/^\s*```(?:json)?/i, '')
		.replace(/```\s*$/, '')
		.trim();
	try {
		return JSON.parse(limpo);
	} catch (_) {}
	const ini = limpo.search(/[\[{]/);
	const fim = Math.max(limpo.lastIndexOf('}'), limpo.lastIndexOf(']'));
	if (ini >= 0 && fim > ini) {
		try {
			return JSON.parse(limpo.slice(ini, fim + 1));
		} catch (_) {}
	}
	throw new BadRequestError('A IA respondeu fora do formato esperado.');
}

/** Tem chave do provedor escolhido? (o agente funciona sem IA, só com regras) */
function temChave(app) {
	return !!chaveDo(app, provedor(require(`${__hooks}/lib/util.js`).config(app)));
}

module.exports = {
	perguntar,
	perguntarJson,
	temChave, disponivel, textoPara, garantirCampos, modelosGemini, modelosOpenAI, modelosOpenRouter, provedor, SISTEMA };
