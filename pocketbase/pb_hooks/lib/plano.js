/// <reference path="../../pb_data/types.d.ts" />

/**
 * Limites do plano vendido. Vêm de variáveis de ambiente que o SaaS Hub põe
 * no .env de cada instância (Projetos → Planos → "Variáveis do plano").
 * Sem variável = sem limite (instância própria / plano completo).
 *
 *   PLANO_NOME=Pro
 *   PLANO_MAX_CANAIS=3        canais/grupos ativos
 *   PLANO_MAX_USUARIOS=2      logins da equipe
 *   PLANO_MAX_POSTS_DIA=40    teto do limite diário de envio
 *   PLANO_AUTOMATICO=0        modo automático
 *   PLANO_VENDAS=0            relatório de compras fechadas
 *   PLANO_RESERVA=0           número reserva
 *   PLANO_FONTES=0            ler ofertas de canais e grupos seguidos
 *   PLANO_IA=0                texto com IA
 *   PLANO_ALERTAS=0           alertas de preço na vitrine (login com Google)
 *   PLANO_AGENTE=0            agente de IA que opera a fila sozinho
 *   PLANO_API=0               API para conectar a IA pessoal (Claude, ChatGPT, Gemini…)
 */
function num(nome) {
	const v = String($os.getenv(nome) || '').trim();
	if (!v) return 0;
	const n = Number(v);
	return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
function liberado(nome) {
	const v = String($os.getenv(nome) || '').trim().toLowerCase();
	return !(v === '0' || v === 'nao' || v === 'não' || v === 'false' || v === 'off');
}

function atual() {
	return {
		nome: String($os.getenv('PLANO_NOME') || '').trim(),
		max_canais: num('PLANO_MAX_CANAIS'),
		max_usuarios: num('PLANO_MAX_USUARIOS'),
		max_posts_dia: num('PLANO_MAX_POSTS_DIA'),
		automatico: liberado('PLANO_AUTOMATICO'),
		vendas: liberado('PLANO_VENDAS'),
		reserva: liberado('PLANO_RESERVA'),
		fontes: liberado('PLANO_FONTES'),
		ia: liberado('PLANO_IA'),
		alertas: liberado('PLANO_ALERTAS'),
		agente: liberado('PLANO_AGENTE'),
		api: liberado('PLANO_API')
	};
}

function exigirRecurso(recurso, rotulo) {
	if (!atual()[recurso]) throw new ForbiddenError(`${rotulo} não faz parte do seu plano. Fale com quem vendeu para fazer upgrade.`);
}

module.exports = { atual, exigirRecurso };
