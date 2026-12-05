/// <reference path="../pb_data/types.d.ts" />

/**
 * Rotas do Afiliados Hub. Cada handler roda numa VM própria, por isso os
 * `require` ficam dentro dos handlers.
 *
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- plataformas

routerAdd('GET', '/api/app/plataformas', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const cfg = u.config(e.app);
	const ok = {
		shopee: !!(cfg.getString('shopee_app_id') && u.segredo(e.app, 'shopee_secret')),
		mercadolivre: require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(e.app) && !!cfg.getString('ml_matt_word'),
		amazon: require(`${__hooks}/lib/plataformas/amazon.js`).configurada(e.app)
	};
	return e.json(
		200,
		reg.CATALOGO.map((p) => Object.assign({}, p, { configurada: !!ok[p.id] }))
	);
});

/** Busca manual de ofertas (grava as que passam nos filtros). */
routerAdd('POST', '/api/app/ofertas/buscar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const pid = b.plataforma || 'shopee';
	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(pid);
	const filtros = ofertas.filtrosDaConfig(u.config(e.app), {
		descontoMin: b.desconto_min != null ? b.desconto_min : null,
		comissaoMin: b.comissao_min != null ? b.comissao_min : null
	});
	const catShopee = pid === 'shopee' && /^\d+$/.test(String(b.shopee_cat || '')) ? String(b.shopee_cat) : '';
	// meta: busca página após página até juntar `minimo` ofertas que passam nos filtros
	const minimo = Math.min(200, Math.max(1, Number(b.minimo || 50)));
	const maxPaginas = pid === 'mercadolivre' || pid === 'amazon' ? 10 : 20;
	const extra = { origem: 'busca', palavra: b.palavra || '', usuario: user.id, categoria: b.categoria || '' };
	const total = { novas: 0, atualizadas: 0, ignoradas: 0, motivos: {}, ids: [] };
	const info = catShopee ? plat.infoCategoria(catShopee) : null;
	let recebidas = 0;
	let temMais = false;
	let paginas = 0;
	let porNome = false;
	let erroNoMeio = '';
	let falhasTermo = 0;
	let tentouSubs = false;
	// termos: a palavra digitada; se a Shopee não aceitar o filtro de categoria e não houver palavra,
	// busca pelo nome de cada subcategoria (categoria inteira) ou da própria subcategoria
	let termos = [String(b.palavra || '')];
	let idx = 0;
	let pg = Math.max(1, Number(b.pagina || 1));
	let limitePaginas = maxPaginas;
	while (paginas < limitePaginas) {
		let parte;
		try {
			parte = plat.buscarOfertas(e.app, { palavra: termos[idx], ordem: b.ordem, pagina: pg, limite: 50, categoria: catShopee, nomeCategoria: info ? info.nome : '' });
		} catch (err) {
			// categoria inteira sem palavra: se a Shopee recusar o nome da categoria, tenta as subcategorias
			if (!paginas && !b.palavra && info && info.subs.length && !tentouSubs) {
				tentouSubs = true;
				console.log('[busca] categoria recusada, tentando pelas subcategorias:', String((err && err.message) || err));
				termos = info.subs.slice();
				porNome = true;
				limitePaginas = maxPaginas + 10;
				idx = 0;
				pg = 1;
				falhasTermo = 0;
				continue;
			}
			// subcategorias: uma que falha não derruba as outras
			if (termos.length > 1 && idx < termos.length - 1) {
				falhasTermo++;
				idx++;
				pg = 1;
				continue;
			}
			// já trouxe alguma coisa: uma página que falha no meio (a Shopee responde "System Error" em páginas
			// fundas) não joga fora o que foi gravado — para aqui e avisa
			if (!paginas) throw err;
			erroNoMeio = String((err && err.message) || err).slice(0, 160);
			console.log('[busca] parou na página', pg, erroNoMeio);
			break;
		}
		paginas++;
		if (parte.filtroPorNome && !porNome) {
			porNome = true;
			if (!b.palavra && info && info.subs.length) {
				termos = [info.nome].concat(info.subs);
				limitePaginas = maxPaginas + 10;
			}
		}
		recebidas += parte.ofertas.length;
		const g = ofertas.gravarBusca(e.app, parte.ofertas, filtros, extra);
		total.novas += g.novas;
		total.atualizadas += g.atualizadas;
		total.ignoradas += g.ignoradas;
		for (const k of Object.keys(g.motivos)) total.motivos[k] = (total.motivos[k] || 0) + g.motivos[k];
		for (const id of g.ids) total.ids.push(id);
		temMais = parte.temMais;
		if (total.novas + total.atualizadas >= minimo) break;
		if (!temMais) {
			if (idx < termos.length - 1) {
				idx++;
				pg = 1;
				continue;
			}
			break;
		}
		pg++;
		sleep(300); // gentil com a API
	}
	const nomeCat = info ? info.titulo : '';
	u.auditar(e.app, user.id, 'oferta.buscar', `"${b.palavra || ''}"${nomeCat ? ' em ' + nomeCat : ''}: ${total.novas} novas, ${total.atualizadas} atualizadas`, '');
	return e.json(
		200,
		Object.assign({ temMais, recebidas, paginas, minimo, categoria_nome: nomeCat, categoria_por_nome: porNome, motivos_texto: ofertas.resumoMotivos(total.motivos), parou_por_erro: erroNoMeio }, total)
	);
});

/** Categorias da Shopee para o filtro da busca. */
routerAdd('GET', '/api/app/shopee/categorias', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e, ['dono', 'editor']);
	return e.json(200, require(`${__hooks}/lib/plataformas/shopee.js`).categorias());
});

/** Cola um link de produto → consulta a plataforma e grava a oferta. */
routerAdd('POST', '/api/app/ofertas/importar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const id = reg.detectar(b.url);
	if (!id) throw new BadRequestError('Link não reconhecido. Por enquanto: Shopee, Mercado Livre e Amazon.');
	const dados = reg.obter(id).importarPorLink(e.app, b.url);
	const r = require(`${__hooks}/lib/ofertas.js`).gravar(e.app, dados, { origem: 'link', usuario: user.id, status: 'nova' });
	u.auditar(e.app, user.id, 'oferta.importar', dados.titulo.slice(0, 120), r.rec.id);
	return e.json(200, { id: r.rec.id, nova: r.nova });
});

/** Atualiza preço/dados de uma oferta direto na plataforma. */
routerAdd('POST', '/api/app/ofertas/{id}/atualizar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono', 'editor']);
	const rec = e.app.findRecordById('ofertas', e.request.pathValue('id'));
	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(rec.getString('plataforma'));
	const dados = plat.produto(e.app, rec.getString('item_id'), rec.getString('shop_id'));
	require(`${__hooks}/lib/ofertas.js`).gravar(e.app, dados, {});
	return e.json(200, { ok: true });
});

/** Marca/desmarca "estou editando" (aviso para a equipe). */
routerAdd('POST', '/api/app/ofertas/{id}/editando', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const rec = e.app.findRecordById('ofertas', e.request.pathValue('id'));
	const atual = rec.getString('editando_por');
	const ate = u.lerData(rec, 'editando_ate');
	const ocupado = atual && atual !== user.id && ate && ate > new Date();
	if (b.ligar) {
		if (ocupado) {
			let nome = 'Outra pessoa';
			try {
				nome = e.app.findRecordById('users', atual).getString('name') || nome;
			} catch (_) {}
			return e.json(200, { ok: false, por: nome });
		}
		rec.set('editando_por', user.id);
		rec.set('editando_ate', u.dataPB(Date.now() + 5 * 60000));
	} else if (!atual || atual === user.id) {
		rec.set('editando_por', '');
		rec.set('editando_ate', '');
	}
	e.app.save(rec);
	return e.json(200, { ok: true });
});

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
	return e.json(200, { ok: true, voltou_para_novas: voltouParaNovas });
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

// ---------------------------------------------------------------- whatsapp

routerAdd('GET', '/api/app/whatsapp/status', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	try {
		return e.json(200, require(`${__hooks}/lib/waha.js`).status(e.app, require(`${__hooks}/lib/util.js`).sessaoPedida(e)));
	} catch (err) {
		return e.json(200, { status: 'OFFLINE', erro: String(err.message || err) });
	}
});

routerAdd('POST', '/api/app/whatsapp/iniciar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const r = require(`${__hooks}/lib/waha.js`).iniciar(e.app, require(`${__hooks}/lib/util.js`).sessaoPedida(e));
	u.auditar(e.app, user.id, 'whatsapp.iniciar', r.status, '');
	return e.json(200, r);
});

