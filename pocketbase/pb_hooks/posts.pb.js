/// <reference path="../pb_data/types.d.ts" />

/**
 * Posts: agendar, agendar em lote, ações (enviar agora, cancelar, editar).
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- posts

/** Prévia do texto (sem gerar link de afiliado). */
routerAdd('POST', '/api/app/posts/previa', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const b = u.corpo(e);
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const fila = require(`${__hooks}/lib/fila.js`);
	const oferta = e.app.findRecordById('ofertas', b.oferta);
	let base = String(b.texto || '').trim();
	if (!base) {
		let grupo = null;
		if (!b.grupo && oferta.getString('categoria')) {
			try {
				b.grupo = (e.app.findRecordById('categorias', oferta.getString('categoria')).get('destinos') || [])[0] || '';
			} catch (_) {}
		}
		if (b.grupo) {
			try {
				grupo = e.app.findRecordById('grupos', b.grupo);
			} catch (_) {}
		}
		const m = fila.escolherModelo(e.app, b.modelo, grupo, oferta);
		const vars = m ? modelo.variacoesDe(m) : [];
		const idx = Math.max(0, Math.min(vars.length - 1, Number(b.variacao || 0)));
		base = vars.length ? vars[idx] : modelo.sortearVariacao([]);
		return e.json(200, {
			base: base,
			modelo: m ? m.id : '',
			modelo_nome: m ? m.getString('nome') : '',
			avisos: fila.avisosDoModelo(m, oferta),
			variacoes: vars.length,
			texto: modelo.renderizar(base, modelo.variaveis(modelo.ofertaParaObjeto(oferta), (u.linkBase(e.app) || 'https://seu.link') + '/r/AbC123x'))
		});
	}
	return e.json(200, {
		base: base,
		texto: modelo.renderizar(base, modelo.variaveis(modelo.ofertaParaObjeto(oferta), (u.linkBase(e.app) || 'https://seu.link') + '/r/AbC123x'))
	});
});

routerAdd('POST', '/api/app/posts/agendar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const fila = require(`${__hooks}/lib/fila.js`);
	const opcoes = {
		grupos: b.grupos,
		quando: b.quando || 'proximo',
		texto: b.texto,
		modelo: b.modelo,
		forcar: !!b.forcar,
		usarIa: !!b.usar_ia
	};
	// limite diário: sem decisão da pessoa, simula antes; se passar do limite, pergunta
	let limite = b.limite === 'ajustar' || b.limite === 'ignorar' ? b.limite : 'perguntar';
	if (limite === 'perguntar') {
		const sim = fila.simular(e.app, (tx) => fila.agendar(tx, user, b.oferta, Object.assign({}, opcoes, { limite: 'perguntar', simulacao: true })));
		if (sim.conflitos.length) return e.json(200, { criados: [], avisos: sim.avisos, confirmar_limite: fila.resumoLimite(e.app, sim.conflitos) });
		limite = 'ajustar';
	}
	const r = fila.agendar(e.app, user, b.oferta, Object.assign({}, opcoes, { limite }));
	return e.json(200, r);
});

