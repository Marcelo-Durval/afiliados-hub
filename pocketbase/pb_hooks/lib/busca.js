/// <reference path="../../pb_data/types.d.ts" />

/**
 * Busca automática de ofertas: para cada palavra-chave da configuração, pede
 * as ofertas à plataforma e grava as que passam no desconto/comissão mínimos.
 * Roda de hora em hora (cron) e só executa quando já passou o intervalo
 * configurado — ou na hora, pelo botão "Buscar agora".
 */
function rodar(app, forcar) {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(app);
	if (!forcar && !cfg.getBool('busca_ativa')) return { rodou: false, mensagem: 'Busca automática desligada.' };
	const ultima = u.lerData(cfg, 'busca_ultima');
	const intervalo = Math.max(1, cfg.getInt('busca_intervalo_horas') || 6);
	if (!forcar && ultima && Date.now() - ultima.getTime() < intervalo * 3600000 - 5 * 60000) {
		return { rodou: false, mensagem: 'Ainda dentro do intervalo.' };
	}
	const palavras = cfg
		.getString('busca_palavras')
		.split(/[\n,]/)
		.map((p) => p.trim())
		.filter(Boolean)
		.slice(0, 15);
	if (!palavras.length) palavras.push(''); // sem palavra: ofertas em destaque da plataforma

	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter('shopee');
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	let novas = 0;
	let atualizadas = 0;
	const erros = [];
	const ids = [];
	for (const palavra of palavras) {
		try {
			const r = plat.buscarOfertas(app, { palavra: palavra, ordem: cfg.getString('busca_ordem'), limite: 30 });
			const g = ofertas.gravarBusca(
				app,
				r.ofertas,
				{ descontoMin: cfg.getFloat('busca_desconto_min'), comissaoMin: cfg.getFloat('busca_comissao_min') },
				{ origem: 'busca', palavra: palavra }
			);
			novas += g.novas;
			atualizadas += g.atualizadas;
			for (const id of g.ids) ids.push(id);
		} catch (err) {
			erros.push(`${palavra || '(destaques)'}: ${err.message || err}`);
		}
		sleep(800); // gentil com a API
	}
	let agendados = 0;
	try {
		agendados = require(`${__hooks}/lib/auto.js`).rodar(app, ids).agendados;
	} catch (err) {
		erros.push(`modo automático: ${err.message || err}`);
	}
	const mensagem =
		`${novas} nova(s), ${atualizadas} atualizada(s)` +
		(agendados ? ` · ${agendados} agendada(s) automaticamente` : '') +
		(erros.length ? ` · erros: ${erros.join('; ')}` : '');
	if (erros.length && !forcar) {
		require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', 'Busca automática com erro', erros.join('\n').slice(0, 1000), { prioridade: 3, tags: ['warning'], caminho: '/configuracoes' });
	}
	const fresh = u.config(app);
	fresh.set('busca_ultima', u.dataPB(new Date()));
	fresh.set('busca_ultima_msg', mensagem.slice(0, 2000));
	app.save(fresh);
	return { rodou: true, novas, atualizadas, agendados, erros, mensagem };
}

module.exports = { rodar };