routerAdd('GET', '/api/app/whatsapp/qr', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/waha.js`).qr(e.app, require(`${__hooks}/lib/util.js`).sessaoPedida(e)));
});

/** Código de pareamento: conecta digitando um código no celular, sem ler o QR. */
routerAdd('POST', '/api/app/whatsapp/codigo', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const r = require(`${__hooks}/lib/waha.js`).codigoPareamento(e.app, u.sessaoPedida(e), u.corpo(e).telefone);
	u.auditar(e.app, user.id, 'whatsapp.codigo', 'Código de pareamento pedido para +' + r.telefone.slice(0, 4) + '…' + r.telefone.slice(-2), '');
	return e.json(200, r);
});

routerAdd('POST', '/api/app/whatsapp/sair', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	require(`${__hooks}/lib/waha.js`).sair(e.app, require(`${__hooks}/lib/util.js`).sessaoPedida(e));
	u.auditar(e.app, user.id, 'whatsapp.sair', '', '');
	return e.json(200, { ok: true });
});

/** Traz os grupos/canais da conta conectada (novos nascem desativados). */
/** Liga/desliga o número reserva (segunda sessão do WAHA). */
routerAdd('POST', '/api/app/whatsapp/reserva', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const ligar = !!u.corpo(e).ligar;
	if (ligar) require(`${__hooks}/lib/plano.js`).exigirRecurso('reserva', 'O número reserva');
	const cfg = u.config(e.app);
	if (!ligar && cfg.getString('waha_sessao_reserva')) {
		try {
			require(`${__hooks}/lib/waha.js`).sair(e.app, cfg.getString('waha_sessao_reserva'));
		} catch (_) {}
	}
	cfg.set('waha_sessao_reserva', ligar ? 'reserva' : '');
	cfg.set('wa_reserva_status', '');
	e.app.save(cfg);
	u.auditar(e.app, user.id, 'whatsapp.reserva', ligar ? 'Número reserva ligado' : 'Número reserva desligado', '');
	return e.json(200, { ok: true, sessao: cfg.getString('waha_sessao_reserva') });
});

routerAdd('POST', '/api/app/whatsapp/sincronizar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const lista = require(`${__hooks}/lib/waha.js`).listarChats(e.app);
	const col = e.app.findCollectionByNameOrId('grupos');
	const vistos = {};
	let novos = 0;
	for (const c of lista) {
		vistos[c.chat_id] = true;
		let rec;
		try {
			rec = e.app.findFirstRecordByFilter('grupos', 'chat_id = {:c}', { c: c.chat_id });
		} catch (_) {
			rec = new Record(col);
			rec.set('chat_id', c.chat_id);
			rec.set('ativo', false);
			novos++;
		}
		rec.set('nome', c.nome);
		rec.set('tipo', c.tipo);
		rec.set('sumiu', false);
		e.app.save(rec);
	}
	// grupos que a conta não enxerga mais (saiu/foi removida) ficam marcados
	for (const g of e.app.findRecordsByFilter('grupos', '', '', 1000, 0)) {
		if (!vistos[g.getString('chat_id')] && !g.getBool('sumiu')) {
			g.set('sumiu', true);
			e.app.save(g);
		}
	}
	u.auditar(e.app, user.id, 'whatsapp.sincronizar', `${lista.length} chats, ${novos} novos`, '');
	return e.json(200, { total: lista.length, novos });
});

/** Adiciona um canal pelo link de convite (já ativo — o canal costuma ser a via principal). */
routerAdd('POST', '/api/app/whatsapp/canal', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const c = require(`${__hooks}/lib/waha.js`).canalPorConvite(e.app, u.corpo(e).link);
	if (!c.podePostar) {
		throw new BadRequestError('A conta conectada não é dona nem admin deste canal — o WhatsApp não deixa postar. Adicione o número como admin do canal.');
	}
	let rec;
	try {
		rec = e.app.findFirstRecordByFilter('grupos', 'chat_id = {:c}', { c: c.chat_id });
	} catch (_) {
		rec = new Record(e.app.findCollectionByNameOrId('grupos'));
		rec.set('chat_id', c.chat_id);
	}
	rec.set('nome', c.nome);
	rec.set('tipo', 'canal');
	if (/whatsapp\.com\/channel\//i.test(String(u.corpo(e).link || ''))) rec.set('convite', String(u.corpo(e).link).trim());
	const plano = require(`${__hooks}/lib/plano.js`).atual();
	const ativos = e.app.countRecords('grupos', $dbx.exp('ativo = 1 AND chat_id != {:c}', { c: c.chat_id }));
	rec.set('ativo', !(plano.max_canais && ativos >= plano.max_canais));
	rec.set('sumiu', false);
	e.app.save(rec);
	u.auditar(e.app, user.id, 'whatsapp.canal', c.nome, rec.id);
	return e.json(200, { id: rec.id, nome: c.nome, chat_id: c.chat_id, ativo: rec.getBool('ativo') });
});

// ---------------------------------------------------------------- relâmpago (explorar ofertas sem gravar)

/**
 * Explora ofertas da Shopee com os filtros da tela "Relâmpago" (estilo Oferta
 * Relâmpago do app): nada é gravado até a equipe escolher. A API de afiliados
 * não tem uma lista própria de Oferta Relâmpago; usa a busca de ofertas e o fim
 * da promoção de cada item (periodEndTime) para o "termina hoje".
 */
routerAdd('POST', '/api/app/shopee/explorar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter('shopee');
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const ordemApi = b.ordem === 'maior_desconto' ? 'mais_vendidos' : b.ordem || 'mais_vendidos';
	const paginas = Math.min(5, Math.max(1, Number(b.paginas || 3)));
	// categoria da própria Shopee (productCatId): a loja já devolve só produtos dela
	const catShopee = /^\d+$/.test(String(b.shopee_cat || '')) ? String(b.shopee_cat) : '';
	const infoCat = catShopee ? plat.infoCategoria(catShopee) : null;
	// palavras: a digitada, ou as de busca da categoria escolhida (ou destaques)
	let palavras = [String(b.palavra || '').trim()].filter(Boolean);
	// com categoria da Shopee, a categoria do app escolhida só diz em qual canal as ofertas entram
	let daCategoria = !!(catShopee && b.categoria);
	if (!palavras.length && b.categoria && !catShopee) {
		try {
			palavras = e.app
				.findRecordById('categorias', b.categoria)
				.getString('busca_palavras')
				.split(/[\n,]/)
				.map((x) => x.trim())
				.filter(Boolean)
				.slice(0, 5);
			daCategoria = palavras.length > 0;
		} catch (_) {}
	}
	if (!palavras.length) palavras = [''];
	const vistos = {};
	const lista = [];
	let porNome = false;
	for (const palavra of palavras) {
		for (let pg = 1; pg <= paginas; pg++) {
			let r;
			try {
				r = plat.buscarOfertas(e.app, { palavra, ordem: ordemApi, pagina: pg, limite: 50, categoria: catShopee, nomeCategoria: infoCat ? infoCat.nome : '' });
			} catch (err) {
				if (!lista.length) throw err;
				console.log('[relâmpago] parou na página', pg, String((err && err.message) || err));
				break; // já tem resultado: uma página funda que falha não derruba a busca
			}
			if (r.filtroPorNome) porNome = true;
			for (const o of r.ofertas) {
				if (!vistos[o.item_id]) {
					vistos[o.item_id] = true;
					lista.push(o);
				}
			}
			if (!r.temMais) break;
		}
	}
	const agora = Date.now();
	const fimDoDia = new Date();
	fimDoDia.setHours(23, 59, 59, 999);
	const n = (v) => Number(v || 0);
	const filtrados = lista.filter((o) => {
		if (n(o.desconto) < n(b.desconto_min)) return false;
		if (n(b.preco_min) && n(o.preco) < n(b.preco_min)) return false;
		if (n(b.preco_max) && n(o.preco) > n(b.preco_max)) return false;
		if (n(o.comissao_taxa) < n(b.comissao_min)) return false;
		if (n(b.nota_min) && n(o.avaliacao) < n(b.nota_min)) return false;
		if (b.so_oficiais && !o.loja_oficial) return false;
		if (b.termina_hoje && !(o.oferta_fim && o.oferta_fim > agora && o.oferta_fim <= fimDoDia.getTime())) return false;
		return true;
	});
	const existentes = {};
	for (const o of filtrados) {
		try {
			existentes[o.item_id] = e.app.findFirstRecordByFilter('ofertas', "plataforma = 'shopee' && item_id = {:i}", { i: o.item_id }).getString('status');
		} catch (_) {}
	}
	const cats = {};
	const saida = [];
	for (const o of filtrados) {
		const cat = ofertas.categoriaAutomatica(e.app, o.titulo, o.shopee_cats);
		// categoria escolhida: se a busca usou as palavras dela, tudo conta como dela; senão filtra pela classificação
		if (b.categoria && !daCategoria && cat !== b.categoria) continue;
		const catFinal = daCategoria ? b.categoria : cat || '';
		if (catFinal && cats[catFinal] === undefined) {
			try {
				cats[catFinal] = e.app.findRecordById('categorias', catFinal).getString('nome');
			} catch (_) {
				cats[catFinal] = '';
			}
		}
		saida.push(Object.assign({}, o, { categoria: catFinal, categoria_nome: cats[catFinal] || '', ja_existe: existentes[o.item_id] || '' }));
	}
	const ord = {
		maior_desconto: (x, y) => n(y.desconto) - n(x.desconto),
		maior_comissao: (x, y) => n(y.comissao_valor) - n(x.comissao_valor),
		menor_preco: (x, y) => n(x.preco) - n(y.preco),
		mais_vendidos: (x, y) => n(y.vendas) - n(x.vendas),
		termina_logo: (x, y) => (x.oferta_fim || 9e15) - (y.oferta_fim || 9e15)
	}[b.ordem] || ((x, y) => n(y.vendas) - n(x.vendas));
	saida.sort(ord);
	return e.json(200, { total: saida.length, analisadas: lista.length, ofertas: saida.slice(0, 120), categoria_shopee: infoCat ? infoCat.titulo : '', categoria_por_nome: porNome });
});

/** Grava as ofertas escolhidas no explorador (consulta cada item de novo na Shopee). */
routerAdd('POST', '/api/app/shopee/importar-itens', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const plat = require(`${__hooks}/lib/plataformas/shopee.js`);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const ids = [];
	const avisos = [];
	for (const it of (Array.isArray(b.itens) ? b.itens : []).slice(0, 60)) {
		try {
			const dados = plat.produtoOuNulo(e.app, String(it.item_id), String(it.shop_id));
			if (!dados) {
				avisos.push(`Item ${it.item_id} saiu do programa de afiliados.`);
				continue;
			}
			const r = ofertas.gravar(e.app, dados, { origem: 'busca', palavra: 'relâmpago', usuario: user.id, categoria: it.categoria || '' });
			if (!r.nova && it.categoria && !r.rec.getString('categoria')) {
				r.rec.set('categoria', it.categoria);
				e.app.save(r.rec);
			}
			ids.push(r.rec.id);
		} catch (err) {
			avisos.push(String((err && err.message) || err).slice(0, 150));
		}
	}
	u.auditar(e.app, user.id, 'oferta.relampago', `${ids.length} oferta(s) importada(s)`, '');
	return e.json(200, { ids, avisos });
});

/**
 * Ações em várias ofertas de uma vez (tela Ofertas → marcar → Excluir/Descartar).
 * Excluir apaga de vez (se a oferta aparecer de novo numa busca, volta como Nova);
 * oferta que já tem post agendado ou enviado não é apagada, para não sumir com a
 * programação, o histórico e os cliques — essas podem ser descartadas.
 * Descartar: fica em "Descartadas" e as buscas não a trazem de volta como Nova.
 */
routerAdd('POST', '/api/app/ofertas/lote', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const acao = String(b.acao || '');
	if (acao !== 'excluir' && acao !== 'descartar') throw new BadRequestError('Ação inválida.');
	const vistos = {};
	const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((id) => /^[a-z0-9]{15}$/.test(id) && !vistos[id] && (vistos[id] = true));
	if (!ids.length) throw new BadRequestError('Selecione ao menos uma oferta.');
	if (ids.length > 1000) throw new BadRequestError('No máximo 1000 ofertas por vez.');
	let feitas = 0;
	const mantidas = [];
	e.app.runInTransaction((tx) => {
		for (const id of ids) {
			let rec;
			try {
				rec = tx.findRecordById('ofertas', id);
			} catch (_) {
				continue; // já não existe
			}
			if (acao === 'descartar') {
				if (rec.getString('status') !== 'descartada') {
					rec.set('status', 'descartada');
					tx.save(rec);
				}
				feitas++;
				continue;
			}
			let post = null;
			try {
				post = tx.findFirstRecordByFilter('posts', "oferta = {:o} && (status = 'agendado' || status = 'enviando' || status = 'enviado')", { o: id });
			} catch (_) {}
			if (post) {
				mantidas.push({ id, titulo: rec.getString('titulo').slice(0, 80), status: post.getString('status') });
				continue;
			}
			tx.delete(rec);
			feitas++;
		}
	});
	u.auditar(
		e.app,
		user.id,
		acao === 'excluir' ? 'oferta.excluir' : 'oferta.descartar',
		`${feitas} oferta(s) ${acao === 'excluir' ? 'excluída(s)' : 'descartada(s)'}` + (mantidas.length ? `, ${mantidas.length} mantida(s) por ter post agendado/enviado` : ''),
		''
	);
	return e.json(200, { feitas, mantidas: mantidas.length, exemplos: mantidas.slice(0, 5) });
});

/** Pesquisa avançada: consulta as lojas com várias condições, sem gravar. */
routerAdd('POST', '/api/app/pesquisa', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono', 'editor']);
	return e.json(200, require(`${__hooks}/lib/pesquisa.js`).pesquisar(e.app, u.corpo(e)));
});

/** Grava os produtos marcados na pesquisa avançada (depois a tela pode agendar os ids). */
routerAdd('POST', '/api/app/pesquisa/importar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const r = require(`${__hooks}/lib/pesquisa.js`).importar(e.app, user, b.itens, { categoria: b.categoria, palavra: b.palavra });
	u.auditar(e.app, user.id, 'oferta.pesquisa', `${r.ids.length} produto(s) importado(s) da pesquisa avançada (${r.novas} novo(s))`, '');
	return e.json(200, r);
});

// ---------------------------------------------------------------- agente de IA

/** Situação do agente: cobertura da fila de cada canal, última e próxima execução. */
routerAdd('GET', '/api/app/agente', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e);
	return e.json(200, require(`${__hooks}/lib/agente.js`).situacao(e.app));
});

/**
 * "Rodar agora" / "Simular agora": só registra o pedido; o cron de 1 minuto
 * executa (as chamadas de IA e das lojas podem levar minutos) e o diário mostra.
 */
routerAdd('POST', '/api/app/agente/rodar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('agente', 'O agente de IA');
	const modo = u.corpo(e).modo === 'simular' ? 'simular' : 'executar';
	const cfg = u.config(e.app);
	cfg.set('agente_pedido', u.dataPB(new Date()));
	cfg.set('agente_pedido_modo', modo);
	e.app.save(cfg);
	u.auditar(e.app, user.id, 'agente.rodar', modo === 'simular' ? 'Pediu uma simulação do agente' : 'Pediu uma execução do agente', '');
	return e.json(200, { ok: true, modo });
});

// ---------------------------------------------------------------- fontes (canais que a conta segue)

routerAdd('GET', '/api/app/fontes/seguidos', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const ja = {};
	for (const f of e.app.findRecordsByFilter('fontes', '', '', 500, 0)) ja[f.getString('chat_id')] = true;
	const lista = require(`${__hooks}/lib/waha.js`)
		.canaisSeguidos(e.app)
		.filter((c) => !ja[c.chat_id]);
	return e.json(200, lista);
});

/** Adiciona uma fonte: { chat_id, nome } de um canal seguido, ou { link } de convite. */
routerAdd('POST', '/api/app/fontes', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('fontes', 'Ler ofertas de canais seguidos');
	const b = u.corpo(e);
	let chat = String(b.chat_id || '').trim();
	let nome = String(b.nome || '').trim();
	let tipo = /@g\.us$/.test(chat) ? 'grupo' : 'canal';
	if (b.link) {
		const c = require(`${__hooks}/lib/waha.js`).canalPorConvite(e.app, b.link);
		chat = c.chat_id;
		nome = c.nome;
		tipo = 'canal';
	}
	if (!/^[\w.-]+@(newsletter|g\.us)$/.test(chat)) throw new BadRequestError('Canal ou grupo inválido.');
	if (e.app.countRecords('grupos', $dbx.exp('chat_id = {:c} AND ativo = 1', { c: chat }))) {
		throw new BadRequestError('Este chat é um destino seu (recebe ofertas) — não pode ser fonte ao mesmo tempo.');
	}
	let rec;
	try {
		rec = e.app.findFirstRecordByFilter('fontes', 'chat_id = {:c}', { c: chat });
	} catch (_) {
		rec = new Record(e.app.findCollectionByNameOrId('fontes'));
		rec.set('chat_id', chat);
		rec.set('importadas', 0);
	}
	rec.set('nome', nome || chat);
	rec.set('tipo', tipo);
	rec.set('ativa', true);
	if (b.categoria !== undefined) rec.set('categoria', b.categoria || '');
	e.app.save(rec);
	u.auditar(e.app, user.id, 'fonte.adicionar', rec.getString('nome'), rec.id);
	return e.json(200, { id: rec.id, nome: rec.getString('nome') });
});

routerAdd('POST', '/api/app/fontes/{id}/ler', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('fontes', 'Ler ofertas de canais seguidos');
	const f = e.app.findRecordById('fontes', e.request.pathValue('id'));
	const r = require(`${__hooks}/lib/fontes.js`).lerFonte(e.app, f);
	let agendados = 0;
	if (r.ids.length) agendados = require(`${__hooks}/lib/auto.js`).rodar(e.app, r.ids).agendados;
	u.auditar(e.app, user.id, 'fonte.ler', `${f.getString('nome')}: ${r.importadas} nova(s)`, f.id);
	return e.json(200, { importadas: r.importadas, ignoradas: r.ignoradas, repetidas: r.repetidas, erros: r.erros, agendados });
});

// ---------------------------------------------------------------- configurações / segredos

routerAdd('GET', '/api/app/segredos', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, { shopee_secret: !!u.segredo(e.app, 'shopee_secret'), ntfy_token: !!u.segredo(e.app, 'ntfy_token'), ia_key: !!u.segredo(e.app, 'ia_key'), gemini_key: !!u.segredo(e.app, 'gemini_key'), openai_key: !!u.segredo(e.app, 'openai_key'), openrouter_key: !!u.segredo(e.app, 'openrouter_key'), ml_client_secret: !!u.segredo(e.app, 'ml_client_secret'), amazon_secret: !!u.segredo(e.app, 'amazon_secret') });
});

routerAdd('POST', '/api/app/segredos', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const b = u.corpo(e);
	if (b.shopee_secret !== undefined) {
		u.salvarSegredo(e.app, 'shopee_secret', String(b.shopee_secret || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Secret da Shopee ' + (b.shopee_secret ? 'alterado' : 'removido'), '');
	}
	if (b.ia_key !== undefined) {
		u.salvarSegredo(e.app, 'ia_key', String(b.ia_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave da IA ' + (b.ia_key ? 'alterada' : 'removida'), '');
	}
	if (b.gemini_key !== undefined) {
		u.salvarSegredo(e.app, 'gemini_key', String(b.gemini_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave do Gemini ' + (b.gemini_key ? 'alterada' : 'removida'), '');
	}
	if (b.openrouter_key !== undefined) {
		u.salvarSegredo(e.app, 'openrouter_key', String(b.openrouter_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave do OpenRouter ' + (b.openrouter_key ? 'alterada' : 'removida'), '');
	}
	if (b.openai_key !== undefined) {
		u.salvarSegredo(e.app, 'openai_key', String(b.openai_key || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Chave da OpenAI (ChatGPT) ' + (b.openai_key ? 'alterada' : 'removida'), '');
	}
	if (b.amazon_secret !== undefined) {
		u.salvarSegredo(e.app, 'amazon_secret', String(b.amazon_secret || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Secret da Creators API da Amazon ' + (b.amazon_secret ? 'alterado' : 'removido'), '');
	}
	if (b.ml_client_secret !== undefined) {
		u.salvarSegredo(e.app, 'ml_client_secret', String(b.ml_client_secret || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Secret do app do Mercado Livre ' + (b.ml_client_secret ? 'alterado' : 'removido'), '');
	}
	if (b.ntfy_token !== undefined) {
		u.salvarSegredo(e.app, 'ntfy_token', String(b.ntfy_token || '').trim());
		u.auditar(e.app, user.id, 'config.segredo', 'Token do ntfy ' + (b.ntfy_token ? 'alterado' : 'removido'), '');
	}
	return e.json(200, { ok: true });
});

/** Modelos do Gemini disponíveis para a chave salva (para escolher em Configurações). */
routerAdd('GET', '/api/app/ia/modelos-gemini', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/ia.js`).modelosGemini(e.app));
});

