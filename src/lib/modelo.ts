/**
 * Cópia (para prévia no navegador) da regra de pb_hooks/lib/modelo.js:
 * troca {campos}; linha com campo vazio some. O texto que vai para o
 * WhatsApp é sempre montado pelo servidor.
 */
export const CAMPOS: { nome: string; descricao: string }[] = [
	{ nome: 'titulo', descricao: 'Nome do produto' },
	{ nome: 'descricao_curta', descricao: 'Descrição curta (você escreve)' },
	{ nome: 'preco', descricao: 'Preço atual' },
	{ nome: 'preco_de', descricao: 'Preço antes do desconto' },
	{ nome: 'desconto', descricao: 'Desconto em %' },
	{ nome: 'cupom', descricao: 'Cupom (se houver)' },
	{ nome: 'loja', descricao: 'Nome da loja' },
	{ nome: 'plataforma', descricao: 'Shopee, Amazon…' },
	{ nome: 'vendas', descricao: 'Quantidade vendida' },
	{ nome: 'avaliacao', descricao: 'Nota (ex.: 4,8)' },
	{ nome: 'link', descricao: 'Link com rastreio de cliques' }
];

export const EXEMPLO: Record<string, string> = {
	titulo: 'Fone Bluetooth TWS com Case Carregador',
	descricao_curta: 'Bateria de 30h e som potente',
	preco: 'R$ 59,90',
	preco_de: 'R$ 99,90',
	desconto: '40%',
	cupom: '',
	loja: 'Loja Som',
	plataforma: 'Shopee',
	vendas: '1520',
	avaliacao: '4,8',
	link: 'https://seu.link/r/AbC123x'
};

export function renderizar(texto: string, vars: Record<string, string>): string {
	const saida: string[] = [];
	for (const linha of String(texto || '').split('\n')) {
		let vazia = false;
		const nova = linha.replace(/\{([a-z_]+)\}/g, (m, nome) => {
			if (!(nome in vars)) return m;
			if (!vars[nome]) vazia = true;
			return vars[nome];
		});
		if (!vazia) saida.push(nova);
	}
	return saida
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
