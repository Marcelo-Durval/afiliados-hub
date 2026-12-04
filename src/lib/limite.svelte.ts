/**
 * Pergunta única do limite diário: quando agendar passaria do limite do número,
 * o servidor devolve `confirmar_limite` e a tela pergunta o que fazer.
 *
 *   let r = await api('posts/agendar', corpo);
 *   if (r.confirmar_limite) {
 *     const d = await decidirLimite(r.confirmar_limite);
 *     if (!d) return;              // cancelou
 *     r = await api('posts/agendar', { ...corpo, limite: d });
 *   }
 */
export type ResumoLimite = {
	total: number;
	limite: number;
	aquecendo: boolean;
	fixo: boolean;
	dias: { dia: string; qtd: number }[];
	itens: { titulo: string; grupo: string; pedido: string; sugestao: string }[];
};
export type DecisaoLimite = 'ajustar' | 'ignorar' | null;

export const pedidoLimite = $state<{
	resumo: ResumoLimite | null;
	responder: ((d: DecisaoLimite) => void) | null;
}>({ resumo: null, responder: null });

export function decidirLimite(resumo: ResumoLimite): Promise<DecisaoLimite> {
	pedidoLimite.responder?.(null);
	return new Promise((resolve) => {
		pedidoLimite.resumo = resumo;
		pedidoLimite.responder = (d) => {
			pedidoLimite.resumo = null;
			pedidoLimite.responder = null;
			resolve(d);
		};
	});
}
