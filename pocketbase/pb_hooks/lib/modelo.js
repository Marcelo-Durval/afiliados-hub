/// <reference path="../../pb_data/types.d.ts" />

/**
 * Modelos de post sem IA: troca {campos} pelos dados da oferta.
 *
 * Regra das linhas vazias: se uma linha usa um campo que está vazio (ex.: sem
 * cupom), a linha inteira some — assim "🎟️ Cupom: *{cupom}*" não aparece
 * quando não há cupom. Campos desconhecidos ficam como estão (o editor vê o
 * erro de digitação no preview).
 */

const CAMPOS = [
	'titulo',
	'descricao_curta',
	'preco',
	'preco_de',
	'preco_pix',
	'desconto',
	'cupom',
	'loja',
	'loja_oficial',
	'comissao',
	'vendas',
	'avaliacao',
	'plataforma',
	'parcelamento',
	'pagamento',
	'termina',
	'link'
];

const NOME_PLATAFORMA = { shopee: 'Shopee', amazon: 'Amazon', mercadolivre: 'Mercado Livre' };

/**
 * Quando a promoção acaba, em horário de Brasília (UTC-3), relativo a agora:
 * "termina hoje às 21:15", "termina amanhã às 10:00", "termina 20/12 às 23:59".
 * Vazio sem data de fim (ou já terminou).
 */
function terminaEm(fimIso, agora) {
	if (!fimIso) return '';
	const fim = new Date(String(fimIso).replace(' ', 'T'));
	const t = fim.getTime();
	const now = agora || Date.now();
	if (isNaN(t) || t <= now || fim.getUTCFullYear() >= 2900) return '';
	const BR = 3 * 3600000;
	const f = new Date(t - BR);
	const h = new Date(now - BR);
	const p = (n) => String(n).padStart(2, '0');
	const dia = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
	const dif = Math.round((dia(f) - dia(h)) / 86400000);
	const hora = `${p(f.getUTCHours())}:${p(f.getUTCMinutes())}`;
	if (dif === 0) return `termina hoje às ${hora}`;
	if (dif === 1) return `termina amanhã às ${hora}`;
	return `termina ${p(f.getUTCDate())}/${p(f.getUTCMonth() + 1)} às ${hora}`;
}

function brl(n) {
	const v = Number(n || 0);
	const partes = v.toFixed(2).split('.');
	return 'R$ ' + partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + partes[1];
}

/** Monta os valores dos campos a partir de um objeto simples da oferta. */
function variaveis(o, link) {
	const preco = Number(o.preco || 0);
	const precoDe = Number(o.preco_de || 0);
	const temDe = precoDe > preco && preco > 0;
	const desconto = Number(o.desconto || 0);
	// Pix: as lojas não informam pela API; vem do % configurado (Shopee dá desconto extra no Pix)
	const pix = Number(o.pix_pct || 0);
	const precoPix = pix > 0 && preco > 0 ? brl(Math.ceil(Math.round(preco * (100 - pix) * 100) / 100 - 1e-6) / 100) : '';
	const parc = parcelamento(preco, o.parcelas, o.parcela_sem_juros, o.parcela_formato);
	return {
		titulo: String(o.titulo || '').trim(),
		descricao_curta: String(o.descricao_curta || '').trim(),
		preco: preco > 0 ? brl(preco) : '',
		preco_de: temDe ? brl(precoDe) : '',
		preco_pix: precoPix,
		desconto: desconto > 0 && temDe ? Math.round(desconto) + '%' : '',
		cupom: String(o.cupom || '').trim(),
		loja: String(o.loja || '').trim(),
		// selo de credibilidade: "Loja oficial" só quando a loja é oficial (senão a linha some)
		loja_oficial: o.loja_oficial ? 'Loja oficial' : '',
		comissao: Number(o.comissao_taxa || 0) > 0 ? Number(o.comissao_taxa).toFixed(1).replace('.', ',') + '%' : '',
		vendas: Number(o.vendas || 0) > 0 ? String(o.vendas) : '',
		avaliacao: Number(o.avaliacao || 0) > 0 ? Number(o.avaliacao).toFixed(1).replace('.', ',') : '',
		plataforma: NOME_PLATAFORMA[o.plataforma] || '',
		parcelamento: parc,
		// {preco} é o preço normal da loja (o do cartão), não "à vista"
		pagamento: parc || (precoPix ? precoPix + ' no Pix' : preco > 0 ? brl(preco) : ''),
		// fim da promoção (oferta relâmpago): "termina hoje às 21:15"
		termina: terminaEm(o.oferta_fim),
		link: String(link || ''),
		// só para as condições [[se …]] (maiúsculas: {CAMPO} nunca é trocado no texto)
		PLATAFORMA: String(o.plataforma || ''),
		PRECO: preco,
		DESCONTO: desconto,
		AVALIACAO: Number(o.avaliacao || 0),
		VENDAS: Number(o.vendas || 0),
		CATEGORIA: String(o.categoria_nome || ''),
		CANAL: String(o.canal_nome || '')
	};
}