/** Modelos da OpenAI (ChatGPT) disponíveis para a chave salva. */
routerAdd('GET', '/api/app/ia/modelos-openai', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/ia.js`).modelosOpenAI(e.app));
});

routerAdd('GET', '/api/app/ia/modelos-openrouter', (e) => {
	require(`${__hooks}/lib/util.js`).exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/ia.js`).modelosOpenRouter(e.app));
});

/** Compras fechadas: busca agora o relatório de conversões (padrão: últimos 30 dias). */
routerAdd('POST', '/api/app/vendas/sincronizar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('vendas', 'O relatório de compras fechadas');
	const r = require(`${__hooks}/lib/vendas.js`).sincronizar(e.app, u.corpo(e).dias || 30);
	u.auditar(e.app, user.id, 'vendas.sincronizar', r.mensagem, '');
	return e.json(200, r);
});

routerAdd('POST', '/api/app/ntfy/testar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	require(`${__hooks}/lib/ntfy.js`).enviar(e.app, 'teste', 'Teste de aviso', 'Se você recebeu isto, os avisos estão funcionando. 👍', { forcar: true, tags: ['white_check_mark'] });
	return e.json(200, { ok: true });
});

routerAdd('POST', '/api/app/plataformas/{id}/testar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(e.request.pathValue('id'));
	return e.json(200, plat.testar(e.app));
});

