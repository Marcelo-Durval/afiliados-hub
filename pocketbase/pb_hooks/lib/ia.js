/// <reference path="../../pb_data/types.d.ts" />

/**
 * Texto do post com IA (Claude, API de Mensagens via HTTP — o runtime dos hooks
 * do PocketBase não é Node, então o SDK oficial não roda aqui).
 *
 * A IA escreve com os campos {titulo} {preco} {preco_de} {cupom} {parcelamento}
 * {link}… no lugar dos valores: preço, cupom e link são sempre preenchidos pelo
 * sistema, então a IA não tem como inventar um preço ou trocar o link.
 * O texto fica guardado na oferta (reaproveitado em todos os canais) e há um
 * teto mensal de gerações. Só é usado no agendamento manual.
 */

const URL_API = () => $os.getenv('IA_API_URL') || 'https://api.anthropic.com/v1/messages';

const SISTEMA = [
	'Você escreve posts curtos de ofertas para canais de WhatsApp de achadinhos, em português do Brasil.',
	'Regras obrigatórias:',
	'- Use EXATAMENTE estes campos no lugar dos valores, sem escrever números de preço: {titulo}, {preco}, {preco_de}, {desconto}, {cupom}, {parcelamento}, {link}. O sistema troca os campos pelos valores reais.',
	'- Inclua {link} uma vez, numa linha própria perto do fim.',
	'- Só use {preco_de}, {desconto}, {cupom} ou {parcelamento} se o dado existir nas informações do produto (o campo "tem" indica).',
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
	return require(`${__hooks}/lib/demo.js`).ativo() || !!u.segredo(app, 'ia_key');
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
			parcelamento: !!vars.parcelamento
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

function chamarClaude(app, cfg, prompt) {
	const u = require(`${__hooks}/lib/util.js`);
	const chave = u.segredo(app, 'ia_key');
	if (!chave) throw new BadRequestError('Informe a chave da API do Claude em Configurações → Texto com IA.');
	const modeloId = cfg.getString('ia_modelo') || 'claude-opus-5-5';
	const corpo = {
		model: modeloId,
		max_tokens: 4000,
		output_config: { effort: 'low' }, // texto curto: pouco raciocínio, resposta rápida
		system: SISTEMA + (cfg.getString('ia_tom') ? `\nTom de voz pedido pelo afiliado: ${cfg.getString('ia_tom')}` : ''),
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
function textoPara(app, oferta, opcoes) {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(app);
	if (!cfg.getBool('ia_ativa')) throw new BadRequestError('Texto com IA está desligado em Configurações.');
	if (!(opcoes && opcoes.novo) && oferta.getString('texto_ia')) return { texto: oferta.getString('texto_ia'), reaproveitado: true };

	const mes = mesAtual();
	const uso = cfg.getString('ia_mes') === mes ? cfg.getInt('ia_uso_mes') : 0;
	const limite = cfg.getInt('ia_limite_mes');
	if (limite > 0 && uso >= limite) throw new BadRequestError(`Limite de ${limite} textos com IA neste mês atingido (Configurações).`);

	const d = dadosDoProduto(oferta);
	let texto;
	if (require(`${__hooks}/lib/demo.js`).ativo() && !u.segredo(app, 'ia_key')) {
		texto = textoDemo(d);
	} else {
		const ex = exemplos(app);
		const prompt =
			`Informações do produto:\n${JSON.stringify(d, null, 2)}\n\n` +
			(ex.length ? `Exemplos do estilo do canal (só como referência de tom e estrutura, não copie):\n\n${ex.join('\n\n---\n\n')}\n\n` : '') +
			'Escreva um post novo para este produto.';
		texto = chamarClaude(app, cfg, prompt);
	}
	if (texto.indexOf('{link}') < 0) texto = `${texto}\n\n👉 {link}`;

	const c = u.config(app);
	c.set('ia_mes', mes);
	c.set('ia_uso_mes', uso + 1);
	app.save(c);
	oferta.set('texto_ia', texto.slice(0, 4000));
	oferta.set('texto_ia_em', u.dataPB(new Date()));
	app.save(oferta);
	return { texto, reaproveitado: false };
}

module.exports = { disponivel, textoPara, SISTEMA };