/**
 * Texto do parcelamento conforme o formato escolhido em Configurações:
 *   completo → "10x de R$ 29,90 sem juros" · curto → "10x R$ 29,90" · ate → "em até 10x sem juros"
 * Vazio sem parcelamento.
 */
function parcelamento(preco, parcelas, semJuros, formato) {
	const n = Math.floor(Number(parcelas || 0));
	if (n < 2 || !(Number(preco) > 0)) return '';
	const valor = brl(Math.ceil((Number(preco) / n) * 100) / 100);
	const juros = semJuros ? ' sem juros' : '';
	if (formato === 'curto') return `${n}x ${valor}`;
	if (formato === 'ate') return `em até ${n}x${juros}`;
	return `${n}x de ${valor}${juros}`;
}

/** Troca os {campos} de um trecho; diz se algum campo conhecido estava vazio. */
function preencher(trecho, vars) {
	let vazio = false;
	const texto = trecho.replace(/\{([a-z_]+)\}/g, (m, nome) => {
		if (!(nome in vars)) return m;
		if (!vars[nome]) vazio = true;
		return vars[nome];
	});
	return { texto, vazio };
}

/**
 * Regras: [[ trecho ]] é opcional — some só o trecho se um campo dele estiver vazio;
 * [[ a || b ]] usa a primeira alternativa completa (ex.: [[{preco_pix} no Pix||{preco}]])
 * (ex.: "por {preco}[[ (ou *{parcelamento}*)]]"). Fora dos [[ ]], campo vazio
 * derruba a linha inteira (ex.: "🎟️ Cupom: {cupom}").
 */
/**
 * "{preco} à vista" chama o preço da loja (o do cartão) de à vista. Troca na hora de montar:
 * com o % do Pix configurado sai "{preco_pix} no Pix"; sem ele, só "{preco}".
 * (A migração do Pix corrigiu os modelos antigos; isto cobre os criados depois e textos de IA.)
 */
const VISTA = /\{preco\}(\*?)\s*à vista/g;
function semAVista(texto) {
	const t = String(texto || '');
	if (!/\{preco\}\*?\s*à vista/.test(t)) return t;
	const alternativas = (alt) => (/\{preco\}\*?\s*à vista/.test(alt) ? alt.replace(VISTA, '{preco_pix} no Pix$1') + '||' + alt.replace(VISTA, '{preco}$1') : alt);
	return t
		.split(/(\[\[[\s\S]*?\]\])/)
		.map((parte) => (parte.startsWith('[[') && parte.endsWith(']]') ? '[[' + parte.slice(2, -2).split('||').map(alternativas).join('||') + ']]' : parte.replace(VISTA, '[[{preco_pix} no Pix||{preco}]]$1')))
		.join('');
}

// ---------------------------------------------------------------- nomes de campo escritos de outro jeito
/*
 * "{produto}", "{preço}", "{Preço antigo}", "{PREÇO DE}"… viram o campo certo
 * ({titulo}, {preco}, {preco_de}). Sem acento, minúsculo, espaço/hífen = "_".
 * O que não for reconhecido fica como está (o editor avisa).
 */