// ---------------------------------------------------------------- Mercado Livre (OAuth + etiqueta)
routerAdd('GET', '/api/app/ml', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const ml = require(`${__hooks}/lib/plataformas/mercadolivre.js`);
	const cfg = u.config(e.app);
	return e.json(200, {
		conectado: ml.conectado(e.app),
		usuario: cfg.getString('ml_usuario'),
		redirect: u.linkBase(e.app) ? ml.redirectUri(e.app) : '',
		tem_secret: !!u.segredo(e.app, 'ml_client_secret'),
		matt_word: cfg.getString('ml_matt_word'),
		matt_tool: cfg.getString('ml_matt_tool')
	});
});

/** Começa a conexão: devolve o endereço da tela de autorização do ML. */
routerAdd('POST', '/api/app/ml/conectar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, { url: require(`${__hooks}/lib/plataformas/mercadolivre.js`).urlConectar(e.app) });
});

/** Volta da autorização do ML (público: o ML redireciona o navegador para cá). */
routerAdd('GET', '/api/app/ml/callback', (e) => {
	const q = e.request.url.query();
	const ml = require(`${__hooks}/lib/plataformas/mercadolivre.js`);
	if (q.get('error')) return e.redirect(302, '/configuracoes?ml=recusado');
	try {
		ml.concluirConexao(e.app, q.get('code'), q.get('state'));
		require(`${__hooks}/lib/util.js`).auditar(e.app, '', 'config.segredo', 'Conectou a conta do Mercado Livre', '');
		return e.redirect(302, '/configuracoes?ml=ok');
	} catch (err) {
		return e.redirect(302, '/configuracoes?ml=erro&msg=' + encodeURIComponent(String((err && err.message) || err).slice(0, 200)));
	}
});

routerAdd('POST', '/api/app/ml/desconectar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	require(`${__hooks}/lib/plataformas/mercadolivre.js`).desconectar(e.app);
	u.auditar(e.app, user.id, 'config.segredo', 'Desconectou a conta do Mercado Livre', '');
	return e.json(200, { ok: true });
});

/** Guarda a etiqueta de afiliado: cola um link do Gerador de links (ou informa os valores). */
routerAdd('POST', '/api/app/ml/etiqueta', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	const b = u.corpo(e);
	let w = String(b.matt_word || '').trim();
	let t = String(b.matt_tool || '').trim();
	if (b.link) {
		const r = require(`${__hooks}/lib/plataformas/mercadolivre.js`).etiquetaDoLink(b.link);
		if (!r || !r.matt_word) throw new BadRequestError('Não achei a etiqueta (matt_word) neste link. Gere um link no Gerador de links do portal de afiliados e cole aqui.');
		w = r.matt_word;
		t = r.matt_tool || t;
	}
	if (w && !/^[A-Za-z0-9_.-]{2,80}$/.test(w)) throw new BadRequestError('Etiqueta (matt_word) inválida.');
	if (t && !/^\d{1,20}$/.test(t)) throw new BadRequestError('matt_tool deve ter só números.');
	const cfg = u.config(e.app);
	cfg.set('ml_matt_word', w);
	cfg.set('ml_matt_tool', t);
	e.app.save(cfg);
	u.auditar(e.app, user.id, 'configuracoes.editar', 'Etiqueta de afiliado do Mercado Livre', '');
	return e.json(200, { matt_word: w, matt_tool: t });
});