/** Agenda várias ofertas, cada uma no(s) canal(is) da sua categoria, no próximo horário livre. */
routerAdd('POST', '/api/app/posts/agendar-lote', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const MAX_LOTE = 300;
	const todas = (Array.isArray(b.ofertas) ? b.ofertas : []).filter(Boolean);
	if (!todas.length) throw new BadRequestError('Selecione ao menos uma oferta.');
	if (todas.length > MAX_LOTE) throw new BadRequestError(`Selecione no máximo ${MAX_LOTE} ofertas por vez (você marcou ${todas.length}).`);
	const ids = todas;
	const fila = require(`${__hooks}/lib/fila.js`);
	let criados = 0;
	const avisos = [];
	// ofertas que não viraram post (ou só em parte dos canais), com o motivo — a tela mostra todas
	const naoAgendadas = [];
	const tituloDe = (id) => {
		try {
			return e.app.findRecordById('ofertas', id).getString('titulo');
		} catch (_) {
			return 'Oferta';
		}
	};
	// "a partir de": as manuais ocupam os horários a partir daí; as automáticas vão para depois delas
	let aPartirDe = null;
	if (b.a_partir_de) {
		aPartirDe = new Date(b.a_partir_de);
		if (isNaN(aPartirDe.getTime())) throw new BadRequestError('Horário inválido.');
	}
	// limite diário: simula o lote inteiro antes; se algum post passar do limite, pergunta
	let limite = b.limite === 'ajustar' || b.limite === 'ignorar' ? b.limite : 'perguntar';
	if (limite === 'perguntar') {
		const conflitos = fila.simular(e.app, (tx) => {
			const lista = [];
			const tocados = {};
			for (const id of ids) {
				try {
					const r = fila.agendar(tx, user, id, { grupos: [], quando: 'proximo', aPartirDe, gruposTocados: tocados, forcar: !!b.forcar, limite: 'perguntar', simulacao: true });
					for (const c of r.conflitos) lista.push(c);
				} catch (_) {}
			}
			return lista;
		});
		if (conflitos.length) return e.json(200, { criados: 0, avisos: [], nao_agendadas: [], selecionadas: ids.length, confirmar_limite: fila.resumoLimite(e.app, conflitos) });
		limite = 'ajustar';
	}
	const gruposTocados = {};
	for (const id of ids) {
		try {
			const r = fila.agendar(e.app, user, id, { grupos: [], quando: 'proximo', aPartirDe, gruposTocados, usarIa: !!b.usar_ia, forcar: !!b.forcar, limite });
			criados += r.criados.length;
			for (const a of r.avisos) avisos.push(a);
			// aviso de IA (caiu no modelo pronto) não impede o post; os demais são canais que ficaram de fora
			const motivos = r.avisos.filter((a) => !/^IA indisponível/.test(a));
			if (motivos.length) naoAgendadas.push({ oferta: id, titulo: tituloDe(id), motivo: motivos.join(' '), parcial: r.criados.length > 0 });
			else if (!r.criados.length) naoAgendadas.push({ oferta: id, titulo: tituloDe(id), motivo: 'Nenhum canal de destino aceitou esta oferta.', parcial: false });
		} catch (err) {
			const titulo = tituloDe(id);
			const motivo = String((err && err.message) || err);
			avisos.push(`${titulo.slice(0, 50)}: ${motivo}`);
			naoAgendadas.push({ oferta: id, titulo, motivo, parcial: false });
		}
	}
	let empurrados = 0;
	if (aPartirDe) for (const g of Object.keys(gruposTocados)) empurrados += fila.empurrarAutomaticos(e.app, g, aPartirDe);
	const fora = naoAgendadas.filter((n) => !n.parcial).length;
	u.auditar(
		e.app,
		user.id,
		'post.lote',
		`${ids.length} oferta(s) selecionada(s): ${criados} post(s) criado(s)` +
			(fora ? `, ${fora} oferta(s) sem post` : '') +
			(empurrados ? `, ${empurrados} automático(s) remarcado(s)` : '') +
			(naoAgendadas.length ? ' — ' + naoAgendadas.slice(0, 10).map((n) => `${n.titulo.slice(0, 40)}: ${n.motivo}`).join(' | ') : ''),
		''
	);
	return e.json(200, { criados, avisos, empurrados, nao_agendadas: naoAgendadas, selecionadas: ids.length });
});

/** Gera (ou reaproveita) o texto com IA de uma oferta. Devolve o texto-base e a prévia. */
routerAdd('POST', '/api/app/ia/gerar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('ia', 'Texto com IA');
	const b = u.corpo(e);
	const oferta = e.app.findRecordById('ofertas', b.oferta);
	const r = require(`${__hooks}/lib/ia.js`).textoPara(e.app, oferta, { novo: !!b.novo });
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const previa = modelo.renderizar(r.texto, modelo.variaveis(modelo.ofertaParaObjeto(oferta), (u.linkBase(e.app) || 'https://seu.link') + '/r/AbC123x'));
	if (!r.reaproveitado) u.auditar(e.app, user.id, 'ia.gerar', oferta.getString('titulo').slice(0, 80), oferta.id);
	const cfg = u.config(e.app);
	return e.json(200, { texto: r.texto, previa, reaproveitado: r.reaproveitado, uso: cfg.getInt('ia_uso_mes'), limite: cfg.getInt('ia_limite_mes') });
});

/**
 * Rastreia cancelamentos que não vieram do botão Cancelar (rota acima grava
 * cancelado_por): painel do PocketBase, API de superusuário, script etc.
 */
/** Linha do tempo: nasce agendado. */
onRecordCreate((e) => {
	e.record.set('eventos', [{ em: new Date().toISOString(), para: e.record.getString('status'), horario: e.record.getString('agendado_para') }]);
	e.next();
}, 'posts');