const APELIDOS = {
	produto: 'titulo',
	nome: 'titulo',
	nome_produto: 'titulo',
	nome_do_produto: 'titulo',
	titulo_produto: 'titulo',
	descricao: 'descricao_curta',
	preco_atual: 'preco',
	preco_por: 'preco',
	preco_promocional: 'preco',
	valor: 'preco',
	preco_antigo: 'preco_de',
	preco_anterior: 'preco_de',
	preco_original: 'preco_de',
	preco_normal: 'preco_de',
	de: 'preco_de',
	pix: 'preco_pix',
	preco_no_pix: 'preco_pix',
	off: 'desconto',
	porcentagem: 'desconto',
	desconto_percentual: 'desconto',
	codigo_cupom: 'cupom',
	cupom_desconto: 'cupom',
	vendedor: 'loja',
	nome_loja: 'loja',
	loja_nome: 'loja',
	parcelas: 'parcelamento',
	parcelado: 'parcelamento',
	nota: 'avaliacao',
	estrelas: 'avaliacao',
	vendidos: 'vendas',
	url: 'link',
	link_afiliado: 'link',
	link_produto: 'link',
	fim: 'termina',
	termino: 'termina',
	acaba: 'termina',
	loja_plataforma: 'plataforma'
};

function nomeDeCampo(bruto) {
	const n = String(bruto || '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim()
		.replace(/[\s-]+/g, '_');
	if (CAMPOS.indexOf(n) >= 0) return n;
	return APELIDOS[n] || '';
}

/** Troca {Nome Escrito De Outro Jeito} pelo campo certo. Só mexe no que reconhece. */
function normalizarCampos(texto) {
	return String(texto || '').replace(/\{([^{}\n]{1,40})\}/g, (m, bruto) => {
		if (/^[A-Z_]+$/.test(bruto)) return m; // {PRECO}: variável escondida das condições
		if (/^[a-z_]+$/.test(bruto) && CAMPOS.indexOf(bruto) >= 0) return m;
		const n = nomeDeCampo(bruto);
		return n ? '{' + n + '}' : m;
	});
}

/** Campos {…} que não existem (para avisar no editor). */
function camposDesconhecidos(texto) {
	const fora = [];
	String(texto || '').replace(/\{([^{}\n]{1,40})\}/g, (m, bruto) => {
		if (!nomeDeCampo(bruto) && fora.indexOf(m) < 0) fora.push(m);
		return m;
	});
	return fora;
}

// ---------------------------------------------------------------- condições [[se …: … | senão: …]]
/*
 * Trecho condicional, montado pela tela "Se… então" (ou à mão):
 *   [[se loja = Shopee e tem cupom: 🎟️ Loja com cupom {cupom}]]
 *   [[se desconto >= 50: 🔥 Metade do preço! | senão: Bom desconto]]
 * Condições (juntadas com "e", todas precisam valer):
 *   loja = / != Shopee | Amazon | "Mercado Livre"     oficial = sim | não
 *   tem / sem cupom | parcelamento | pix | relampago
 *   desconto, preco, avaliacao, vendas  >= <= > < = !=  número
 *   categoria, canal  = / !=  "Nome"
 * O texto escolhido segue a regra de sempre: campo vazio derruba só o trecho.
 */
const NOMES_LOJA = { shopee: 'shopee', amazon: 'amazon', mercadolivre: 'mercado livre', 'mercado livre': 'mercado livre', ml: 'mercado livre' };

function normal(s) {
	return String(s == null ? '' : s)
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim();
}

/** Número de "R$ 1.234,56", "40%", "4,8" ou número. */
function numero(v) {
	if (typeof v === 'number') return v;
	const s = String(v || '')
		.replace(/[^\d,.-]/g, '')
		.replace(/\.(?=\d{3}(\D|$))/g, '')
		.replace(',', '.');
	const n = parseFloat(s);
	return isFinite(n) ? n : 0;
}

/** Lê as condições do texto de um bloco. Devolve [{campo, op, valor}] ou null se algo não foi entendido. */
function lerCondicoes(txt) {
	const lista = [];
	const re = /^\s*(?:(tem|sem)\s+([a-z_]+)|([a-z_]+)\s*(!=|>=|<=|=|<|>)\s*("([^"]*)"|[^\s"]+))\s*(?:\be\b|$)/;
	let resto = String(txt || '').trim();
	while (resto) {
		const m = re.exec(resto);
		if (!m || !m[0]) return null;
		if (m[1]) lista.push({ campo: m[2], op: m[1], valor: '' });
		else lista.push({ campo: m[3], op: m[4], valor: m[6] != null ? m[6] : m[5] });
		resto = resto.slice(m[0].length).trim();
	}
	return lista.length ? lista : null;
}

