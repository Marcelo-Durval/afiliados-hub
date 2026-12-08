/// <reference path="../pb_data/types.d.ts" />

/**
 * Tarefas agendadas (despacho, agente, vendas, monitor do WhatsApp, buscas…).
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// guarda o app principal: o cron que cair numa VM com `$app` preso numa transação volta para ele
onBootstrap((e) => {
	e.next();
	e.app.store().set('app_principal', e.app);
});

// ---------------------------------------------------------------- crons

cronAdd('app_despacho', '* * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	const fila = require(`${__hooks}/lib/fila.js`);
	try {
		const r = fila.despachar($app);
		if (r.enviados) console.log(`[despacho] ${r.enviados} post(s) enviado(s)`);
	} catch (err) {
		console.log('[despacho] erro:', err);
	}
});

/** Agente de IA: pedido manual, execução a cada N horas ou urgente (fila quase vazia). */
cronAdd('app_agente', '* * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	try {
		const r = require(`${__hooks}/lib/agente.js`).tick($app);
		if (r) console.log('[agente]', r.status, r.resumo);
	} catch (err) {
		console.log('[agente] erro:', err);
	}
});

cronAdd('app_vendas', '17 */2 * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config($app);
	if (!cfg.getString('shopee_app_id') || !u.segredo($app, 'shopee_secret')) return;
	if (!require(`${__hooks}/lib/plano.js`).atual().vendas) return;
	try {
		const r = require(`${__hooks}/lib/vendas.js`).sincronizar($app, 30);
		if (r.novas) console.log('[vendas]', r.mensagem);
	} catch (err) {
		console.log('[vendas] erro:', err);
		try {
			const c = u.config($app);
			c.set('vendas_ultima_msg', 'Erro: ' + String((err && err.message) || err).slice(0, 500));
			$app.save(c);
		} catch (_) {}
	}
});

// WhatsApp caiu/voltou → aviso no ntfy (só na mudança de estado); número novo → aquecimento
cronAdd('app_monitor_whatsapp', '*/5 * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	const u = require(`${__hooks}/lib/util.js`);
	const waha = require(`${__hooks}/lib/waha.js`);
	const ntfy = require(`${__hooks}/lib/ntfy.js`);
	let st = { status: 'OFFLINE', conta: null };
	try {
		st = waha.status($app);
	} catch (_) {}
	// presa em "Iniciando" há mais de 10 min: reinicia sozinho (mantém o login)
	try {
		if (waha.destravar($app, st.sessao || u.config($app).getString('waha_sessao') || 'default', st)) {
			ntfy.enviar($app, 'whatsapp', 'WhatsApp travado em "Iniciando"', 'Reiniciei a conexão sozinho. Se não voltar em alguns minutos, abra WhatsApp e canais e clique em Reiniciar. Se nem um login novo funcionar, o WAHA do servidor está desatualizado: atualize a instância pelo SaaS Hub.', {
				prioridade: 4,
				tags: ['warning'],
				caminho: '/whatsapp'
			});
		}
	} catch (err) {
		console.log('[whatsapp] destravar falhou:', err);
	}
	const cfg = u.config($app);
	let mudou = false;
	const antes = cfg.getString('wa_ultimo_status');
	if (antes !== st.status) {
		cfg.set('wa_ultimo_status', st.status);
		mudou = true;
		if (antes === 'WORKING' && st.status !== 'WORKING') {
			const reserva = cfg.getString('wa_reserva_status') === 'WORKING';
			ntfy.enviar($app, 'whatsapp', 'WhatsApp desconectado', `Status: ${st.status}. ${reserva ? 'O número reserva assumiu os envios.' : 'Os posts agendados não saem até reconectar.'}`, {
				prioridade: reserva ? 4 : 5,
				tags: ['rotating_light'],
				caminho: '/whatsapp'
			});
		} else if (st.status === 'WORKING' && antes && antes !== 'WORKING') {
			ntfy.enviar($app, 'whatsapp', 'WhatsApp conectado de novo', 'A fila voltou a enviar pelo número principal.', { prioridade: 3, tags: ['white_check_mark'], caminho: '/fila' });
		}
	}
	// número diferente do último visto = número novo: começa o aquecimento
	const conta = st.status === 'WORKING' && st.conta ? String(st.conta.id || '') : '';
	if (conta && conta !== cfg.getString('wa_conta')) {
		const primeiro = !cfg.getString('wa_conta');
		cfg.set('wa_conta', conta);
		if (cfg.getBool('aquecimento_ativo')) {
			cfg.set('aquecimento_inicio', u.dataPB(new Date()));
			ntfy.enviar($app, 'whatsapp', primeiro ? 'Número conectado' : 'Número novo conectado', `Aquecimento ligado: começa com ${cfg.getInt('aquecimento_inicial') || 10} posts/dia e sobe ${cfg.getInt('aquecimento_passo') || 10} por dia.`, { prioridade: 3, tags: ['fire'], caminho: '/configuracoes' });
		}
		mudou = true;
	}
	// número reserva
	const nomeReserva = waha.sessaoReserva($app);
	if (nomeReserva) {
		let r = 'OFFLINE';
		try {
			const str = waha.status($app, nomeReserva);
			r = str.status;
			waha.destravar($app, nomeReserva, str);
		} catch (_) {}
		if (r !== cfg.getString('wa_reserva_status')) {
			if (cfg.getString('wa_reserva_status') === 'WORKING' && r !== 'WORKING') {
				ntfy.enviar($app, 'whatsapp', 'Número reserva desconectado', `Status: ${r}.`, { prioridade: 3, tags: ['warning'], caminho: '/whatsapp' });
			}
			cfg.set('wa_reserva_status', r);
			mudou = true;
		}
	}
	if (mudou) $app.save(cfg);
});

