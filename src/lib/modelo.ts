/**
 * Cópia (para prévia no navegador) da regra de pb_hooks/lib/modelo.js:
 * troca {campos}; linha com campo vazio some. O texto que vai para o
 * WhatsApp é sempre montado pelo servidor.
 */
export const CAMPOS: { nome: string; descricao: string }[] = [
	{ nome: 'titulo', descricao: 'Nome do produto' },
	{ nome: 'descricao_curta', descricao: 'Descrição curta (você escreve)' },
	{ nome: 'preco', descricao: 'Preço atual (o normal da loja, do cartão)' },
	{ nome: 'preco_pix', descricao: 'Preço no Pix (se configurado o desconto do Pix)' },
	{ nome: 'preco_de', descricao: 'Preço antes do desconto' },
	{ nome: 'desconto', descricao: 'Desconto em %' },
	{ nome: 'cupom', descricao: 'Cupom (se houver)' },
	{ nome: 'loja', descricao: 'Nome da loja' },
	{
		nome: 'loja_oficial',
		descricao: '“Loja oficial” quando a loja é oficial (senão a linha some)'
	},
	{ nome: 'plataforma', descricao: 'Shopee, Amazon…' },
	{ nome: 'vendas', descricao: 'Quantidade vendida' },
	{ nome: 'avaliacao', descricao: 'Nota (ex.: 4,8)' },
	{ nome: 'parcelamento', descricao: 'Ex.: 10x de R$ 29,90 sem juros (se informado)' },
	{ nome: 'pagamento', descricao: 'Parcelamento; sem ele, o preço no Pix ou o preço' },
	{
		nome: 'termina',
		descricao: 'Fim da oferta relâmpago: “termina hoje às 21:15” (some se não tiver fim)'
	},
	{ nome: 'link', descricao: 'Link com rastreio de cliques' }
];

export const EXEMPLO: Record<string, string> = {
	titulo: 'Fone Bluetooth TWS com Case Carregador',
	descricao_curta: 'Bateria de 30h e som potente',
	preco: 'R$ 59,90',
	preco_de: 'R$ 99,90',
	preco_pix: 'R$ 56,91',
	desconto: '40%',
	cupom: '',
	loja: 'Loja Som',
	loja_oficial: 'Loja oficial',
	plataforma: 'Shopee',
	vendas: '1520',
	avaliacao: '4,8',
	parcelamento: '10x de R$ 5,99 sem juros',
	pagamento: '10x de R$ 5,99 sem juros',
	termina: '',
	link: 'https://seu.link/r/AbC123x'
};

function preencher(trecho: string, vars: Record<string, any>) {
	let vazio = false;
	const texto = trecho.replace(/\{([a-z_]+)\}/g, (m, nome) => {
		if (!(nome in vars)) return m;
		if (!vars[nome]) vazio = true;
		return vars[nome];
	});
	return { texto, vazio };
}

/** [[ trecho ]] opcional some sozinho ([[a||b]] = alternativas); fora dele, campo vazio derruba a linha. */
/** "{preco} à vista" → "{preco_pix} no Pix" (com Pix configurado) ou só "{preco}" — igual ao servidor. */
const VISTA = /\{preco\}(\*?)\s*à vista/g;
function semAVista(texto: string): string {
	const t = String(texto || '');
	if (!/\{preco\}\*?\s*à vista/.test(t)) return t;
	const alternativas = (alt: string) =>
		/\{preco\}\*?\s*à vista/.test(alt)
			? alt.replace(VISTA, '{preco_pix} no Pix$1') + '||' + alt.replace(VISTA, '{preco}$1')
			: alt;
	return t
		.split(/(\[\[[\s\S]*?\]\])/)
		.map((parte) =>
			parte.startsWith('[[') && parte.endsWith(']]')
				? '[[' + parte.slice(2, -2).split('||').map(alternativas).join('||') + ']]'
				: parte.replace(VISTA, '[[{preco_pix} no Pix||{preco}]]$1')
		)
		.join('');
}