function valeCondicao(c, vars) {
	const v = vars || {};
	const presente = {
		cupom: !!v.cupom,
		parcelamento: !!v.parcelamento,
		pix: !!v.preco_pix,
		oficial: !!v.loja_oficial,
		// oferta relâmpago = tem hora para acabar (a Shopee informa o fim da promoção)
		relampago: !!v.termina
	};
	if (c.op === 'tem' || c.op === 'sem') {
		if (!(c.campo in presente)) return false;
		return c.op === 'tem' ? presente[c.campo] : !presente[c.campo];
	}
	const cmpTexto = (atual) => {
		const ig = normal(atual) === normal(c.valor);
		return c.op === '=' ? ig : c.op === '!=' ? !ig : false;
	};
	if (c.campo === 'loja') {
		const atual = NOMES_LOJA[normal(v.PLATAFORMA || v.plataforma)] || normal(v.plataforma);
		const quer = NOMES_LOJA[normal(c.valor)] || normal(c.valor);
		return c.op === '=' ? atual === quer : c.op === '!=' ? atual !== quer : false;
	}
	if (c.campo === 'oficial') {
		const sim = ['sim', 's', 'true', '1'].indexOf(normal(c.valor)) >= 0;
		const ig = presente.oficial === sim;
		return c.op === '=' ? ig : c.op === '!=' ? !ig : false;
	}
	if (c.campo === 'categoria') return cmpTexto(v.CATEGORIA);
	if (c.campo === 'canal') return cmpTexto(v.CANAL);
	const nums = {
		desconto: 'DESCONTO' in v ? v.DESCONTO : numero(v.desconto),
		preco: 'PRECO' in v ? v.PRECO : numero(v.preco),
		avaliacao: 'AVALIACAO' in v ? v.AVALIACAO : numero(v.avaliacao),
		vendas: 'VENDAS' in v ? v.VENDAS : numero(v.vendas)
	};
	if (!(c.campo in nums)) return false;
	const a = Number(nums[c.campo]) || 0;
	const b = numero(c.valor);
	switch (c.op) {
		case '>=':
			return a >= b;
		case '<=':
			return a <= b;
		case '>':
			return a > b;
		case '<':
			return a < b;
		case '=':
			return a === b;
		case '!=':
			return a !== b;
	}
	return false;
}

/** Separa "[[se COND: A | senão: B]]" (sem os colchetes) em partes. null = não é um bloco "se". */
function lerBlocoSe(dentro) {
	const m = /^\s*se\s+([\s\S]*?):\s?([\s\S]*)$/i.exec(dentro);
	if (!m) return null;
	// o ":" das condições é o primeiro fora de aspas
	let cond = '';
	let resto = '';
	let aspas = false;
	const corpo = dentro.replace(/^\s*se\s+/i, '');
	for (let i = 0; i < corpo.length; i++) {
		const ch = corpo[i];
		if (ch === '"') aspas = !aspas;
		if (ch === ':' && !aspas) {
			cond = corpo.slice(0, i);
			resto = corpo.slice(i + 1).replace(/^ /, '');
			break;
		}
	}
	if (!cond) return null;
	const k = resto.search(/\s*\|\s*sen[aã]o:\s?/i);
	const entao = k >= 0 ? resto.slice(0, k) : resto;
	const senao = k >= 0 ? resto.slice(k).replace(/^\s*\|\s*sen[aã]o:\s?/i, '') : '';
	return { condicoes: lerCondicoes(cond), textoCond: cond.trim(), entao: entao, senao: senao };
}

