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

/** Lê uma fonte. Devolve { importadas, ignoradas, repetidas (já eram ofertas), erros, ids }. */
function lerFonte(app, fonte, opcoes) {
	const u = require(`${__hooks}/lib/util.js`);
	const waha = require(`${__hooks}/lib/waha.js`);
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const cfg = u.config(app);
	const filtros = ofertas.filtrosDaConfig(cfg, { descontoMin: 0, comissaoMin: 0 }); // já vêm filtradas: só bloqueios e qualidade
	filtros.avaliacaoMin = 0;
	filtros.vendasMin = 0;
	const limiteLinks = (opcoes && opcoes.limiteLinks) || 15;

	const msgs = waha.mensagens(app, fonte.getString('chat_id'), 40);
	const desde = fonte.getInt('ultimo_ts');
	// primeira leitura: só as mensagens das últimas 24 h (não importa o histórico todo)
	const corte = desde || Math.floor(Date.now() / 1000) - 24 * 3600;
	let maiorTs = desde;
	let importadas = 0;
	let ignoradas = 0;
	let repetidas = 0;
	const ids = [];
	const erros = [];
	let usados = 0;
	for (const m of msgs) {
		if (m.ts && m.ts <= corte) continue;
		if (m.ts > maiorTs) maiorTs = m.ts;
		const cupom = extrairCupom(m.texto);
		for (const url of extrairLinks(m.texto)) {
			const plat = reg.detectar(url);
			if (plat !== 'shopee' && plat !== 'mercadolivre') {
				if (plat) ignoradas++; // Amazon: em breve
				continue;
			}
			if (plat === 'mercadolivre' && !require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(app)) {
				ignoradas++;
				continue;
			}
			if (usados >= limiteLinks) break;
			usados++;
			try {
				const dados = reg.obter(plat).importarPorLink(app, url);
				if (ofertas.barrada(dados, filtros)) {
					ignoradas++;
					continue;
				}
				const r = ofertas.gravar(app, dados, { origem: 'fonte', status: 'nova' });
				const o = r.rec;
				let mudou = false;
				if (!r.nova) repetidas++;
				if (r.nova || !o.getString('fonte')) {
					o.set('fonte', fonte.id);
					if (r.nova && fonte.getString('categoria')) o.set('categoria', fonte.getString('categoria'));
					mudou = true;
				}
				if (cupom && !o.getString('cupom')) {
					o.set('cupom', cupom);
					mudou = true;
				}
				if (mudou) app.save(o);
				if (r.nova) {
					importadas++;
					ids.push(o.id);
				}
			} catch (err) {
				erros.push(String((err && err.message) || err).slice(0, 200));
			}
		}
	}
	const f = app.findRecordById('fontes', fonte.id);
	f.set('ultimo_ts', maiorTs || Math.floor(Date.now() / 1000));
	f.set('ultima_leitura', u.dataPB(new Date()));
	f.set('importadas', f.getInt('importadas') + importadas);
	f.set('ultimo_erro', erros.length ? erros.slice(0, 3).join(' · ') : '');
	app.save(f);
	return { importadas, ignoradas, repetidas, erros, ids };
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