onRecordUpdate((e) => {
	const antes = e.record.original().getString('status');
	const depois = e.record.getString('status');
	// gravação com dados velhos: o status no banco mudou desde que este post foi lido
	// (ex.: o despacho pegou/enviou ou alguém cancelou). Gravar por cima ressuscitaria o post
	// como "agendado" e ele sairia de novo — recusa.
	try {
		const atual = e.app.findRecordById('posts', e.record.id).getString('status');
		if (atual !== antes) throw new BadRequestError(`Este post acabou de mudar (agora está "${atual}"). Atualize a tela e tente de novo.`);
	} catch (err) {
		if (err instanceof BadRequestError) throw err;
	}
	// linha do tempo: status ou horário mudou → registra (com o motivo, se houver)
	const hAntes = e.record.original().getString('agendado_para');
	const hDepois = e.record.getString('agendado_para');
	if (antes !== depois || hAntes !== hDepois) {
		const ev = { em: new Date().toISOString() };
		if (antes !== depois) {
			ev.de = antes;
			ev.para = depois;
		}
		if (hAntes !== hDepois) {
			ev.horario_antes = hAntes;
			ev.horario = hDepois;
		}
		const nota = depois === 'cancelado' ? e.record.getString('motivo_cancelamento') : e.record.getString('erro');
		if (nota && nota !== e.record.original().getString('erro')) ev.nota = nota.slice(0, 300);
		let lista = [];
		try {
			const v = JSON.parse(e.record.getString('eventos') || '[]');
			if (Array.isArray(v)) lista = v;
		} catch (_) {}
		lista.push(ev);
		e.record.set('eventos', lista.slice(-40));
	}
	const externo = depois === 'cancelado' && antes !== 'cancelado' && !e.record.getString('cancelado_por');
	if (externo) {
		const u = require(`${__hooks}/lib/util.js`);
		e.record.set('cancelado_em', u.dataPB(new Date()));
		if (!e.record.getString('motivo_cancelamento')) {
			e.record.set('motivo_cancelamento', 'Cancelado fora do app (painel ou API do PocketBase), sem usuário do app.');
		}
	}
	e.next();
	if (externo) {
		const u = require(`${__hooks}/lib/util.js`);
		u.auditar(e.app, '', 'post.cancelado_externo', `Status "${antes}" → "cancelado" fora do app`, e.record.id);
		require(`${__hooks}/lib/ntfy.js`).enviar(e.app, 'erros', 'Post cancelado fora do app', 'Um post foi cancelado direto no banco/painel, sem usar a Programação.', {
			prioridade: 4,
			tags: ['warning'],
			caminho: '/fila?aba=cancelado'
		});
	}
}, 'posts');

/**
 * Post ainda na fila que some do banco (apagado junto com a oferta ou o grupo,
 * ou direto no painel do PocketBase): fica no Histórico e avisa no ntfy.
 */
onRecordAfterDeleteSuccess((e) => {
	const st = e.record.getString('status');
	if (st === 'agendado' || st === 'enviando' || st === 'erro') {
		const u = require(`${__hooks}/lib/util.js`);
		u.auditar(e.app, '', 'post.apagado', `Post "${st}" para ${e.record.getString('agendado_para').slice(0, 16)} apagado do banco (oferta ou grupo removido, ou painel do PocketBase).`, e.record.id);
		require(`${__hooks}/lib/ntfy.js`).enviar(e.app, 'erros', 'Post da fila apagado', 'Um post agendado foi apagado do banco, sem passar pela Programação.', {
			prioridade: 4,
			tags: ['warning'],
			caminho: '/historico'
		});
	}
	e.next();
}, 'posts');