/** Acha os blocos [[se …]] (aceita [[ ]] dentro deles e várias linhas). */
function blocosSe(texto) {
	const out = [];
	const t = String(texto || '');
	let i = 0;
	while ((i = t.indexOf('[[', i)) >= 0) {
		if (!/^\[\[\s*se\s/i.test(t.slice(i, i + 8))) {
			i += 2;
			continue;
		}
		let nivel = 0;
		let j = i;
		for (; j < t.length - 1; j++) {
			if (t[j] === '[' && t[j + 1] === '[') {
				nivel++;
				j++;
			} else if (t[j] === ']' && t[j + 1] === ']') {
				nivel--;
				j++;
				if (nivel === 0) break;
			}
		}
		if (nivel !== 0) break; // sem fechamento: fica como está
		const dentro = t.slice(i + 2, j - 1);
		out.push({ inicio: i, fim: j + 1, dentro: dentro, bloco: lerBlocoSe(dentro) });
		i = j + 1;
	}
	return out;
}

/** Troca cada [[se …]] pelo texto que vale; cada linha dele vira um trecho opcional. */
function aplicarCondicoes(texto, vars) {
	const blocos = blocosSe(texto);
	if (!blocos.length) return String(texto || '');
	let saida = '';
	let pos = 0;
	for (const b of blocos) {
		saida += texto.slice(pos, b.inicio);
		pos = b.fim;
		// "[[]]" = trecho vazio: a linha que ficar só com ele some (sem deixar linha em branco)
		if (!b.bloco || !b.bloco.condicoes) {
			saida += '[[]]'; // condição que não deu para entender: some
			continue;
		}
		const vale = b.bloco.condicoes.every((c) => valeCondicao(c, vars));
		const escolhido = vale ? b.bloco.entao : b.bloco.senao;
		if (!escolhido.trim()) {
			saida += '[[]]';
			continue;
		}
		saida += escolhido
			.split('\n')
			.map((l) => (l.trim() ? (/\{[a-z_]+\}/.test(l) && l.indexOf('[[') < 0 ? '[[' + l + ']]' : l) : l))
			.join('\n');
	}
	return saida + texto.slice(pos);
}

function renderizar(texto, vars) {
	texto = aplicarCondicoes(semAVista(normalizarCampos(texto)), vars);
	const linhas = String(texto || '').split('\n');
	const saida = [];
	for (const linha of linhas) {
		const semOpcionais = linha.replace(/\[\[([\s\S]*?)\]\]/g, (m, dentro) => {
			// [[a||b]]: usa a primeira alternativa com todos os campos preenchidos
			for (const alt of String(dentro).split('||')) {
				const r = preencher(alt, vars);
				if (!r.vazio) return r.texto;
			}
			return '';
		});
		let r = preencher(semOpcionais, vars);
		// linha de preço não some por causa de um detalhe vazio entre parênteses:
		// "Por {preco} ({desconto} OFF)" sem desconto vira "Por R$ 44,90"
		if (r.vazio && vars.preco && /\{(preco|preco_pix|pagamento)\}/.test(semOpcionais)) {
			const semParenteses = semOpcionais.replace(/\s*\([^()]*\{[a-z_]+\}[^()]*\)/g, (grupo) => (preencher(grupo, vars).vazio ? '' : grupo));
			const r2 = preencher(semParenteses, vars);
			if (!r2.vazio) r = r2;
		}
		if (!r.vazio && !(linha.trim() && !r.texto.trim())) saida.push(r.texto);
	}
	// o modelo fala de preço, mas ele sumiu do texto (linha caiu): recoloca antes do link
	const pediuPreco = /\{(preco|preco_pix|pagamento)\}/.test(String(texto || ''));
	if (pediuPreco && vars.preco && !saida.some((l) => l.indexOf(vars.preco) >= 0 || (vars.preco_pix && l.indexOf(vars.preco_pix) >= 0))) {
		const linhaPreco = `💰 Por *${vars.preco}*`;
		const iLink = vars.link ? saida.findIndex((l) => l.indexOf(vars.link) >= 0) : -1;
		if (iLink >= 0) saida.splice(iLink, 0, linhaPreco, '');
		else saida.push('', linhaPreco);
	}
	// junta linhas em branco repetidas (sobram quando somem linhas do meio)
	return saida
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/**
 * Condições de um modelo (o que o texto promete) que a oferta NÃO cumpre.
 * Lista vazia = o modelo pode ser usado. o = Record de oferta.
 */
function condicoesFalhas(cond, o) {
	const c = cond || {};
	const f = [];
	if (c.queda && !(o.getFloat('queda_pct') > 0 || (o.getFloat('preco_anterior') > 0 && o.getFloat('preco') <= o.getFloat('menor_preco_30d')))) {
		f.push('o preço não caiu');
	}
	if (c.vendas_min && o.getFloat('vendas') < Number(c.vendas_min)) f.push(`menos de ${c.vendas_min} vendas`);
	if (c.avaliacao_min && o.getFloat('avaliacao') < Number(c.avaliacao_min)) f.push(`avaliação abaixo de ${String(c.avaliacao_min).replace('.', ',')}`);
	if (c.desconto_min && o.getFloat('desconto') < Number(c.desconto_min)) f.push(`desconto abaixo de ${c.desconto_min}%`);
	if (c.loja_oficial && !o.getBool('loja_oficial')) f.push('não é loja oficial');
	if (c.cupom && !o.getString('cupom').trim()) f.push('sem cupom');
	if (c.parcelamento && o.getInt('parcelas') < 2) f.push('sem parcelamento');
	return f;
}

function condicoesDe(rec) {
	try {
		const v = JSON.parse(rec.getString('condicoes') || '{}');
		return v && typeof v === 'object' ? v : {};
	} catch (_) {
		return {};
	}
}

/** Sorteia uma variação e diz qual foi (índice), para medir o resultado de cada uma. */
function sortearComIndice(variacoes) {
	const lista = (Array.isArray(variacoes) ? variacoes : []).map((v) => String(v || '')).filter((v) => v.trim());
	if (!lista.length) return { texto: '*{titulo}*\n{preco}\n{link}', indice: 0 };
	const i = Math.floor(Math.random() * lista.length);
	return { texto: lista[i], indice: i };
}

/** Sorteia uma das variações do modelo. */
function sortearVariacao(variacoes) {
	const lista = (Array.isArray(variacoes) ? variacoes : []).filter((v) => String(v || '').trim());
	if (!lista.length) return '*{titulo}*\n{preco}\n{link}';
	return lista[Math.floor(Math.random() * lista.length)];
}

/** Converte um Record de oferta num objeto simples para `variaveis`. */
function ofertaParaObjeto(rec) {
	const o = {
		titulo: rec.getString('titulo'),
		descricao_curta: rec.getString('descricao_curta'),
		preco: rec.getFloat('preco'),
		preco_de: rec.getFloat('preco_de'),
		desconto: rec.getFloat('desconto'),
		cupom: rec.getString('cupom'),
		loja: rec.getString('loja'),
		loja_oficial: rec.getBool('loja_oficial'),
		comissao_taxa: rec.getFloat('comissao_taxa'),
		vendas: rec.getInt('vendas'),
		avaliacao: rec.getFloat('avaliacao'),
		plataforma: rec.getString('plataforma'),
		parcelas: rec.getInt('parcelas'),
		parcela_sem_juros: rec.getBool('parcela_sem_juros'),
		parcela_formato: 'completo',
		oferta_fim: rec.getString('oferta_fim')
	};
	// categoria (para as condições [[se categoria = …]])
	try {
		const cid = rec.getString('categoria');
		if (cid) o.categoria_nome = $app.findRecordById('categorias', cid).getString('nome');
	} catch (_) {}
	// parcelamento automático (Configurações): vale quando a oferta não tem parcelas informadas
	try {
		const cfg = require(`${__hooks}/lib/util.js`).config($app);
		o.parcela_formato = cfg.getString('parcela_formato') || 'completo';
		if (require(`${__hooks}/lib/plataformas/index.js`).tem(o.plataforma, 'pix')) o.pix_pct = cfg.getFloat('shopee_pix_desconto');
		if (o.parcelas < 2 && cfg.getBool('parcelas_auto') && o.preco > 0) {
			const max = cfg.getInt('parcelas_max') || 12;
			const min = cfg.getFloat('parcela_minima');
			const n = min > 0 ? Math.min(max, Math.floor(o.preco / min)) : max;
			if (n >= 2) {
				o.parcelas = n;
				o.parcela_sem_juros = cfg.getBool('parcelas_sem_juros');
			}
		}
	} catch (_) {}
	return o;
}

/** Lê as variações (campo json) de um Record de modelo. */
function variacoesDe(rec) {
	try {
		const v = JSON.parse(rec.getString('variacoes') || '[]');
		return Array.isArray(v) ? v : [];
	} catch (_) {
		return [];
	}
}

module.exports = {
	normalizarCampos,
	camposDesconhecidos,
	terminaEm, lerBlocoSe, blocosSe, lerCondicoes, valeCondicao, aplicarCondicoes, condicoesFalhas, condicoesDe, sortearComIndice, CAMPOS, variaveis, renderizar, sortearVariacao, ofertaParaObjeto, variacoesDe, brl };