/** Roda a busca automática agora (mesma lógica do cron). */
routerAdd('POST', '/api/app/busca-automatica/rodar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const r = require(`${__hooks}/lib/busca.js`).rodar(e.app, true);
	u.auditar(e.app, user.id, 'oferta.busca_automatica', r.mensagem, '');
	return e.json(200, r);
});

// ---------------------------------------------------------------- painel

routerAdd('GET', '/api/app/resumo', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const dias = Math.min(90, Math.max(1, Number(e.request.url.query().get('dias') || 7)));
	const desde = u.dataPB(Date.now() - dias * 86400000);
	const hoje = new Date();
	hoje.setHours(0, 0, 0, 0);
	const amanha = new Date(hoje.getTime() + 86400000);
	const cont = (col, filtro, params) => e.app.countRecords(col, $dbx.exp(filtro, params || {}));

	const porDia = arrayOf(new DynamicModel({ dia: '', total: 0 }));
	e.app
		.db()
		.newQuery("SELECT strftime('%Y-%m-%d', created, 'localtime') AS dia, COUNT(*) AS total FROM cliques WHERE created >= {:d} GROUP BY dia ORDER BY dia")
		.bind({ d: desde })
		.all(porDia);

	const topOfertas = arrayOf(new DynamicModel({ id: '', titulo: '', imagem_url: '', plataforma: '', total: 0 }));
	e.app
		.db()
		.newQuery(
			'SELECT o.id AS id, o.titulo AS titulo, o.imagem_url AS imagem_url, o.plataforma AS plataforma, COUNT(c.id) AS total FROM cliques c JOIN ofertas o ON o.id = c.oferta WHERE c.created >= {:d} GROUP BY o.id ORDER BY total DESC LIMIT 10'
		)
		.bind({ d: desde })
		.all(topOfertas);

	// grupos ativos + desativados que tiveram movimento no período (senão o total não bate)
	const porGrupo = arrayOf(new DynamicModel({ id: '', nome: '', ativo: false, cliques: 0, posts: 0, vendas: 0, comissao: 0 }));
	e.app
		.db()
		.newQuery(
			"SELECT * FROM (SELECT g.id AS id, g.nome AS nome, g.ativo AS ativo, (SELECT COUNT(*) FROM cliques c WHERE c.grupo = g.id AND c.created >= {:d}) AS cliques, (SELECT COUNT(*) FROM posts p WHERE p.grupo = g.id AND p.status = 'enviado' AND p.enviado_em >= {:d}) AS posts, (SELECT COUNT(*) FROM vendas v WHERE v.grupo = g.id AND v.cancelada = 0 AND v.data_compra >= {:d}) AS vendas, (SELECT CAST(ROUND(COALESCE(SUM(v.comissao), 0) * 100) AS INTEGER) FROM vendas v WHERE v.grupo = g.id AND v.cancelada = 0 AND v.data_compra >= {:d}) AS comissao FROM grupos g) WHERE ativo = 1 OR posts > 0 OR cliques > 0 OR vendas > 0 ORDER BY ativo DESC, comissao DESC, cliques DESC, posts DESC"
		)
		.bind({ d: desde })
		.all(porGrupo);

	// confirmada = pedido concluído na Shopee (COMPLETED); o resto (não cancelado) ainda está pendente
	const totVendas = new DynamicModel({ qtd: 0, valor: 0, comissao: 0, conf_qtd: 0, conf_comissao: 0, canc_qtd: 0, canc_comissao: 0 });
	e.app
		.db()
		.newQuery(
			"SELECT COALESCE(SUM(CASE WHEN cancelada = 0 THEN 1 ELSE 0 END), 0) AS qtd, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 0 THEN valor ELSE 0 END), 0) * 100) AS INTEGER) AS valor, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 0 THEN comissao ELSE 0 END), 0) * 100) AS INTEGER) AS comissao, COALESCE(SUM(CASE WHEN cancelada = 0 AND UPPER(status) = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS conf_qtd, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 0 AND UPPER(status) = 'COMPLETED' THEN comissao ELSE 0 END), 0) * 100) AS INTEGER) AS conf_comissao, COALESCE(SUM(CASE WHEN cancelada = 1 THEN 1 ELSE 0 END), 0) AS canc_qtd, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 1 THEN comissao ELSE 0 END), 0) * 100) AS INTEGER) AS canc_comissao FROM vendas WHERE data_compra >= {:d}"
		)
		.bind({ d: desde })
		.one(totVendas);

	// vendas do período, uma por linha, com o status que a Shopee informa
	const listaVendas = arrayOf(new DynamicModel({ id: '', data_compra: '', pedido_id: '', item_nome: '', qtd: 0, valor: 0, comissao: 0, status: '', cancelada: false, canal: '' }));
	e.app
		.db()
		.newQuery(
			"SELECT v.id AS id, v.data_compra AS data_compra, v.pedido_id AS pedido_id, COALESCE(NULLIF(o.titulo, ''), v.item_nome) AS item_nome, v.qtd AS qtd, CAST(ROUND(v.valor * 100) AS INTEGER) AS valor, CAST(ROUND(v.comissao * 100) AS INTEGER) AS comissao, v.status AS status, v.cancelada AS cancelada, COALESCE(g.nome, '') AS canal FROM vendas v LEFT JOIN ofertas o ON o.id = v.oferta LEFT JOIN grupos g ON g.id = v.grupo WHERE v.data_compra >= {:d} ORDER BY v.data_compra DESC LIMIT 500"
		)
		.bind({ d: desde })
		.all(listaVendas);

	// por plataforma: posts enviados e cliques (vendas: só a Shopee informa)
	const porPlat = {};
	const plat = (p) => (porPlat[p || 'shopee'] = porPlat[p || 'shopee'] || { plataforma: p || 'shopee', posts: 0, cliques: 0 });
	const pp = arrayOf(new DynamicModel({ plataforma: '', total: 0 }));
	e.app
		.db()
		.newQuery("SELECT COALESCE(o.plataforma, '') AS plataforma, COUNT(*) AS total FROM posts p LEFT JOIN ofertas o ON o.id = p.oferta WHERE p.status = 'enviado' AND p.enviado_em >= {:d} GROUP BY 1")
		.bind({ d: desde })
		.all(pp);
	for (const x of pp) plat(x.plataforma).posts += x.total;
	const pc = arrayOf(new DynamicModel({ plataforma: '', total: 0 }));
	e.app
		.db()
		.newQuery("SELECT COALESCE(o.plataforma, '') AS plataforma, COUNT(*) AS total FROM cliques c LEFT JOIN ofertas o ON o.id = c.oferta WHERE c.created >= {:d} GROUP BY 1")
		.bind({ d: desde })
		.all(pc);
	for (const x of pc) plat(x.plataforma).cliques += x.total;

	const topVendas = arrayOf(new DynamicModel({ nome: '', imagem_url: '', vendas: 0, comissao: 0 }));
	e.app
		.db()
		.newQuery(
			"SELECT COALESCE(o.titulo, v.item_nome) AS nome, COALESCE(o.imagem_url, '') AS imagem_url, COUNT(*) AS vendas, CAST(ROUND(COALESCE(SUM(v.comissao), 0) * 100) AS INTEGER) AS comissao FROM vendas v LEFT JOIN ofertas o ON o.id = v.oferta WHERE v.cancelada = 0 AND v.data_compra >= {:d} GROUP BY v.item_id ORDER BY comissao DESC LIMIT 10"
		)
		.bind({ d: desde })
		.all(topVendas);

	return e.json(200, {
		dias,
		ofertas_novas: cont('ofertas', "status = 'nova'"),
		agendados: cont('posts', "status = 'agendado'"),
		erros: cont('posts', "status = 'erro'"),
		enviados_hoje: cont('posts', "status = 'enviado' AND enviado_em >= {:a} AND enviado_em < {:b}", { a: u.dataPB(hoje), b: u.dataPB(amanha) }),
		enviados_periodo: cont('posts', "status = 'enviado' AND enviado_em >= {:d}", { d: desde }),
		cliques_periodo: cont('cliques', 'created >= {:d}', { d: desde }),
		cliques_por_dia: porDia,
		top_ofertas: topOfertas,
		por_plataforma: Object.keys(porPlat).map((k) => porPlat[k]),
		// somas em centavos no SQL (o DynamicModel lê inteiro); aqui voltam para reais
		por_grupo: porGrupo.map((g) => ({ id: g.id, nome: g.nome, cliques: g.cliques, posts: g.posts, vendas: g.vendas, comissao: g.comissao / 100 })),
		vendas: {
			qtd: totVendas.qtd,
			valor: totVendas.valor / 100,
			comissao: totVendas.comissao / 100,
			confirmadas: totVendas.conf_qtd,
			comissao_confirmada: totVendas.conf_comissao / 100,
			pendentes: totVendas.qtd - totVendas.conf_qtd,
			comissao_pendente: (totVendas.comissao - totVendas.conf_comissao) / 100,
			canceladas: totVendas.canc_qtd,
			comissao_cancelada: totVendas.canc_comissao / 100
		},
		lista_vendas: listaVendas.map((v) => ({ id: v.id, data_compra: v.data_compra, pedido_id: v.pedido_id, item_nome: v.item_nome, qtd: v.qtd, valor: v.valor / 100, comissao: v.comissao / 100, status: v.status, cancelada: v.cancelada, canal: v.canal })),
		top_vendas: topVendas.map((t) => ({ nome: t.nome, imagem_url: t.imagem_url, vendas: t.vendas, comissao: t.comissao / 100 })),
		vendas_ultima: u.config(e.app).getString('vendas_ultima'),
		vendas_ultima_msg: u.config(e.app).getString('vendas_ultima_msg')
	});
});

