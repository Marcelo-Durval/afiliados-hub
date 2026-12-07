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
	'link'
];

const NOME_PLATAFORMA = { shopee: 'Shopee', amazon: 'Amazon', mercadolivre: 'Mercado Livre' };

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
		link: String(link || '')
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

function renderizar(texto, vars) {
	texto = semAVista(texto);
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
		parcela_formato: 'completo'
	};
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

module.exports = { condicoesFalhas, condicoesDe, sortearComIndice, CAMPOS, variaveis, renderizar, sortearVariacao, ofertaParaObjeto, variacoesDe, brl };