/** Editar texto/horário, cancelar, reenviar ou mandar agora. */
routerAdd('POST', '/api/app/posts/{id}/acao', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const p = e.app.findRecordById('posts', e.request.pathValue('id'));
	const grupo = e.app.findRecordById('grupos', p.getString('grupo'));
	if (!require(`${__hooks}/lib/fila.js`).podeUsarGrupo(user, grupo)) throw new ForbiddenError('Sem permissão neste grupo.');
	const st = p.getString('status');
	let precoAceito = 0;
	let textoAtualizado = false;
	switch (b.acao) {
		case 'editar': {
			if (st !== 'agendado' && st !== 'erro') throw new BadRequestError('Só dá para editar posts que ainda não saíram.');
			if (b.texto !== undefined) {
				const t = String(b.texto || '').trim();
				if (!t) throw new BadRequestError('Texto vazio.');
				p.set('texto', t);
				p.set('texto_base', ''); // editado à mão: vale o texto como está
				try {
					p.set('preco_texto', e.app.findRecordById('ofertas', p.getString('oferta')).getFloat('preco'));
				} catch (_) {}
			}
			if (b.agendado_para) {
				const d = new Date(b.agendado_para);
				if (isNaN(d.getTime())) throw new BadRequestError('Data/hora inválida.');
				p.set('agendado_para', u.dataPB(d));
			}
			if (st === 'erro') {
				p.set('status', 'agendado');
				p.set('tentativas', 0);
				p.set('erro', '');
			}
			break;
		}
		case 'cancelar':
			if (st !== 'agendado' && st !== 'erro') throw new BadRequestError('Este post não pode mais ser cancelado.');
			p.set('status', 'cancelado');
			p.set('cancelado_por', user.id);
			p.set('cancelado_em', u.dataPB(new Date()));
			p.set('motivo_cancelamento', String(b.motivo || '').trim().slice(0, 300));
			if (user.getString('role') !== 'dono') {
				// alguém da equipe cancelou: o dono fica sabendo
				let titulo = '';
				try {
					titulo = e.app.findRecordById('ofertas', p.getString('oferta')).getString('titulo');
				} catch (_) {}
				const motivo = p.getString('motivo_cancelamento');
				require(`${__hooks}/lib/ntfy.js`).enviar(
					e.app,
					'erros',
					'Post cancelado',
					`${user.getString('name') || user.getString('email')} cancelou em ${grupo.getString('nome')}: ${titulo.slice(0, 80)}${motivo ? ' — ' + motivo : ''}`,
					{ prioridade: 3, tags: ['no_entry'], caminho: '/fila?aba=cancelado' }
				);
			}
			break;
		case 'agora':
			if (st !== 'agendado' && st !== 'erro' && st !== 'cancelado') throw new BadRequestError('Este post já foi enviado.');
			{
				// limite do dia cheio: pergunta (ou aplica a decisão já tomada)
				const fila = require(`${__hooks}/lib/fila.js`);
				const cfgL = u.config(e.app);
				const agora = new Date();
				const lim = fila.limiteNoDia(cfgL, agora, false);
				let quando = agora;
				if (lim && fila.ocupadosNoDia(e.app, agora, [p.id]) >= lim) {
					const sugestao = fila.encaixarNoLimite(e.app, grupo, cfgL, agora, [p.id]);
					if (b.limite === 'ignorar') p.set('ignorar_limite', true);
					else if (b.limite === 'ajustar') quando = sugestao;
					else {
						let titulo = '';
						try {
							titulo = e.app.findRecordById('ofertas', p.getString('oferta')).getString('titulo');
						} catch (_) {}
						return e.json(200, {
							confirmar_limite: fila.resumoLimite(e.app, [{ titulo: titulo.slice(0, 90), grupo: grupo.getString('nome'), pedido: u.dataPB(agora), sugestao: u.dataPB(sugestao), limite: lim, fixo: true }])
						});
					}
				}
				p.set('agendado_para', u.dataPB(quando));
				// barrado porque o preço mudou e a pessoa mandou enviar mesmo assim: aceita o preço atual
				// (senão a conferência compara de novo com o preço antigo do texto e barra outra vez)
				if (st === 'erro' && /O preço (subiu|mudou)/.test(p.getString('erro'))) {
					try {
						const of = e.app.findRecordById('ofertas', p.getString('oferta'));
						const precoAgora = of.getFloat('preco');
						if (precoAgora > 0) {
							p.set('preco_texto', precoAgora);
							precoAceito = precoAgora;
							const base = p.getString('texto_base');
							if (base) {
								const linkRec = e.app.findRecordById('links', p.getString('link'));
								p.set('texto', fila.renderizarPost(of, base, fila.urlDoLink(e.app, linkRec)));
								textoAtualizado = true;
							}
						}
					} catch (_) {}
				}
			}
			p.set('status', 'agendado');
			p.set('tentativas', 0);
			p.set('erro', '');
			p.set('cancelado_por', '');
			p.set('cancelado_em', '');
			p.set('motivo_cancelamento', '');
			break;
		case 'reenviar':
			if (st !== 'enviado') throw new BadRequestError('Só posts já enviados podem ser reenviados.');
			{
				const novo = new Record(p.collection());
				for (const c of ['oferta', 'grupo', 'modelo', 'texto', 'link', 'texto_base', 'variacao', 'preco_texto']) novo.set(c, p.get(c));
				novo.set('agendado_para', u.dataPB(new Date()));
				novo.set('status', 'agendado');
				novo.set('tentativas', 0);
				novo.set('criado_por', user.id);
				novo.set('forcado', true); // reenvio pedido: a rede de segurança contra repetição não barra
				e.app.save(novo);
				u.auditar(e.app, user.id, 'post.reenviar', grupo.getString('nome'), novo.id);
				return e.json(200, { ok: true, id: novo.id });
			}
		default:
			throw new BadRequestError('Ação inválida.');
	}
	e.app.save(p);
	let desc = grupo.getString('nome');
	try {
		desc += ' · ' + e.app.findRecordById('ofertas', p.getString('oferta')).getString('titulo').slice(0, 120);
	} catch (_) {}
	if (b.acao === 'cancelar' && p.getString('motivo_cancelamento')) desc += ' — motivo: ' + p.getString('motivo_cancelamento');
	u.auditar(e.app, user.id, 'post.' + b.acao, desc, p.id);
	// cancelou o último post da oferta (nada agendado nem enviado): ela volta para "Novas"
	let voltouParaNovas = false;
	if (b.acao === 'cancelar') {
		try {
			const outros = e.app.countRecords('posts', $dbx.exp("oferta = {:o} AND status IN ('agendado', 'enviando', 'enviado')", { o: p.getString('oferta') }));
			const of = e.app.findRecordById('ofertas', p.getString('oferta'));
			if (!outros && of.getString('status') === 'aprovada') {
				of.set('status', 'nova');
				e.app.save(of);
				voltouParaNovas = true;
			}
		} catch (_) {}
	}
	return e.json(200, { ok: true, voltou_para_novas: voltouParaNovas, preco_aceito: precoAceito, texto_atualizado: textoAtualizado });
});

