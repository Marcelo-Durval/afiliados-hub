/// <reference path="../../pb_data/types.d.ts" />

/**
 * Leitura das fontes (canais/grupos que a conta segue): pega as mensagens novas,
 * extrai os links de produto, identifica o item na plataforma e grava a oferta
 * com o link de afiliado próprio. Também aproveita o cupom citado na mensagem.
 * O texto e o link de quem postou não são reaproveitados.
 */

const RE_LINK = /https?:\/\/[^\s<>"'*_~)]+/gi;

function extrairLinks(texto) {
	const out = [];
	const re = new RegExp(RE_LINK.source, 'gi');
	let m;
	while ((m = re.exec(String(texto || '')))) {
		const url = m[0].replace(/[.,;:!?]+$/, '');
		if (out.indexOf(url) < 0) out.push(url);
	}
	return out;
}

/** "cupom: ACHEI10", "Cupom ACHEI10", "use o cupom *ACHEI10*" → ACHEI10 */
function extrairCupom(texto) {
	const m = /cupo[mn][^A-Za-z0-9]{0,12}([A-Z0-9]{4,20})\b/i.exec(String(texto || ''));
	return m ? m[1].toUpperCase() : '';
}

/**
 * Lê uma fonte. Devolve { importadas, ignoradas, repetidas (já eram ofertas), erros, ids,
 * mensagens (novas lidas), mercadolivre (links do ML sem o ML conectado), outras (lojas ainda
 * não suportadas), bloqueadas (pelos filtros), pendentes (ficou mensagem para a próxima leitura) }.
 * Cada leitura processa até `limiteLinks` links; o que passar fica para a próxima (não é pulado).
 */
function lerFonte(app, fonte, opcoes) {
	const u = require(`${__hooks}/lib/util.js`);
	const waha = require(`${__hooks}/lib/waha.js`);
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const cfg = u.config(app);
	const filtros = ofertas.filtrosDaConfig(cfg, { descontoMin: 0, comissaoMin: 0 }); // já vêm filtradas: só bloqueios e qualidade
	filtros.avaliacaoMin = 0;
	filtros.vendasMin = 0;
	const limiteLinks = (opcoes && opcoes.limiteLinks) || 30;
	const mlConectado = require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(app);

	const msgs = waha.mensagens(app, fonte.getString('chat_id'), 100);
	const desde = fonte.getInt('ultimo_ts');
	// primeira leitura: só as mensagens das últimas 24 h (não importa o histórico todo)
	const corte = desde || Math.floor(Date.now() / 1000) - 24 * 3600;
	let maiorTs = desde;
	const r = { importadas: 0, ignoradas: 0, repetidas: 0, erros: [], ids: [], mensagens: 0, mercadolivre: 0, outras: 0, bloqueadas: 0, pendentes: false };
	let usados = 0;
	const vistos = {};
	for (const m of msgs) {
		if (m.ts && m.ts <= corte) continue;
		const links = extrairLinks(m.texto).filter((url) => {
			const plat = reg.detectar(url);
			if (plat === 'shopee' || (plat === 'mercadolivre' && mlConectado)) return true;
			if (plat === 'mercadolivre') r.mercadolivre++;
			else if (plat) r.outras++;
			if (plat) r.ignoradas++;
			return false;
		});
		// passou do limite desta leitura: para aqui e a próxima leitura continua desta mensagem
		// (a primeira mensagem sempre é lida inteira, para nunca travar)
		if (usados > 0 && usados + links.length > limiteLinks) {
			r.pendentes = true;
			break;
		}
		r.mensagens++;
		const cupom = extrairCupom(m.texto);
		for (const url of links) {
			if (vistos[url]) continue;
			vistos[url] = true;
			usados++;
			try {
				const dados = reg.obter(reg.detectar(url)).importarPorLink(app, url);
				if (ofertas.barrada(dados, filtros)) {
					r.ignoradas++;
					r.bloqueadas++;
					continue;
				}
				const g = ofertas.gravar(app, dados, { origem: 'fonte', status: 'nova' });
				const o = g.rec;
				let mudou = false;
				if (!g.nova) r.repetidas++;
				if (g.nova || !o.getString('fonte')) {
					o.set('fonte', fonte.id);
					if (g.nova && fonte.getString('categoria')) o.set('categoria', fonte.getString('categoria'));
					mudou = true;
				}
				if (cupom && !o.getString('cupom')) {
					o.set('cupom', cupom);
					mudou = true;
				}
				if (mudou) app.save(o);
				if (g.nova) {
					r.importadas++;
					r.ids.push(o.id);
				}
			} catch (err) {
				r.erros.push(String((err && err.message) || err).slice(0, 200));
			}
		}
		if (m.ts > maiorTs) maiorTs = m.ts;
	}
	const f = app.findRecordById('fontes', fonte.id);
	f.set('ultimo_ts', maiorTs || (r.pendentes ? 0 : Math.floor(Date.now() / 1000)));
	f.set('ultima_leitura', u.dataPB(new Date()));
	f.set('importadas', f.getInt('importadas') + r.importadas);
	f.set('ultimo_erro', r.erros.length ? r.erros.slice(0, 3).join(' · ') : '');
	app.save(f);
	return r;
}

/** Lê todas as fontes ativas; as ofertas novas passam pelo modo automático (se ligado). */
function lerTodas(app) {
	let importadas = 0;
	const ids = [];
	for (const f of app.findRecordsByFilter('fontes', 'ativa = true', 'ultima_leitura', 50, 0)) {
		try {
			const r = lerFonte(app, f);
			importadas += r.importadas;
			for (const id of r.ids) ids.push(id);
		} catch (err) {
			try {
				const x = app.findRecordById('fontes', f.id);
				x.set('ultimo_erro', String((err && err.message) || err).slice(0, 500));
				x.set('ultima_leitura', require(`${__hooks}/lib/util.js`).dataPB(new Date()));
				app.save(x);
			} catch (_) {}
		}
	}
	let agendados = 0;
	if (ids.length) {
		try {
			agendados = require(`${__hooks}/lib/auto.js`).rodar(app, ids).agendados;
		} catch (err) {
			console.log('[fontes] modo automático falhou:', err);
		}
	}
	return { importadas, agendados };
}

module.exports = { extrairLinks, extrairCupom, lerFonte, lerTodas };
