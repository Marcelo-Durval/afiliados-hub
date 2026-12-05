/// <reference path="../../pb_data/types.d.ts" />

/**
 * Modo automático (opcional, ligado em Configurações): depois de cada busca,
 * as ofertas que passam nos filtros do modo automático e têm categoria com
 * canal entram sozinhas na fila do canal da categoria, no próximo horário
 * livre. Respeita a trava de duplicata e um limite de posts por canal por dia.
 */
function rodar(app, ofertaIds) {
	const u = require(`${__hooks}/lib/util.js`);
	const fila = require(`${__hooks}/lib/fila.js`);
	const cfg = u.config(app);
	if (!cfg.getBool('auto_ativo') || !ofertaIds || !ofertaIds.length) return { agendados: 0 };
	if (!require(`${__hooks}/lib/plano.js`).atual().automatico) return { agendados: 0 };
	// com o agente de IA ligado, a fila é dele (evita os dois agendarem a mesma coisa)
	if (cfg.getBool('agente_ativo') && require(`${__hooks}/lib/plano.js`).atual().agente) return { agendados: 0 };
	const descMin = cfg.getFloat('auto_desconto_min');
	const comMin = cfg.getFloat('auto_comissao_min');
	const soQueda = cfg.getBool('auto_so_queda');
	const maxDia = cfg.getInt('auto_max_dia') || 20;
	const hoje = new Date();
	hoje.setHours(0, 0, 0, 0);
	const amanha = new Date(hoje.getTime() + 86400000);
	const usadosHoje = {};
	const usados = (gid) => {
		if (usadosHoje[gid] === undefined) {
			usadosHoje[gid] = app.countRecords(
				'posts',
				$dbx.exp("grupo = {:g} AND status != 'cancelado' AND agendado_para >= {:a} AND agendado_para < {:b}", {
					g: gid,
					a: u.dataPB(hoje),
					b: u.dataPB(amanha)
				})
			);
		}
		return usadosHoje[gid];
	};

	const scoreMin = cfg.getFloat('auto_score_min');
	// melhores primeiro: o limite diário por canal fica com as ofertas de nota mais alta
	const candidatas = [];
	for (const id of ofertaIds) {
		try {
			candidatas.push(app.findRecordById('ofertas', id));
		} catch (_) {}
	}
	candidatas.sort((a, b) => b.getFloat('score') - a.getFloat('score'));

	let agendados = 0;
	for (const o of candidatas) {
		if (scoreMin > 0 && o.getFloat('score') < scoreMin) continue;
		if (o.getString('status') === 'descartada' || !o.getString('categoria')) continue;
		if (o.getFloat('desconto') < descMin || (require(`${__hooks}/lib/plataformas/index.js`).tem(o.getString('plataforma'), 'comissao') && o.getFloat('comissao_taxa') < comMin)) continue;
		if (soQueda && !(o.getFloat('queda_pct') > 0)) continue;
		let destinos;
		try {
			destinos = fila.destinosDaCategoria(app, o);
		} catch (_) {
			continue; // categoria sem canal
		}
		const livres = destinos.filter((g) => usados(g) < maxDia);
		if (!livres.length) continue;
		try {
			const r = fila.agendar(app, null, o.id, { grupos: livres, quando: 'proximo' });
			agendados += r.criados.length;
			for (const g of livres) delete usadosHoje[g]; // recontar na próxima oferta
		} catch (err) {
			console.log('[auto] não agendou', o.id, err);
		}
	}
	return { agendados };
}

module.exports = { rodar };
