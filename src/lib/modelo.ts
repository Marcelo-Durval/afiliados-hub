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
	link: 'https://seu.link/r/AbC123x'
};

function preencher(trecho: string, vars: Record<string, string>) {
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

export function renderizar(texto: string, vars: Record<string, string>): string {
	texto = semAVista(texto);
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
