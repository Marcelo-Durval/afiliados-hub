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
	// com o agente de IA ligado, é ele quem decide o que buscar (e quando)
	if (!forcar && cfg.getBool('agente_ativo') && require(`${__hooks}/lib/plano.js`).atual().agente) return { rodou: false, mensagem: 'O agente de IA está cuidando das buscas.' };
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
	// buscas: palavras gerais + palavras de cada categoria (as ofertas destas já nascem na categoria)
	const buscas = palavras.map((p) => ({ palavra: p, categoria: '' }));
	for (const c of app.findRecordsByFilter('categorias', "ativa = true && busca_palavras != ''", 'nome', 100, 0)) {
		for (const p of c
			.getString('busca_palavras')
			.split(/[\n,]/)
			.map((x) => x.trim())
			.filter(Boolean)
			.slice(0, 10)) {
			buscas.push({ palavra: p, categoria: c.id });
		}
	}
	if (!buscas.length) buscas.push({ palavra: '', categoria: '' }); // sem palavra: ofertas em destaque da plataforma

	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	// plataformas: Shopee (configurada) + Mercado Livre (se ligado e conectado; só com palavra)
	const plataformas = [];
	if (cfg.getString('shopee_app_id') && u.segredo(app, 'shopee_secret')) plataformas.push('shopee');
	if (cfg.getBool('busca_ml') && require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(app)) plataformas.push('mercadolivre');
	if (cfg.getBool('busca_amazon') && require(`${__hooks}/lib/plataformas/amazon.js`).configurada(app)) plataformas.push('amazon');
	if (!plataformas.length) plataformas.push('shopee'); // mantém o erro claro de "configure a Shopee"
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const paginas = Math.min(10, Math.max(1, cfg.getInt('busca_paginas') || 3));
	const filtros = ofertas.filtrosDaConfig(cfg);
	let novas = 0;
	let atualizadas = 0;
	const motivos = {};
	const erros = [];
	const ids = [];
	const tarefas = [];
	for (const pid of plataformas) for (const b of buscas.slice(0, 40)) if (pid === 'shopee' || b.palavra) tarefas.push({ pid: pid, palavra: b.palavra, categoria: b.categoria });
	for (const b of tarefas) {
		const plat = reg.obter(b.pid);
		const nomeP = b.pid === 'mercadolivre' ? 'ML ' : b.pid === 'amazon' ? 'Amazon ' : '';
		for (let pg = 1; pg <= paginas; pg++) {
			try {
				const r = plat.buscarOfertas(app, { palavra: b.palavra, ordem: cfg.getString('busca_ordem'), pagina: pg, limite: 50 });
				const g = ofertas.gravarBusca(app, r.ofertas, filtros, { origem: 'busca', palavra: b.palavra, categoria: b.categoria });
				novas += g.novas;
				atualizadas += g.atualizadas;
				for (const k of Object.keys(g.motivos)) motivos[k] = (motivos[k] || 0) + g.motivos[k];
				for (const id of g.ids) ids.push(id);
				sleep(600); // gentil com a API
				if (!r.temMais) break;
			} catch (err) {
				erros.push(`${nomeP}${b.palavra || '(destaques)'}: ${err.message || err}`);
				break;
			}
		}
	}
	let agendados = 0;
	try {
		agendados = require(`${__hooks}/lib/auto.js`).rodar(app, ids).agendados;
	} catch (err) {
		erros.push(`modo automático: ${err.message || err}`);
	}
	const descartes = ofertas.resumoMotivos(motivos);
	const mensagem =
		`${novas} nova(s), ${atualizadas} atualizada(s)` +
		(descartes ? ` · fora dos filtros: ${descartes}` : '') +
		(agendados ? ` · ${agendados} agendada(s) automaticamente` : '') +
		(erros.length ? ` · erros: ${erros.join('; ')}` : '');
	if (erros.length && !forcar) {
		require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', 'Busca automática com erro', erros.join('\n').slice(0, 1000), { prioridade: 3, tags: ['warning'], caminho: '/configuracoes' });
	}
	const fresh = u.config(app);
	fresh.set('busca_ultima', u.dataPB(new Date()));
	fresh.set('busca_ultima_msg', mensagem.slice(0, 2000));
	app.save(fresh);
	return { rodou: true, novas, atualizadas, agendados, motivos, erros, mensagem };
}

module.exports = { rodar };
