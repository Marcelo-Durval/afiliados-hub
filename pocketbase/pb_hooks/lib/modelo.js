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
	'desconto',
	'cupom',
	'loja',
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
	return {
		titulo: String(o.titulo || '').trim(),
		descricao_curta: String(o.descricao_curta || '').trim(),
		preco: preco > 0 ? brl(preco) : '',
		preco_de: temDe ? brl(precoDe) : '',
		desconto: desconto > 0 && temDe ? Math.round(desconto) + '%' : '',
		cupom: String(o.cupom || '').trim(),
		loja: String(o.loja || '').trim(),
		comissao: Number(o.comissao_taxa || 0) > 0 ? Number(o.comissao_taxa).toFixed(1).replace('.', ',') + '%' : '',
		vendas: Number(o.vendas || 0) > 0 ? String(o.vendas) : '',
		avaliacao: Number(o.avaliacao || 0) > 0 ? Number(o.avaliacao).toFixed(1).replace('.', ',') : '',
		plataforma: NOME_PLATAFORMA[o.plataforma] || '',
		parcelamento: parcelamento(preco, o.parcelas, o.parcela_sem_juros),
		pagamento: parcelamento(preco, o.parcelas, o.parcela_sem_juros) || (preco > 0 ? brl(preco) + ' à vista' : ''),
		link: String(link || '')
	};
}

/** "10x de R$ 29,90 sem juros" (vazio sem parcelamento informado). */
function parcelamento(preco, parcelas, semJuros) {
	const n = Math.floor(Number(parcelas || 0));
	if (n < 2 || !(Number(preco) > 0)) return '';
	return `${n}x de ${brl(Math.ceil((Number(preco) / n) * 100) / 100)}${semJuros ? ' sem juros' : ''}`;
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
 * [[ a || b ]] usa a primeira alternativa completa (ex.: [[{parcelamento}||{preco} à vista]])
 * (ex.: "por {preco}[[ (ou *{parcelamento}*)]]"). Fora dos [[ ]], campo vazio
 * derruba a linha inteira (ex.: "🎟️ Cupom: {cupom}").
 */
function renderizar(texto, vars) {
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
		const r = preencher(semOpcionais, vars);
		if (!r.vazio && !(linha.trim() && !r.texto.trim())) saida.push(r.texto);
	}
	// junta linhas em branco repetidas (sobram quando somem linhas do meio)
	return saida
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** Sorteia uma das variações do modelo. */
function sortearVariacao(variacoes) {
	const lista = (Array.isArray(variacoes) ? variacoes : []).filter((v) => String(v || '').trim());
	if (!lista.length) return '*{titulo}*\n{preco}\n{link}';
	return lista[Math.floor(Math.random() * lista.length)];
}

/** Converte um Record de oferta num objeto simples para `variaveis`. */
function ofertaParaObjeto(rec) {
	return {
		titulo: rec.getString('titulo'),
		descricao_curta: rec.getString('descricao_curta'),
		preco: rec.getFloat('preco'),
		preco_de: rec.getFloat('preco_de'),
		desconto: rec.getFloat('desconto'),
		cupom: rec.getString('cupom'),
		loja: rec.getString('loja'),
		comissao_taxa: rec.getFloat('comissao_taxa'),
		vendas: rec.getInt('vendas'),
		avaliacao: rec.getFloat('avaliacao'),
		plataforma: rec.getString('plataforma'),
		parcelas: rec.getInt('parcelas'),
		parcela_sem_juros: rec.getBool('parcela_sem_juros')
	};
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

module.exports = { CAMPOS, variaveis, renderizar, sortearVariacao, ofertaParaObjeto, variacoesDe, brl };
