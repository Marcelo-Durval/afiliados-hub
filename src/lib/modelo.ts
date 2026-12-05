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
export function renderizar(texto: string, vars: Record<string, string>): string {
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
		const r = preencher(sem, vars);
		if (!r.vazio && !(linha.trim() && !r.texto.trim())) saida.push(r.texto);
	}
	return saida
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
