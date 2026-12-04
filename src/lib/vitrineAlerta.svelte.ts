/**
 * Painel "Meus alertas" da vitrine. O detalhe do produto chama `monitorar(item)`:
 * o painel abre com o produto já escolhido e conduz login → WhatsApp → confirmar.
 */
export type ItemVitrine = {
	plataforma: string;
	item_id: string;
	shop_id: string;
	titulo: string;
	imagem?: string;
	preco: number;
};

export const painelAlertas = $state<{ aberto: boolean; item: ItemVitrine | null }>({
	aberto: false,
	item: null
});

export function monitorar(item: ItemVitrine) {
	painelAlertas.item = {
		plataforma: item.plataforma,
		item_id: item.item_id,
		shop_id: item.shop_id,
		titulo: item.titulo,
		imagem: item.imagem,
		preco: item.preco
	};
	painelAlertas.aberto = true;
}

export const NOME_LOJA: Record<string, string> = {
	shopee: 'Shopee',
	mercadolivre: 'Mercado Livre'
};

/** Link "ir à loja": o da oferta (rastreado) ou o redirecionamento da vitrine. */
export function urlDaLoja(o: any): string {
	if (o.url) return o.url;
	const q = new URLSearchParams({ p: o.plataforma, i: o.item_id, s: o.shop_id || '' });
	return `/api/app/vitrine/ir?${q}`;
}