// modo demonstração: preenche a instância na primeira vez (não faz nada fora do demo)
cronAdd('app_demo', '* * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	const demo = require(`${__hooks}/lib/demo.js`);
	if (!demo.ativo()) return;
	try {
		demo.popular($app);
	} catch (err) {
		console.log('[demo] erro ao preencher:', err);
	}
});

// fontes: lê os canais e grupos seguidos a cada 10 minutos
cronAdd('app_fontes', '*/10 * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	if (!require(`${__hooks}/lib/plano.js`).atual().fontes) return;
	if ($app.countRecords('fontes', $dbx.exp('ativa = 1')) === 0) return;
	try {
		const st = require(`${__hooks}/lib/waha.js`).status($app);
		if (st.status !== 'WORKING') return;
		const r = require(`${__hooks}/lib/fontes.js`).lerTodas($app);
		if (r.importadas) console.log(`[fontes] ${r.importadas} oferta(s) nova(s), ${r.agendados} agendada(s)`);
	} catch (err) {
		console.log('[fontes] erro:', err);
	}
});

cronAdd('app_destravar', '*/10 * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	try {
		require(`${__hooks}/lib/fila.js`).destravar($app);
	} catch (err) {
		console.log('[destravar] erro:', err);
	}
});

cronAdd('app_busca_automatica', '7 * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	try {
		const r = require(`${__hooks}/lib/busca.js`).rodar($app, false);
		if (r.rodou) console.log('[busca automática]', r.mensagem);
	} catch (err) {
		console.log('[busca automática] erro:', err);
	}
});

// alertas de preço da vitrine: confere de hora em hora
cronAdd('app_alertas', '25 * * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	try {
		const r = require(`${__hooks}/lib/alertas.js`).verificar($app);
		if (r.conferidos || r.avisados) console.log('[alertas]', JSON.stringify(r));
	} catch (err) {
		console.log('[alertas] erro:', err);
	}
});

// limpeza: cliques com mais de 1 ano e auditoria com mais de 180 dias
cronAdd('app_limpeza', '30 4 * * *', () => {
	if (!require(`${__hooks}/lib/util.js`).curarApp()) return; // ver util.curarApp
	const u = require(`${__hooks}/lib/util.js`);
	try {
		$app.db().newQuery('DELETE FROM cliques WHERE created < {:d}').bind({ d: u.dataPB(Date.now() - 365 * 86400000) }).execute();
		$app.db().newQuery('DELETE FROM auditoria WHERE created < {:d}').bind({ d: u.dataPB(Date.now() - 180 * 86400000) }).execute();
		$app.db().newQuery('DELETE FROM precos WHERE created < {:d}').bind({ d: u.dataPB(Date.now() - 180 * 86400000) }).execute();
	} catch (err) {
		console.log('[limpeza] erro:', err);
	}
});