/**
 * Desempenho por modelo de post (teste A/B) e cliques por hora do dia.
 * Clique/venda são atribuídos ao post mais recente daquele link (oferta+canal)
 * enviado antes dele.
 */
routerAdd('GET', '/api/app/desempenho', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const dias = Math.min(90, Math.max(1, Number(e.request.url.query().get('dias') || 30)));
	const desde = u.dataPB(Date.now() - dias * 86400000);
	const posts = e.app.findRecordsByFilter('posts', "status = 'enviado' && enviado_em >= {:d}", 'enviado_em', 20000, 0, { d: desde });
	const nomes = {};
	for (const m of e.app.findRecordsByFilter('modelos', '', '', 500, 0)) nomes[m.id] = m.getString('nome');
	const porLink = {};
	const porOfertaGrupo = {};
	const stats = {};
	const chave = (p) => {
		const nome = nomes[p.getString('modelo')] || (p.getString('texto_base') ? 'Texto editado' : 'Texto livre');
		const n = p.getString('modelo') && p.getInt('variacao') > 0 ? `${nome} · variação ${p.getInt('variacao') + 1}` : nome;
		if (!stats[n]) stats[n] = { modelo: n, posts: 0, cliques: 0, vendas: 0, comissao: 0 };
		return n;
	};
	for (const p of posts) {
		const k = chave(p);
		stats[k].posts++;
		const t = u.lerData(p, 'enviado_em').getTime();
		const lk = p.getString('link');
		if (lk) (porLink[lk] = porLink[lk] || []).push({ t, k });
		const og = p.getString('oferta') + ':' + p.getString('grupo');
		(porOfertaGrupo[og] = porOfertaGrupo[og] || []).push({ t, k });
	}
	const atribuir = (lista, t) => {
		if (!lista) return null;
		let melhor = null;
		for (const x of lista) if (x.t <= t) melhor = x;
		return melhor;
	};
	const porHora = [];
	for (let h = 0; h < 24; h++) porHora.push({ hora: h, cliques: 0, vendas: 0 });
	for (const c of e.app.findRecordsByFilter('cliques', 'created >= {:d}', '', 100000, 0, { d: desde })) {
		const t = u.lerData(c, 'created');
		porHora[t.getHours()].cliques++;
		const x = atribuir(porLink[c.getString('link')], t.getTime());
		if (x) stats[x.k].cliques++;
	}
	for (const v of e.app.findRecordsByFilter('vendas', 'cancelada = false && data_compra >= {:d}', '', 20000, 0, { d: desde })) {
		const t = u.lerData(v, 'data_compra');
		if (t) porHora[t.getHours()].vendas++;
		const x = t && atribuir(porOfertaGrupo[v.getString('oferta') + ':' + v.getString('grupo')], t.getTime());
		if (x) {
			stats[x.k].vendas++;
			stats[x.k].comissao += v.getFloat('comissao');
		}
	}
	const modelos = Object.keys(stats)
		.map((k) => stats[k])
		.map((m) => Object.assign(m, { comissao: Math.round(m.comissao * 100) / 100, cliques_por_post: m.posts ? Math.round((m.cliques / m.posts) * 10) / 10 : 0 }))
		.sort((a, b) => b.cliques_por_post - a.cliques_por_post);
	// sugestão: as 4 horas com mais cliques (só com volume mínimo)
	const total = porHora.reduce((a, h) => a + h.cliques, 0);
	const picos = total >= 30 ? porHora.slice().sort((a, b) => b.cliques - a.cliques).slice(0, 4).map((h) => h.hora).sort((a, b) => a - b) : [];
	return e.json(200, { dias, modelos, por_hora: porHora, horarios_sugeridos: picos.map((h) => (h < 10 ? '0' : '') + h + ':00') });
});

// ---------------------------------------------------------------- marca e vitrine (públicas)

/** Nome, cor e logo da empresa — usados no login e na vitrine (sem login). */
routerAdd('GET', '/api/app/publico', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(e.app);
	const logo = cfg.getString('logo');
	return e.json(200, {
		nome: cfg.getString('nome_empresa'),
		cor: cfg.getString('cor_marca'),
		logo: logo ? `/api/files/configuracoes/${cfg.id}/${logo}` : '',
		vitrine: cfg.getBool('vitrine_ativa')
	});
});

/** Ofertas do dia para a vitrine pública (cada uma com link curto próprio, Sub ID "avulso"). */
routerAdd('GET', '/api/app/vitrine', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(e.app);
	if (!cfg.getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	const fila = require(`${__hooks}/lib/fila.js`);
	const vistos = {};
	const ofertas = [];
	const posts = e.app.findRecordsByFilter('posts', "status = 'enviado' && enviado_em >= {:d}", '-enviado_em', 200, 0, { d: u.dataPB(Date.now() - 72 * 3600000) });
	const candidatas = posts.map((p) => p.getString('oferta'));
	if (candidatas.length < 12) {
		for (const o of e.app.findRecordsByFilter('ofertas', "status = 'aprovada'", '-updated', 30, 0)) candidatas.push(o.id);
	}
	const cats = {};
	for (const c of e.app.findRecordsByFilter('categorias', '', '', 100, 0)) cats[c.id] = { nome: c.getString('nome'), cor: c.getString('cor') };
	for (const id of candidatas) {
		if (vistos[id] || ofertas.length >= 24) continue;
		vistos[id] = true;
		let o;
		try {
			o = e.app.findRecordById('ofertas', id);
		} catch (_) {
			continue;
		}
		if (o.getString('status') === 'descartada') continue;
		let url = '';
		try {
			url = fila.urlDoLink(e.app, fila.linkCurto(e.app, o, null).rec);
		} catch (err) {
			continue; // sem link de afiliado (plataforma fora do ar): não mostra
		}
		ofertas.push({
			id: o.id,
			titulo: o.getString('titulo'),
			imagem: o.getString('imagem_url'),
			preco: o.getFloat('preco'),
			preco_de: o.getFloat('preco_de'),
			desconto: o.getFloat('desconto'),
			loja: o.getString('loja'),
			loja_oficial: o.getBool('loja_oficial'),
			plataforma: o.getString('plataforma'),
			item_id: o.getString('item_id'),
			shop_id: o.getString('shop_id'),
			vendas: o.getInt('vendas') || null,
			avaliacao: o.getFloat('avaliacao') || null,
			queda_pct: o.getFloat('queda_pct'),
			categoria: cats[o.getString('categoria')] || null,
			url
		});
	}
	const canais = e.app
		.findRecordsByFilter('grupos', "ativo = true && convite != ''", 'nome', 50, 0)
		.map((g) => ({ nome: g.getString('nome'), convite: g.getString('convite') }));
	e.response.header().set('Cache-Control', 'public, max-age=120');
	const logo = cfg.getString('logo');
	return e.json(200, {
		nome: cfg.getString('nome_empresa'),
		titulo: cfg.getString('vitrine_titulo') || 'Ofertas do dia',
		texto: cfg.getString('vitrine_texto'),
		cor: cfg.getString('cor_marca'),
		logo: logo ? `/api/files/configuracoes/${cfg.id}/${logo}` : '',
		canais,
		ofertas,
		alertas: require(`${__hooks}/lib/alertas.js`).disponivel(e.app),
		alertas_ml: require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(e.app) && !!cfg.getString('ml_matt_word'),
		lojas: require(`${__hooks}/lib/vitrine.js`).lojasAtivas(e.app)
	});
});

