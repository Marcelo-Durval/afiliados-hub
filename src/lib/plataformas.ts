/** O que cada loja oferece (vem do servidor em /api/app/plataformas). */
export type Recursos = {
	busca_vazia: boolean;
	categorias_loja: boolean;
	comissao: boolean;
	vendas: boolean;
	avaliacao: boolean;
	frete: boolean;
	relampago: boolean;
	conversoes: boolean;
	sub_id: boolean;
	pix: boolean;
	ordens: string[];
	por_pagina: number;
};

/** Nomes e cores das lojas, iguais em todas as telas. */
export const PLATAFORMAS: Record<
	string,
	{ nome: string; curto: string; cor: string; tinta: string }
> = {
	shopee: { nome: 'Shopee', curto: 'Shopee', cor: '#ee4d2d', tinta: '#fff' },
	mercadolivre: { nome: 'Mercado Livre', curto: 'ML', cor: '#ffe600', tinta: '#2d3277' },
	amazon: { nome: 'Amazon', curto: 'Amazon', cor: '#232f3e', tinta: '#ff9900' }
};

export const nomePlataforma = (id?: string) => PLATAFORMAS[id || 'shopee']?.nome || id || 'Shopee';

/** "Shopee, Amazon ou Mercado Livre" */
export const listaDeLojas = (ids: string[]) =>
	ids
		.map((id) => nomePlataforma(id))
		.join(', ')
		.replace(/, ([^,]*)$/, ' ou $1');