// ---------------------------------------------------------------- nomes de campo escritos de outro jeito
// Cópia de pb_hooks/lib/modelo.js: "{produto}", "{preço}", "{Preço antigo}" viram o campo certo.
const APELIDOS: Record<string, string> = {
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
const NOMES_CAMPOS = new Set(CAMPOS.map((c) => c.nome));

/** Nome certo do campo ('' se não existir). */
export function nomeDeCampo(bruto: string): string {
	const n = String(bruto || '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim()
		.replace(/[\s-]+/g, '_');
	if (NOMES_CAMPOS.has(n)) return n;
	return APELIDOS[n] || '';
}

export function normalizarCampos(texto: string): string {
	return String(texto || '').replace(/\{([^{}\n]{1,40})\}/g, (m, bruto: string) => {
		if (/^[A-Z_]+$/.test(bruto)) return m;
		if (/^[a-z_]+$/.test(bruto) && NOMES_CAMPOS.has(bruto)) return m;
		const n = nomeDeCampo(bruto);
		return n ? '{' + n + '}' : m;
	});
}

/** {campos} do texto: os escritos de outro jeito (com o nome certo) e os que não existem. */
export function revisarCampos(texto: string): {
	trocados: [string, string][];
	desconhecidos: string[];
} {
	const trocados: [string, string][] = [];
	const desconhecidos: string[] = [];
	String(texto || '').replace(/\{([^{}\n]{1,40})\}/g, (m, bruto: string) => {
		if (/^[A-Z_]+$/.test(bruto) || NOMES_CAMPOS.has(bruto)) return m;
		const n = nomeDeCampo(bruto);
		if (n) {
			if (!trocados.some(([a]) => a === m)) trocados.push([m, `{${n}}`]);
		} else if (!desconhecidos.includes(m)) desconhecidos.push(m);
		return m;
	});
	return { trocados, desconhecidos };
}

// ---------------------------------------------------------------- condições [[se …: … | senão: …]]
// Cópia da regra de pb_hooks/lib/modelo.js (o servidor é quem monta o texto enviado).

export type Condicao = { campo: string; op: string; valor: string };
export type BlocoSe = {
	condicoes: Condicao[] | null;
	textoCond: string;
	entao: string;
	senao: string;
};

/** O que a tela "Se… então" oferece. tipo: lista (valores fixos), presenca (tem/sem), numero, nome (texto livre). */
export const CAMPOS_COND: {
	campo: string;
	rotulo: string;
	tipo: 'lista' | 'presenca' | 'numero' | 'nome' | 'simnao';
	valores?: string[];
	sufixo?: string;
}[] = [
	{ campo: 'loja', rotulo: 'Loja', tipo: 'lista', valores: ['Shopee', 'Amazon', 'Mercado Livre'] },
	{ campo: 'cupom', rotulo: 'Cupom', tipo: 'presenca' },
	{ campo: 'relampago', rotulo: 'Oferta relâmpago', tipo: 'presenca' },
	{ campo: 'oficial', rotulo: 'Loja oficial', tipo: 'simnao' },
	{ campo: 'desconto', rotulo: 'Desconto', tipo: 'numero', sufixo: '%' },
	{ campo: 'preco', rotulo: 'Preço', tipo: 'numero', sufixo: 'R$' },
	{ campo: 'parcelamento', rotulo: 'Parcelamento', tipo: 'presenca' },
	{ campo: 'pix', rotulo: 'Preço no Pix', tipo: 'presenca' },
	{ campo: 'avaliacao', rotulo: 'Avaliação', tipo: 'numero' },
	{ campo: 'vendas', rotulo: 'Vendas', tipo: 'numero' },
	{ campo: 'categoria', rotulo: 'Categoria', tipo: 'nome' },
	{ campo: 'canal', rotulo: 'Canal', tipo: 'nome' }
];

const NOMES_LOJA: Record<string, string> = {
	shopee: 'shopee',
	amazon: 'amazon',
	mercadolivre: 'mercado livre',
	'mercado livre': 'mercado livre',
	ml: 'mercado livre'
};

function normal(s: unknown): string {
	return String(s ?? '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim();
}

function numero(v: unknown): number {
	if (typeof v === 'number') return v;
	const n = parseFloat(
		String(v || '')
			.replace(/[^\d,.-]/g, '')
			.replace(/\.(?=\d{3}(\D|$))/g, '')
			.replace(',', '.')
	);
	return isFinite(n) ? n : 0;
}

export function lerCondicoes(txt: string): Condicao[] | null {
	const lista: Condicao[] = [];
	const re =
		/^\s*(?:(tem|sem)\s+([a-z_]+)|([a-z_]+)\s*(!=|>=|<=|=|<|>)\s*("([^"]*)"|[^\s"]+))\s*(?:\be\b|$)/;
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

export function valeCondicao(c: Condicao, v: Record<string, any>): boolean {
	const presente: Record<string, boolean> = {
		cupom: !!v.cupom,
		parcelamento: !!v.parcelamento,
		pix: !!v.preco_pix,
		oficial: !!v.loja_oficial,
		relampago: !!v.termina
	};
	if (c.op === 'tem' || c.op === 'sem') {
		if (!(c.campo in presente)) return false;
		return c.op === 'tem' ? presente[c.campo] : !presente[c.campo];
	}
	const cmpTexto = (atual: unknown) => {
		const ig = normal(atual) === normal(c.valor);
		return c.op === '=' ? ig : c.op === '!=' ? !ig : false;
	};
	if (c.campo === 'loja') {
		const atual = NOMES_LOJA[normal(v.PLATAFORMA || v.plataforma)] || normal(v.plataforma);
		const quer = NOMES_LOJA[normal(c.valor)] || normal(c.valor);
		return c.op === '=' ? atual === quer : c.op === '!=' ? atual !== quer : false;
	}
	if (c.campo === 'oficial') {
		const ig = presente.oficial === ['sim', 's', 'true', '1'].includes(normal(c.valor));
		return c.op === '=' ? ig : c.op === '!=' ? !ig : false;
	}
	if (c.campo === 'categoria') return cmpTexto(v.CATEGORIA);
	if (c.campo === 'canal') return cmpTexto(v.CANAL);
	const nums: Record<string, number> = {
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

export function lerBlocoSe(dentro: string): BlocoSe | null {
	if (!/^\s*se\s/i.test(dentro)) return null;
	const corpo = dentro.replace(/^\s*se\s+/i, '');
	let cond = '';
	let resto = '';
	let aspas = false;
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
	return { condicoes: lerCondicoes(cond), textoCond: cond.trim(), entao, senao };
}

/** Blocos [[se …]] do texto, com a posição (aceita [[ ]] dentro e várias linhas). */
export function blocosSe(
	texto: string
): { inicio: number; fim: number; dentro: string; bloco: BlocoSe | null }[] {
	const out: { inicio: number; fim: number; dentro: string; bloco: BlocoSe | null }[] = [];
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
		if (nivel !== 0) break;
		const dentro = t.slice(i + 2, j - 1);
		out.push({ inicio: i, fim: j + 1, dentro, bloco: lerBlocoSe(dentro) });
		i = j + 1;
	}
	return out;
}

function aplicarCondicoes(texto: string, vars: Record<string, any>): string {
	const blocos = blocosSe(texto);
	if (!blocos.length) return String(texto || '');
	let saida = '';
	let pos = 0;
	for (const b of blocos) {
		saida += texto.slice(pos, b.inicio);
		pos = b.fim;
		if (!b.bloco || !b.bloco.condicoes) {
			saida += '[[]]';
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
			.map((l) => (l.trim() && /\{[a-z_]+\}/.test(l) && !l.includes('[[') ? '[[' + l + ']]' : l))
			.join('\n');
	}
	return saida + texto.slice(pos);
}

/** Monta o texto de um bloco a partir da tela "Se… então". */
export function montarBlocoSe(conds: Condicao[], entao: string, senao = ''): string {
	const partes = conds.map((c) => {
		if (c.op === 'tem' || c.op === 'sem') return `${c.op} ${c.campo}`;
		const v = String(c.valor ?? '').trim();
		const valor = /^[\d.,]+$/.test(v) || /^[A-Za-zÀ-ú]+$/.test(v) ? v : `"${v.replace(/"/g, '')}"`;
		return `${c.campo} ${c.op} ${valor}`;
	});
	const fim = senao.trim() ? ` | senão: ${senao.trim()}` : '';
	return `[[se ${partes.join(' e ')}: ${entao.trim()}${fim}]]`;
}

/** Frase da condição para os cartões da tela ("Loja é Shopee e tem cupom"). */
export function descreverCondicoes(conds: Condicao[] | null): string {
	if (!conds) return 'condição não reconhecida';
	const OPS: Record<string, string> = {
		'=': 'é',
		'!=': 'não é',
		'>=': '≥',
		'<=': '≤',
		'>': '>',
		'<': '<'
	};
	return conds
		.map((c) => {
			const def = CAMPOS_COND.find((d) => d.campo === c.campo);
			const nome = def?.rotulo || c.campo;
			if (c.campo === 'relampago')
				return c.op === 'tem' ? 'é oferta relâmpago' : 'não é oferta relâmpago';
			if (c.op === 'tem' || c.op === 'sem') return `${c.op} ${nome.toLowerCase()}`;
			if (def?.tipo === 'simnao')
				return normal(c.valor) === 'sim' ? 'é loja oficial' : 'não é loja oficial';
			const suf = def?.sufixo === '%' ? '%' : '';
			const pre = def?.sufixo === 'R$' ? 'R$ ' : '';
			return `${nome} ${OPS[c.op] || c.op} ${pre}${c.valor}${suf}`;
		})
		.join(' e ');
}

/** Ofertas de exemplo para a prévia ("Ver como"). */
export const EXEMPLOS: { id: string; rotulo: string; vars: Record<string, any> }[] = [
	{ id: 'shopee', rotulo: 'Shopee com cupom', vars: { ...EXEMPLO, cupom: 'FRETE10' } },
	{ id: 'shopee-sem', rotulo: 'Shopee sem cupom', vars: { ...EXEMPLO } },
	{
		id: 'relampago',
		rotulo: 'Shopee relâmpago',
		vars: { ...EXEMPLO, termina: 'termina hoje às 21:15' }
	},
	{
		id: 'amazon',
		rotulo: 'Amazon',
		vars: {
			...EXEMPLO,
			plataforma: 'Amazon',
			loja: 'Amazon.com.br',
			preco_pix: '',
			vendas: '',
			parcelamento: '',
			pagamento: 'R$ 59,90'
		}
	},
	{
		id: 'ml',
		rotulo: 'Mercado Livre',
		vars: {
			...EXEMPLO,
			plataforma: 'Mercado Livre',
			loja_oficial: '',
			preco_pix: '',
			desconto: '15%',
			preco_de: 'R$ 69,90'
		}
	}
];

export function renderizar(texto: string, vars: Record<string, any>): string {
	texto = aplicarCondicoes(semAVista(normalizarCampos(texto)), vars);
	const saida: string[] = [];
	for (const linha of String(texto || '').split('\n')) {
		const sem = linha.replace(/\[\[([\s\S]*?)\]\]/g, (_, dentro) => {
			// [[a||b]]: usa a primeira alternativa com todos os campos preenchidos
			for (const alt of String(dentro).split('||')) {
				const r = preencher(alt, vars);
				if (!r.vazio) return r.texto;
			}
			return '';
		});
		let r = preencher(sem, vars);
		// linha de preço não some por causa de um detalhe vazio entre parênteses (igual ao servidor)
		if (r.vazio && vars.preco && /\{(preco|preco_pix|pagamento)\}/.test(sem)) {
			const semParenteses = sem.replace(/\s*\([^()]*\{[a-z_]+\}[^()]*\)/g, (grupo) =>
				preencher(grupo, vars).vazio ? '' : grupo
			);
			const r2 = preencher(semParenteses, vars);
			if (!r2.vazio) r = r2;
		}
		if (!r.vazio && !(linha.trim() && !r.texto.trim())) saida.push(r.texto);
	}
	// o modelo fala de preço, mas ele sumiu do texto: recoloca antes do link (igual ao servidor)
	const pediuPreco = /\{(preco|preco_pix|pagamento)\}/.test(String(texto || ''));
	if (
		pediuPreco &&
		vars.preco &&
		!saida.some((l) => l.includes(vars.preco) || (!!vars.preco_pix && l.includes(vars.preco_pix)))
	) {
		const linhaPreco = `💰 Por *${vars.preco}*`;
		const iLink = vars.link ? saida.findIndex((l) => l.includes(vars.link)) : -1;
		if (iLink >= 0) saida.splice(iLink, 0, linhaPreco, '');
		else saida.push('', linhaPreco);
	}
	return saida
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