/**
 * Situação da fila: quantos posts passaram do horário sem sair e por quê
 * (envio pausado, WhatsApp fora, limite do dia). Mostrado na Programação.
 */
routerAdd('GET', '/api/app/fila/situacao', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const cfg = u.config(e.app);
	const atrasados = e.app.countRecords('posts', $dbx.exp("status = 'agendado' AND agendado_para <= {:d}", { d: u.dataPB(Date.now() - 10 * 60000) }));
	let motivo = '';
	let causa = '';
	if (cfg.getBool('envio_pausado')) {
		causa = 'pausado';
		motivo = 'Os envios estão pausados — nada sai até retomar.';
	} else {
		let st = 'OFFLINE';
		try {
			st = require(`${__hooks}/lib/waha.js`).status(e.app).status;
		} catch (_) {}
		if (st !== 'WORKING') {
			causa = 'whatsapp';
			motivo = 'O WhatsApp não está conectado. Posts atrasados mais de 3 horas viram "Com erro".';
		}
	}
	// limite do dia (configuração, plano ou aquecimento de número novo)
	const fila = require(`${__hooks}/lib/fila.js`);
	const limite = fila.limiteDiario(cfg, false);
	const amanha = new Date();
	amanha.setHours(24, 0, 0, 0);
	const remarcados = e.app.countRecords('posts', $dbx.exp("status = 'agendado' AND agendado_para >= {:a} AND erro LIKE {:t}", { a: u.dataPB(amanha), t: 'Limite de %' }));
	// fila além da capacidade: dias com mais posts do que o limite deixa sair
	let excedentes = 0;
	if (limite > 0) {
		const dia = new Date();
		dia.setHours(0, 0, 0, 0);
		for (let k = 0; k < 14; k++) {
			const lim = fila.limiteNoDia(cfg, dia, false);
			const n = fila.ocupadosNoDia(e.app, dia);
			if (lim && n > lim) excedentes += n - lim;
			dia.setDate(dia.getDate() + 1);
		}
	}
	let enviadosHoje = 0;
	try {
		enviadosHoje = fila.enviadosHoje(e.app);
	} catch (_) {}
	const aquecendo = cfg.getBool('aquecimento_ativo') && !!cfg.getString('aquecimento_inicio') && limite < (cfg.getInt('envio_max_dia') || 1e9);
	if (!causa && limite > 0 && enviadosHoje >= limite) {
		causa = 'limite';
		motivo = `Limite de ${limite} posts por dia atingido${aquecendo ? ' (aquecimento do número novo — sobe a cada dia)' : ''}. Os que faltavam foram para os próximos dias.`;
	}
	return e.json(200, { atrasados, causa, motivo, limite, enviados_hoje: enviadosHoje, remarcados, excedentes, aquecendo });
});

/** Redistribui a fila pela capacidade diária do número (o que não cabe vai para os próximos dias). */
routerAdd('POST', '/api/app/fila/reorganizar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const movidos = require(`${__hooks}/lib/fila.js`).reorganizarPeloLimite(e.app);
	u.auditar(e.app, user.id, 'fila.reorganizar', `${movidos} post(s) remarcados para caber no limite diário`, '');
	return e.json(200, { movidos });
});