/** Busca pública nas lojas cadastradas (Shopee / Mercado Livre). */
routerAdd('GET', '/api/app/vitrine/buscar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const v = require(`${__hooks}/lib/vitrine.js`);
	if (!u.config(e.app).getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	v.limitar(e, 'busca', 20, 60000);
	const q = e.request.url.query();
	const loja = q.get('loja');
	const r = v.buscar(e.app, q.get('q'), { ordem: q.get('ordem'), loja: loja === 'shopee' || loja === 'mercadolivre' ? loja : '' });
	e.response.header().set('Cache-Control', 'public, max-age=300');
	return e.json(200, r);
});

/** Detalhe do produto na vitrine (com histórico de preço quando acompanhado). */
routerAdd('GET', '/api/app/vitrine/produto', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const v = require(`${__hooks}/lib/vitrine.js`);
	if (!u.config(e.app).getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	v.limitar(e, 'produto', 60, 60000);
	const q = e.request.url.query();
	e.response.header().set('Cache-Control', 'public, max-age=120');
	return e.json(200, v.produto(e.app, q.get('p'), q.get('i'), q.get('s')));
});

/** "Ir para a loja": gera o link de afiliado na hora do clique e redireciona. */
routerAdd('GET', '/api/app/vitrine/ir', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const v = require(`${__hooks}/lib/vitrine.js`);
	if (!u.config(e.app).getBool('vitrine_ativa')) throw new NotFoundError('Vitrine desligada.');
	v.limitar(e, 'ir', 40, 60000);
	const q = e.request.url.query();
	const destino = v.linkAfiliado(e.app, q.get('p'), q.get('i'), q.get('s'));
	e.response.header().set('Cache-Control', 'no-store');
	return e.redirect(302, destino);
});

// ---------------------------------------------------------------- alertas de preço (clientes da vitrine)
// Cliente = login com Google na coleção `clientes` (separado da equipe).
routerAdd('GET', '/api/app/vitrine/eu', (e) => {
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	return e.json(200, al.perfil(e.auth));
});

routerAdd('POST', '/api/app/vitrine/whatsapp', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	if (!al.disponivel(e.app)) throw new NotFoundError('Alertas desligados.');
	const b = u.corpo(e);
	const cliente = e.app.findRecordById('clientes', e.auth.id);
	return e.json(200, al.enviarCodigo(e.app, cliente, b.numero, !!b.aceite));
});

routerAdd('POST', '/api/app/vitrine/whatsapp/confirmar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	const cliente = e.app.findRecordById('clientes', e.auth.id);
	return e.json(200, al.confirmarCodigo(e.app, cliente, u.corpo(e).codigo));
});

routerAdd('POST', '/api/app/vitrine/alertas', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const al = require(`${__hooks}/lib/alertas.js`);
	if (!e.auth || e.auth.collection().name !== 'clientes') throw new UnauthorizedError('Entre com o Google.');
	if (!al.disponivel(e.app)) throw new NotFoundError('Alertas desligados.');
	const b = u.corpo(e);
	const cliente = e.app.findRecordById('clientes', e.auth.id);
	const item = b.plataforma ? { plataforma: String(b.plataforma), item_id: String(b.item_id || ''), shop_id: String(b.shop_id || '') } : null;
	const a = al.criar(e.app, cliente, String(b.url || '').trim(), b.preco_alvo, item);
	return e.json(200, a);
});

// equipe: login com Google (Client ID/Secret do Google Cloud)
routerAdd('GET', '/api/app/google', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const al = require(`${__hooks}/lib/alertas.js`);
	const base = u.linkBase(e.app);
	return e.json(200, {
		client_id: u.config(e.app).getString('google_client_id'),
		configurado: al.googleConfigurado(e.app),
		redirect: (base || '') + '/api/oauth2-redirect',
		origem: base || ''
	});
});

routerAdd('POST', '/api/app/google', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const quem = u.exigir(e, ['dono']);
	const b = u.corpo(e);
	require(`${__hooks}/lib/alertas.js`).configurarGoogle(e.app, b.client_id, b.client_secret);
	u.auditar(e.app, quem.id, 'config.segredo', b.client_id ? 'Login com Google (vitrine)' : 'Desligou login com Google', '');
	return e.json(200, { ok: true });
});

routerAdd('POST', '/api/app/alertas/verificar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	return e.json(200, require(`${__hooks}/lib/alertas.js`).verificar(e.app));
});

// clientes só nascem pelo Google (a criação direta pela API é barrada).
// O login social avisa antes qual e-mail vai ser cadastrado; a criação só passa para ele.
onRecordAuthWithOAuth2Request((e) => {
	try {
		if (e.isNewRecord && e.oAuth2User && e.oAuth2User.email) {
			$app.store().set('oauth_novo:' + String(e.oAuth2User.email).toLowerCase(), Date.now());
		}
	} catch (_) {}
	e.next();
}, 'clientes');

onRecordCreateRequest((e) => {
	const chave = 'oauth_novo:' + String(e.record.email() || '').toLowerCase();
	const quando = $app.store().get(chave);
	const peloGoogle = quando && Date.now() - quando < 120000;
	if (peloGoogle) $app.store().remove(chave);
	if (!peloGoogle && !e.hasSuperuserAuth()) throw new ForbiddenError('Cadastro só pelo botão “Entrar com Google”.');
	e.next();
}, 'clientes');

// ---------------------------------------------------------------- encurtador público

routerAdd('GET', '/r/{codigo}', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const codigo = e.request.pathValue('codigo');
	let link;
	try {
		link = e.app.findFirstRecordByFilter('links', 'codigo = {:c}', { c: codigo });
	} catch (_) {
		return e.html(404, '<!doctype html><meta charset="utf-8"><title>Link não encontrado</title><p style="font-family:sans-serif">Link não encontrado ou expirado.</p>');
	}
	const ua = e.request.header.get('User-Agent') || '';
	const robo = !/Mozilla/i.test(ua) || /bot|crawler|spider|facebookexternalhit|Facebot|WhatsApp|TelegramBot|Slackbot|Discordbot|preview|headless/i.test(ua);
	if (robo) {
		// robôs de prévia (WhatsApp, Telegram…): devolve título/foto/preço e não conta clique
		let o = null;
		try {
			o = e.app.findRecordById('ofertas', link.getString('oferta'));
		} catch (_) {}
		const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
		const titulo = o ? o.getString('titulo') : 'Oferta';
		let desc = '';
		if (o && o.getFloat('preco') > 0) {
			desc = 'Por ' + u.brl(o.getFloat('preco'));
			if (o.getFloat('desconto') > 0) desc += ` (${Math.round(o.getFloat('desconto'))}% OFF)`;
		}
		const img = o ? o.getString('imagem_url') : '';
		const destino = link.getString('destino');
		return e.html(
			200,
			`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>` +
				`<meta property="og:type" content="product"><meta property="og:title" content="${esc(titulo)}">` +
				`<meta property="og:description" content="${esc(desc)}">` +
				(img ? `<meta property="og:image" content="${esc(img)}"><meta name="twitter:card" content="summary_large_image">` : '') +
				`<meta http-equiv="refresh" content="0;url=${esc(destino)}"></head><body><a href="${esc(destino)}">${esc(titulo)}</a></body></html>`
		);
	}
	try {
		e.app.runInTransaction((tx) => {
			const l = tx.findRecordById('links', link.id);
			l.set('cliques', l.getInt('cliques') + 1);
			tx.save(l);
			const c = new Record(tx.findCollectionByNameOrId('cliques'));
			c.set('link', link.id);
			c.set('oferta', link.getString('oferta'));
			c.set('grupo', link.getString('grupo'));
			c.set('dispositivo', /Android|iPhone|iPad|Mobile/i.test(ua) ? 'celular' : /Windows|Macintosh|Linux|CrOS/i.test(ua) ? 'computador' : 'outro');
			tx.save(c);
		});
	} catch (err) {
		console.log('[r] clique não registrado:', err);
	}
	e.response.header().set('Cache-Control', 'no-store');
	return e.redirect(302, link.getString('destino'));
});

/** Informações públicas da instância para o painel (modo demonstração, plano). */
routerAdd('GET', '/api/app/info', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	return e.json(200, { demo: require(`${__hooks}/lib/demo.js`).ativo(), plano: require(`${__hooks}/lib/plano.js`).atual(), ia: require(`${__hooks}/lib/ia.js`).disponivel(e.app) });
});

// ---------------------------------------------------------------- crons

cronAdd('app_despacho', '* * * * *', () => {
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
	try {
		const r = require(`${__hooks}/lib/agente.js`).tick($app);
		if (r) console.log('[agente]', r.status, r.resumo);
	} catch (err) {
		console.log('[agente] erro:', err);
	}
});

cronAdd('app_vendas', '17 */2 * * *', () => {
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
	const u = require(`${__hooks}/lib/util.js`);
	const waha = require(`${__hooks}/lib/waha.js`);
	const ntfy = require(`${__hooks}/lib/ntfy.js`);
	let st = { status: 'OFFLINE', conta: null };
	try {
		st = waha.status($app);
	} catch (_) {}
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
			r = waha.status($app, nomeReserva).status;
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
	const demo = require(`${__hooks}/lib/demo.js`);
	if (!demo.ativo()) return;
	try {
		demo.popular($app);
	} catch (err) {
		console.log('[demo] erro ao preencher:', err);
	}
});

// fontes: lê os canais seguidos a cada 10 minutos
cronAdd('app_fontes', '*/10 * * * *', () => {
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
	try {
		require(`${__hooks}/lib/fila.js`).destravar($app);
	} catch (err) {
		console.log('[destravar] erro:', err);
	}
});

cronAdd('app_busca_automatica', '7 * * * *', () => {
	try {
		const r = require(`${__hooks}/lib/busca.js`).rodar($app, false);
		if (r.rodou) console.log('[busca automática]', r.mensagem);
	} catch (err) {
		console.log('[busca automática] erro:', err);
	}
});

// alertas de preço da vitrine: confere de hora em hora
cronAdd('app_alertas', '25 * * * *', () => {
	try {
		const r = require(`${__hooks}/lib/alertas.js`).verificar($app);
		if (r.conferidos || r.avisados) console.log('[alertas]', JSON.stringify(r));
	} catch (err) {
		console.log('[alertas] erro:', err);
	}
});

// limpeza: cliques com mais de 1 ano e auditoria com mais de 180 dias
cronAdd('app_limpeza', '30 4 * * *', () => {
	const u = require(`${__hooks}/lib/util.js`);
	try {
		$app.db().newQuery('DELETE FROM cliques WHERE created < {:d}').bind({ d: u.dataPB(Date.now() - 365 * 86400000) }).execute();
		$app.db().newQuery('DELETE FROM auditoria WHERE created < {:d}').bind({ d: u.dataPB(Date.now() - 180 * 86400000) }).execute();
		$app.db().newQuery('DELETE FROM precos WHERE created < {:d}').bind({ d: u.dataPB(Date.now() - 180 * 86400000) }).execute();
	} catch (err) {
		console.log('[limpeza] erro:', err);
	}
});

// ---------------------------------------------------------------- regras extras

// o último dono ativo não pode ser rebaixado/desativado (senão ninguém administra mais)
onRecordUpdateRequest((e) => {
	const antes = e.record.original();
	const deixaDeSerDono =
		antes.getString('role') === 'dono' && antes.getBool('ativo') && (e.record.getString('role') !== 'dono' || !e.record.getBool('ativo'));
	if (deixaDeSerDono) {
		const outros = e.app.countRecords('users', $dbx.exp("role = 'dono' AND ativo = 1 AND id != {:id}", { id: e.record.id }));
		if (outros === 0) throw new BadRequestError('É preciso ter ao menos um dono ativo.');
	}
	let corpo = {};
	try {
		corpo = e.requestInfo().body || {};
	} catch (_) {}
	const trocouSenha = !!corpo.password;
	// trocar a PRÓPRIA senha sempre pede a atual (o PocketBase dispensa para quem gerencia contas, como o dono)
	if (trocouSenha && e.auth && e.auth.id === e.record.id && !antes.validatePassword(String(corpo.oldPassword || ''))) {
		throw new BadRequestError('Senha atual incorreta.', { oldPassword: new ValidationError('validation_invalid_old_password', 'Senha atual incorreta.') });
	}
	e.next();
	if (e.auth && e.auth.id === e.record.id && trocouSenha) {
		require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.senha', 'Trocou a própria senha', e.record.id);
	}
	if (e.auth && e.auth.id !== e.record.id) {
		require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.alterar', `${e.record.getString('email')} → ${e.record.getString('role')}${e.record.getBool('ativo') ? '' : ' (desativado)'}`, e.record.id);
	}
}, 'users');

onRecordCreateRequest((e) => {
	e.next();
	if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.criar', `${e.record.getString('email')} (${e.record.getString('role')})`, e.record.id);
}, 'users');

onRecordDeleteRequest((e) => {
	const email = e.record.getString('email');
	e.next();
	if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.remover', email, '');
}, 'users');

// conta desativada não loga
onRecordAuthRequest((e) => {
	if (e.record && e.record.collection().name === 'users' && !e.record.getBool('ativo')) {
		throw new ForbiddenError('Conta desativada. Fale com o dono da conta.');
	}
	e.next();
}, 'users');

// auditoria das edições feitas direto pela API
// (handlers rodam isolados: não usam variáveis de fora, por isso o nome da coleção vem do registro)
onRecordUpdateRequest((e) => {
	e.next();
	if (!e.auth) return;
	// aprende: a categoria escolhida à mão passa a reconhecer a categoria da Shopee deste produto
	const catNova = e.record.getString('categoria');
	if (catNova && catNova !== e.record.original().getString('categoria')) {
		try {
			const sc = JSON.parse(e.record.getString('shopee_cats') || '[]');
			const alvo = Array.isArray(sc) && sc.length ? String(sc[sc.length - 1]) : '';
			if (alvo) {
				for (const c of e.app.findRecordsByFilter('categorias', '', '', 200, 0)) {
					let lista = [];
					try {
						lista = JSON.parse(c.getString('shopee_cats') || '[]').map(String);
					} catch (_) {}
					const tem = lista.indexOf(alvo) >= 0;
					if (c.id === catNova && !tem) lista.push(alvo);
					else if (c.id !== catNova && tem) lista = lista.filter((x) => x !== alvo);
					else continue;
					c.set('shopee_cats', lista);
					e.app.save(c);
				}
			}
		} catch (err) {
			console.log('[aprender categoria]', err);
		}
	}
	const campos = [];
	for (const f of ['status', 'descricao_curta', 'cupom', 'categoria', 'titulo']) {
		if (String(e.record.original().get(f)) !== String(e.record.get(f))) campos.push(f);
	}
	if (campos.length) {
		require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'oferta.editar', `${e.record.getString('titulo').slice(0, 80)} (${campos.join(', ')})`, e.record.id);
	}
}, 'ofertas');

onRecordUpdateRequest(
	(e) => {
		e.next();
		const col = e.record.collection().name;
		if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, col + '.editar', e.record.getString('nome') || e.record.getString('nome_empresa'), e.record.id);
	},
	'modelos',
	'grupos',
	'configuracoes',
	'categorias'
);
onRecordCreateRequest(
	(e) => {
		e.next();
		if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, e.record.collection().name + '.criar', e.record.getString('nome'), e.record.id);
	},
	'modelos',
	'categorias'
);
onRecordDeleteRequest(
	(e) => {
		const nome = e.record.getString('nome');
		const col = e.record.collection().name;
		e.next();
		if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, col + '.remover', nome, '');
	},
	'modelos',
	'grupos',
	'categorias'
);

// ---------------------------------------------------------------- limites do plano

onRecordUpdateRequest((e) => {
	const plano = require(`${__hooks}/lib/plano.js`).atual();
	if (plano.max_canais && e.record.getBool('ativo') && !e.record.original().getBool('ativo')) {
		const ativos = e.app.countRecords('grupos', $dbx.exp('ativo = 1 AND id != {:id}', { id: e.record.id }));
		if (ativos >= plano.max_canais) {
			throw new BadRequestError(`Seu plano permite ${plano.max_canais} canal(is)/grupo(s) ativo(s). Desative outro ou faça upgrade.`);
		}
	}
	e.next();
}, 'grupos');

onRecordCreateRequest((e) => {
	const plano = require(`${__hooks}/lib/plano.js`).atual();
	if (plano.max_usuarios && e.app.countRecords('users') >= plano.max_usuarios) {
		throw new BadRequestError(`Seu plano permite ${plano.max_usuarios} usuário(s). Remova alguém ou faça upgrade.`);
	}
	e.next();
}, 'users');
