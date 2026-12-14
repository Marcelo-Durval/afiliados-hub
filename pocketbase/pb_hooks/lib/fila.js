/// <reference path="../../pb_data/types.d.ts" />

/**
 * Agendamento e envio dos posts.
 *
 * - Cada grupo tem seu ritmo: um post a cada `intervalo_min` (do grupo ou o
 *   geral da configuração), só dentro da janela de envio (ex.: 08:00–22:00).
 *   "Próximo horário livre" = depois do último post agendado daquele grupo.
 * - O despacho roda a cada minuto, envia um post por vez, simula "digitando"
 *   e espera uma pausa aleatória entre um envio e outro (reduz risco de
 *   bloqueio do número).
 * - Cada post usa o link do nosso encurtador (/r/<código>), um por oferta +
 *   grupo, que conta os cliques e redireciona para o link de afiliado.
 */

const util = () => require(`${__hooks}/lib/util.js`);

/** Encaixa uma data na janela de envio (horário local do servidor, TZ). */
function ajustarJanela(data, inicioMin, fimMin) {
	const d = new Date(data.getTime());
	const m = d.getHours() * 60 + d.getMinutes();
	const dentro = inicioMin <= fimMin ? m >= inicioMin && m <= fimMin : m >= inicioMin || m <= fimMin;
	if (dentro) return d;
	if (inicioMin <= fimMin && m < inicioMin) {
		d.setHours(Math.floor(inicioMin / 60), inicioMin % 60, 0, 0);
		return d;
	}
	// depois do fim (ou fora de uma janela que vira a noite): próximo início
	if (!(inicioMin > fimMin && m < inicioMin && m > fimMin)) d.setDate(d.getDate() + 1);
	d.setHours(Math.floor(inicioMin / 60), inicioMin % 60, 0, 0);
	return d;
}

/** "08:00, 12:00 19:00" → [480, 720, 1140] (minutos do dia, ordenados, sem repetir). */
function lerHorarios(txt) {
	const out = [];
	const re = /([01]?\d|2[0-3]):([0-5]\d)/g;
	let m;
	while ((m = re.exec(String(txt || '')))) {
		const v = Number(m[1]) * 60 + Number(m[2]);
		if (out.indexOf(v) < 0) out.push(v);
	}
	return out.sort((a, b) => a - b);
}

/**
 * Intervalo até o próximo post do grupo: o do grupo (fixo) ou um valor aleatório
 * entre o mínimo e o máximo da configuração — a fila não fica com cara de robô.
 */
function intervaloMinutos(grupo, cfg) {
	// o canal pode ter o próprio intervalo (mín./máx.); sem ele, vale o geral da configuração
	const doCanal = grupo.getInt('intervalo_min') > 0;
	const min = doCanal ? grupo.getInt('intervalo_min') : cfg.getInt('envio_intervalo_min') || 20;
	const max = Math.max(min, (doCanal ? grupo.getInt('intervalo_max') : cfg.getInt('envio_intervalo_max')) || min);
	return min + Math.floor(Math.random() * (max - min + 1));
}

/** ignorar: ids de posts que não contam como "último post" (ex.: automáticos que vão ser empurrados). */
function proximoHorario(app, grupo, cfg, minimo, ignorar) {
	const u = util();
	const intervalo = intervaloMinutos(grupo, cfg);
	let candidato = minimo ? new Date(Math.max(minimo.getTime(), Date.now())) : new Date();
	let ultimo = null;
	let filtroIgn = '';
	const params = { g: grupo.id };
	(ignorar || []).slice(0, 200).forEach((id, i) => {
		filtroIgn += ` && id != {:ig${i}}`;
		params['ig' + i] = id;
	});
	const ultimos = app.findRecordsByFilter(
		'posts',
		"grupo = {:g} && (status = 'agendado' || status = 'enviando' || status = 'enviado')" + filtroIgn,
		'-agendado_para',
		1,
		0,
		params
	);
	if (ultimos.length) ultimo = u.lerData(ultimos[0], 'agendado_para');

	// horários de pico: um post por horário, no primeiro horário livre depois do último post
	const horarios = lerHorarios(grupo.getString('horarios') || cfg.getString('envio_horarios'));
	if (horarios.length) {
		const base = ultimo && ultimo.getTime() + 60000 > candidato.getTime() ? new Date(ultimo.getTime() + 60000) : candidato;
		for (let d = 0; d < 60; d++) {
			const dia = new Date(base.getTime());
			dia.setDate(dia.getDate() + d);
			for (const h of horarios) {
				const t = new Date(dia.getTime());
				t.setHours(Math.floor(h / 60), h % 60, 0, 0);
				if (t.getTime() >= base.getTime()) return t;
			}
		}
	}

	if (ultimo) {
		const depois = new Date(ultimo.getTime() + intervalo * 60000);
		if (depois > candidato) candidato = depois;
	}
	candidato.setSeconds(0, 0);
	return ajustarJanela(candidato, u.minutosDe(cfg.getString('envio_inicio'), 8 * 60), u.minutosDe(cfg.getString('envio_fim'), 22 * 60));
}

/**
 * Bloco manual "a partir de": o primeiro horário livre depois de `desde`,
 * aproveitando os buracos da programação (sem esperar o último post do canal).
 * Respeita o intervalo do canal antes e depois, a janela de envio e os horários
 * de pico. `ignorar`: automáticos que vão ser empurrados para depois do bloco.
 */
function primeiroBuraco(app, grupo, cfg, desde, ignorar) {
	const u = util();
	const intervalo = intervaloMinutos(grupo, cfg) * 60000;
	const inicio = u.minutosDe(cfg.getString('envio_inicio'), 8 * 60);
	const fim = u.minutosDe(cfg.getString('envio_fim'), 22 * 60);
	const ign = {};
	for (const id of ignorar || []) ign[id] = true;
	const base = new Date(Math.max(desde.getTime(), Date.now()));
	const tempos = app
		.findRecordsByFilter(
			'posts',
			"grupo = {:g} && (status = 'agendado' || status = 'enviando' || status = 'enviado') && agendado_para >= {:d}",
			'agendado_para',
			2000,
			0,
			{ g: grupo.id, d: u.dataPB(new Date(base.getTime() - 24 * 3600000)) }
		)
		.filter((p) => !ign[p.id])
		.map((p) => u.lerData(p, 'agendado_para').getTime());
	const livre = (t, folga) => !tempos.some((x) => Math.abs(x - t) < folga);

	const horarios = lerHorarios(grupo.getString('horarios') || cfg.getString('envio_horarios'));
	if (horarios.length) {
		for (let d = 0; d < 60; d++) {
			const dia = new Date(base.getTime());
			dia.setDate(dia.getDate() + d);
			for (const h of horarios) {
				const t = new Date(dia.getTime());
				t.setHours(Math.floor(h / 60), h % 60, 0, 0);
				if (t.getTime() >= base.getTime() - 60000 && livre(t.getTime(), 60000)) return t;
			}
		}
	}

	let c = new Date(Math.ceil(base.getTime() / 60000) * 60000);
	for (let tentativa = 0; tentativa < 500; tentativa++) {
		c = ajustarJanela(c, inicio, fim);
		// o post que colide (antes ou depois, a menos de um intervalo) empurra o candidato para depois dele
		const choque = tempos.filter((x) => Math.abs(x - c.getTime()) < intervalo).sort((a, b) => b - a)[0];
		if (choque == null) return c;
		c = new Date(Math.ceil((choque + intervalo) / 60000) * 60000); // minuto cheio, para cima
	}
	return proximoHorario(app, grupo, cfg, desde, ignorar);
}

/** Escolhe o modelo: o pedido → o do grupo → o da categoria → o padrão → qualquer um. */
function escolherModelo(app, modeloId, grupo, oferta) {
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const tentar = (id) => {
		if (!id) return null;
		try {
			return app.findRecordById('modelos', id);
		} catch (_) {
			return null;
		}
	};
	const explicito = tentar(modeloId);
	let m = explicito || tentar(grupo && grupo.getString('modelo'));
	if (!m && oferta && oferta.getString('categoria')) {
		try {
			m = tentar(app.findRecordById('categorias', oferta.getString('categoria')).getString('modelo'));
		} catch (_) {}
	}
	if (!m && oferta && oferta.getString('categoria')) {
		const r = app.findRecordsByFilter('modelos', 'categoria = {:c}', 'created', 1, 0, { c: oferta.getString('categoria') });
		if (r.length) m = r[0];
	}
	if (!m) {
		const r = app.findRecordsByFilter('modelos', 'padrao = true', 'created', 1, 0);
		if (r.length) m = r[0];
	}
	if (!m) {
		const r = app.findRecordsByFilter('modelos', '', 'created', 1, 0);
		if (r.length) m = r[0];
	}
	if (!m || !oferta) return m;
	// escolhido à mão (e não é sorteio): respeita, a tela mostra o aviso das condições
	if (explicito && !explicito.getBool('sorteio')) return explicito;
	// sorteio, ou modelo automático cujas promessas não batem com a oferta: sorteia entre os compatíveis
	if (m.getBool('sorteio') || modelo.condicoesFalhas(modelo.condicoesDe(m), oferta).length) {
		const compat = app
			.findRecordsByFilter('modelos', 'sorteio = false', 'created', 200, 0)
			.filter((x) => modelo.variacoesDe(x).length && !modelo.condicoesFalhas(modelo.condicoesDe(x), oferta).length);
		if (compat.length) return compat[Math.floor(Math.random() * compat.length)];
		if (m.getBool('sorteio')) {
			const qualquer = app.findRecordsByFilter('modelos', 'sorteio = false', 'created', 1, 0);
			return qualquer.length ? qualquer[0] : m;
		}
	}
	return m;
}

/** Avisos quando o modelo promete algo que a oferta não cumpre (ex.: "Campeão" com 30 vendas). */
function avisosDoModelo(m, oferta) {
	if (!m || !oferta || m.getBool('sorteio')) return [];
	const modelo = require(`${__hooks}/lib/modelo.js`);
	return modelo.condicoesFalhas(modelo.condicoesDe(m), oferta).map((f) => `“${m.getString('nome')}”: ${f}.`);
}

/** Link curto (um por oferta + grupo). Gera o link de afiliado na plataforma na primeira vez. */
function linkCurto(app, oferta, grupo) {
	const u = util();
	let link = null;
	// sem grupo: o filtro precisa do '' literal (com parâmetro vazio não acha nada e criava um link a cada visita)
	const achados = grupo
		? app.findRecordsByFilter('links', 'oferta = {:o} && grupo = {:g}', '-created', 1, 0, { o: oferta.id, g: grupo.id })
		: app.findRecordsByFilter('links', "oferta = {:o} && grupo = ''", '-created', 1, 0, { o: oferta.id });
	if (achados.length) link = achados[0];
	if (!link) {
		const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(oferta.getString('plataforma'));
		const origem = oferta.getString('link_produto') || oferta.getString('link_oferta');
		if (!origem) throw new BadRequestError('Oferta sem link do produto.');
		const subId = grupo ? 'g' + grupo.id : 'avulso';
		// oferta digitada à mão com o link de afiliado colado: o post leva esse link
		const proprio = oferta.getBool('manual') ? oferta.getString('link_oferta') : '';
		const destino = proprio || plat.gerarLinkAfiliado(app, origem, [subId]);
		link = new Record(app.findCollectionByNameOrId('links'));
		for (let i = 0; i < 5; i++) {
			link.set('codigo', u.codigo(7));
			try {
				link.set('oferta', oferta.id);
				link.set('grupo', grupo ? grupo.id : '');
				link.set('destino', destino);
				link.set('cliques', 0);
				app.save(link);
				break;
			} catch (err) {
				if (i === 4) throw err; // colisão de código improvável; tenta de novo
			}
		}
	}
	const base = u.linkBase(app);
	return { rec: link, url: base ? `${base}/r/${link.getString('codigo')}` : link.getString('destino') };
}

/** Texto final do post para uma oferta + grupo. */
function montarTexto(app, oferta, grupo, opcoes) {
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const link = linkCurto(app, oferta, grupo);
	let base = String((opcoes && opcoes.texto) || '').trim();
	let modeloRec = null;
	let variacao = 0;
	if (!base) {
		modeloRec = escolherModelo(app, opcoes && opcoes.modelo, grupo, oferta);
		const s = modelo.sortearComIndice(modeloRec ? modelo.variacoesDe(modeloRec) : []);
		base = s.texto;
		variacao = s.indice;
	}
	return { texto: renderizarPost(oferta, base, link.url, grupo), base, variacao, modelo: modeloRec, link };
}

/**
 * Preenche o modelo com os dados atuais da oferta; o link sempre vai no post.
 * `grupo` (registro ou id, opcional): o canal, para as condições [[se canal = …]].
 */
function renderizarPost(oferta, base, url, grupo) {
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const o = modelo.ofertaParaObjeto(oferta);
	if (grupo) {
		try {
			const g = typeof grupo === 'string' ? $app.findRecordById('grupos', grupo) : grupo;
			o.canal_nome = g.getString('nome');
		} catch (_) {}
	}
	let texto = modelo.renderizar(base, modelo.variaveis(o, url));
	if (texto.indexOf(url) < 0) texto = `${texto}\n\n${url}`;
	return texto;
}

/**
 * O modelo mudou: os posts ainda na fila que saíram dele (e não foram editados
 * à mão) passam a usar o texto novo, na mesma variação. Devolve quantos mudaram.
 */
function atualizarPostsDoModelo(app, modeloRec) {
	const modelo = require(`${__hooks}/lib/modelo.js`);
	const vars = modelo.variacoesDe(modeloRec).map((v) => String(v || '').trim()).filter(Boolean);
	if (!vars.length) return 0;
	let feitos = 0;
	const posts = app.findRecordsByFilter('posts', "modelo = {:m} && texto_base != '' && (status = 'agendado' || status = 'erro')", 'agendado_para', 5000, 0, { m: modeloRec.id });
	for (const p of posts) {
		try {
			const idx = Math.max(0, p.getInt('variacao')) % vars.length;
			const base = vars[idx];
			if (base === p.getString('texto_base') && idx === p.getInt('variacao')) continue;
			const oferta = app.findRecordById('ofertas', p.getString('oferta'));
			const link = app.findRecordById('links', p.getString('link'));
			p.set('texto_base', base);
			p.set('variacao', idx);
			p.set('texto', renderizarPost(oferta, base, urlDoLink(app, link), p.getString('grupo')));
			app.save(p);
			feitos++;
		} catch (err) {
			console.log('[modelo] não atualizou o post', p.id, err);
		}
	}
	return feitos;
}

/** URL que vai no post para um registro de link (curto, ou o de afiliado se não houver domínio). */
function urlDoLink(app, linkRec) {
	const base = util().linkBase(app);
	return base ? `${base}/r/${linkRec.getString('codigo')}` : linkRec.getString('destino');
}

/**
 * Confere a oferta na plataforma segundos antes do envio.
 * Devolve { ok, motivo, texto }: texto = post remontado com o preço atual.
 * Erro de rede/API sobe como exceção (o despacho tenta de novo depois).
 */
function validarAntesDeEnviar(app, p, cfg, cache) {
	const u = util();
	const brl = u.brl;
	const ofertaId = p.getString('oferta');
	let oferta = app.findRecordById('ofertas', ofertaId);
	const fim = u.lerData(oferta, 'oferta_fim');
	if (fim && fim.getTime() < Date.now()) return { ok: false, motivo: 'A promoção já terminou — não enviado.' };
	const plataforma = oferta.getString('plataforma');
	const regP = require(`${__hooks}/lib/plataformas/index.js`);
	const nomePlat = regP.de(plataforma || 'shopee');
	// sem como ler a loja (não configurada, loja desconhecida ou preço digitado à mão): envia sem conferir
	// sem conferir a loja, o texto ainda é remontado (o "{termina}" é relativo à hora do envio)
	const remontar = () => {
		const base = p.getString('texto_base');
		if (!base) return undefined;
		try {
			return renderizarPost(oferta, base, urlDoLink(app, app.findRecordById('links', p.getString('link'))), p.getString('grupo'));
		} catch (_) {
			return undefined;
		}
	};
	if (oferta.getBool('manual')) return { ok: true, texto: remontar() };
	if (!regP.podeLer(app, plataforma || 'shopee')) return { ok: true, texto: remontar() };
	// referência: o preço que está escrito no post (ou o da oferta, em posts antigos)
	const precoAntes = p.getFloat('preco_texto') || oferta.getFloat('preco');
	if (!cache[ofertaId]) {
		const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(plataforma || 'shopee');
		const dados = plat.produtoOuNulo(app, oferta.getString('item_id'), oferta.getString('shop_id'));
		if (!dados) cache[ofertaId] = { sumiu: true };
		else {
			require(`${__hooks}/lib/ofertas.js`).gravar(app, dados, {});
			cache[ofertaId] = { ok: true };
		}
	}
	if (cache[ofertaId].sumiu) return { ok: false, motivo: `O produto saiu ${nomePlat} ou do programa de afiliados — não enviado.` };
	oferta = app.findRecordById('ofertas', ofertaId);
	const precoAgora = oferta.getFloat('preco');
	const tol = cfg.getFloat('envio_tolerancia_pct');
	if (precoAntes > 0 && precoAgora > precoAntes * (1 + tol / 100) + 0.009) {
		return { ok: false, motivo: `O preço subiu de ${brl(precoAntes)} para ${brl(precoAgora)} — não enviado. Reagende se ainda valer a pena.` };
	}
	const base = p.getString('texto_base');
	if (!base) {
		// texto editado à mão: não dá para remontar; se o preço mudou, alguém precisa revisar
		if (precoAntes > 0 && Math.abs(precoAgora - precoAntes) >= 0.01) {
			return { ok: false, motivo: `O preço mudou de ${brl(precoAntes)} para ${brl(precoAgora)} depois que o texto foi editado — revise e envie de novo.` };
		}
		return { ok: true };
	}
	let linkRec = null;
	try {
		linkRec = app.findRecordById('links', p.getString('link'));
	} catch (_) {}
	if (!linkRec) return { ok: true };
	p.set('preco_texto', precoAgora);
	return { ok: true, texto: renderizarPost(oferta, base, urlDoLink(app, linkRec), p.getString('grupo')) };
}

function podeUsarGrupo(usuario, grupo) {
	if (!usuario) return true; // modo automático (sistema)
	if (usuario.getString('role') === 'dono') return true;
	const editores = grupo.get('editores') || [];
	const lista = Array.isArray(editores) ? editores : [];
	return lista.length === 0 || lista.indexOf(usuario.id) >= 0;
}

/** Posts automáticos (modo automático/fontes) agendados no grupo a partir de uma data. */
function automaticosDesde(app, grupoId, desde) {
	const u = util();
	return app
		.findRecordsByFilter("posts", "grupo = {:g} && status = 'agendado' && criado_por = '' && agendado_para >= {:d}", 'agendado_para', 500, 0, {
			g: grupoId,
			d: u.dataPB(desde)
		})
		.map((p) => p.id);
}

/** Depois de um bloco manual, reencaixa os automáticos do grupo logo em seguida, na ordem original. */
function empurrarAutomaticos(app, grupoId, desde) {
	const u = util();
	const cfg = u.config(app);
	const grupo = app.findRecordById('grupos', grupoId);
	const ids = automaticosDesde(app, grupoId, desde);
	for (let i = 0; i < ids.length; i++) {
		const p = app.findRecordById('posts', ids[i]);
		p.set('agendado_para', u.dataPB(encaixarNoLimite(app, grupo, cfg, proximoHorario(app, grupo, cfg, desde, ids.slice(i)), ids.slice(i))));
		app.save(p);
	}
	return ids.length;
}

/** Canais/grupos de destino da categoria da oferta (erro claro se faltar algo). */
function destinosDaCategoria(app, oferta) {
	const catId = oferta.getString('categoria');
	if (!catId) throw new BadRequestError('Oferta sem categoria — classifique antes de agendar.');
	let cat;
	try {
		cat = app.findRecordById('categorias', catId);
	} catch (_) {
		throw new BadRequestError('Categoria da oferta não existe mais — classifique de novo.');
	}
	const destinos = cat.get('destinos') || [];
	const lista = Array.isArray(destinos) ? destinos.filter(Boolean) : [];
	if (!lista.length) throw new BadRequestError(`A categoria "${cat.getString('nome')}" ainda não tem canal de destino — configure em Categorias.`);
	return lista;
}

/**
 * Agenda uma oferta em vários grupos (sem grupos: vai para os destinos da categoria).
 * opcoes: { grupos: string[], quando: 'proximo' | 'agora' | ISO, texto?, modelo?, forcar? }
 */
function agendar(app, usuario, ofertaId, opcoes) {
	const u = util();
	const cfg = u.config(app);
	const oferta = app.findRecordById('ofertas', ofertaId);
	if (oferta.getString('status') === 'descartada') throw new BadRequestError('Oferta descartada — restaure antes de agendar.');
	let grupos = (opcoes.grupos || []).filter(Boolean);
	if (!grupos.length) grupos = destinosDaCategoria(app, oferta);

	let quando = null;
	if (opcoes.quando && opcoes.quando !== 'proximo' && opcoes.quando !== 'agora') {
		quando = new Date(opcoes.quando);
		if (isNaN(quando.getTime())) throw new BadRequestError('Data/hora inválida.');
	}
	const dupHoras = cfg.getInt('duplicata_horas');
	const criados = [];
	const avisos = [];
	// limite diário: 'perguntar' (pessoa decide), 'ajustar' (próximo vago) ou 'ignorar' (sai no horário)
	const modoLimite = opcoes.limite || (usuario ? 'perguntar' : 'ajustar');
	const conflitos = [];
	// texto com IA (só quando pedido no agendamento manual; o automático nunca usa)
	if (opcoes.usarIa && !opcoes.texto && usuario && !opcoes.simulacao) {
		try {
			require(`${__hooks}/lib/plano.js`).exigirRecurso('ia', 'Texto com IA');
			opcoes = Object.assign({}, opcoes, { texto: require(`${__hooks}/lib/ia.js`).textoPara(app, oferta).texto });
		} catch (err) {
			avisos.push(`IA indisponível para "${oferta.getString('titulo').slice(0, 40)}" (${err.message || err}) — usado o modelo pronto.`);
		}
	}

	for (const gid of grupos) {
		let grupo;
		try {
			grupo = app.findRecordById('grupos', gid);
		} catch (_) {
			avisos.push('Grupo não encontrado.');
			continue;
		}
		const nome = grupo.getString('nome') || grupo.getString('chat_id');
		if (!grupo.getBool('ativo')) {
			avisos.push(`"${nome}" está desativado.`);
			continue;
		}
		if (!podeUsarGrupo(usuario, grupo)) {
			avisos.push(`Você não tem permissão para postar em "${nome}".`);
			continue;
		}
		if (dupHoras > 0 && !opcoes.forcar) {
			const desde = u.dataPB(Date.now() - dupHoras * 3600000);
			const dup = app.findRecordsByFilter(
				'posts',
				"oferta = {:o} && grupo = {:g} && status != 'cancelado' && status != 'erro' && agendado_para >= {:d}",
				'',
				1,
				0,
				{ o: oferta.id, g: grupo.id, d: desde }
			);
			if (dup.length) {
				avisos.push(`"${nome}": esta oferta já foi agendada/enviada nas últimas ${dupHoras}h.`);
				continue;
			}
		}
		// simulação (checagem do limite antes de gravar): não gera link de afiliado nem texto
		const montado = opcoes.simulacao
			? { modelo: null, texto: '(simulação)', base: '', variacao: 0, link: { rec: { id: '' } } }
			: montarTexto(app, oferta, grupo, opcoes);
		let horario;
		if (opcoes.quando === 'agora') horario = new Date();
		else if (quando) horario = quando;
		else if (opcoes.aPartirDe) {
			// bloco manual a partir de um horário: os automáticos daí em diante não contam (serão empurrados depois)
			horario = primeiroBuraco(app, grupo, cfg, opcoes.aPartirDe, automaticosDesde(app, grupo.id, opcoes.aPartirDe));
			if (opcoes.gruposTocados) opcoes.gruposTocados[grupo.id] = true;
		} else horario = proximoHorario(app, grupo, cfg);
		const ignorarAuto = opcoes.aPartirDe ? automaticosDesde(app, grupo.id, opcoes.aPartirDe) : null;
		const conflitosAntes = conflitos.length;
		const lim = limiteNoDia(cfg, horario, false);
		let furarLimite = false;
		if (lim && ocupadosNoDia(app, horario, ignorarAuto) >= lim) {
			if (modoLimite === 'ignorar') furarLimite = true;
			else {
				const pedido = horario;
				horario = encaixarNoLimite(app, grupo, cfg, horario, ignorarAuto);
				if (modoLimite === 'perguntar') {
					conflitos.push({
						titulo: oferta.getString('titulo').slice(0, 90),
						grupo: nome,
						pedido: u.dataPB(pedido),
						sugestao: u.dataPB(horario),
						limite: lim,
						fixo: opcoes.quando === 'agora' || !!quando
					});
				}
			}
		}

		// promoção que acaba antes do horário: o preço volta ao normal e o envio seria bloqueado
		const fimPromo = u.lerData(oferta, 'oferta_fim');
		if (fimPromo && horario.getTime() > fimPromo.getTime() - 5 * 60000) {
			const hh = (d) => {
				const t = require(`${__hooks}/lib/ferramentas.js`).horaBR(u.dataPB(d)); // dd/mm/aaaa hh:mm
				return `${t.slice(11)} de ${t.slice(0, 5)}`;
			};
			avisos.push(
				fimPromo.getTime() <= Date.now()
					? `"${nome}": a promoção de "${oferta.getString('titulo').slice(0, 40)}" já terminou — não agendado.`
					: `"${nome}": a promoção de "${oferta.getString('titulo').slice(0, 40)}" termina às ${hh(fimPromo)} e o horário seria ${hh(horario)} — não agendado (o preço volta ao normal antes).`
			);
			conflitos.length = conflitosAntes;
			continue;
		}

		const post = new Record(app.findCollectionByNameOrId('posts'));
		post.set('oferta', oferta.id);
		post.set('grupo', grupo.id);
		post.set('modelo', montado.modelo ? montado.modelo.id : '');
		post.set('texto', montado.texto);
		post.set('texto_base', montado.base);
		post.set('variacao', montado.variacao);
		post.set('preco_texto', oferta.getFloat('preco'));
		post.set('link', montado.link.rec.id);
		post.set('agendado_para', u.dataPB(horario));
		post.set('status', 'agendado');
		post.set('tentativas', 0);
		post.set('criado_por', usuario ? usuario.id : '');
		if (furarLimite) post.set('ignorar_limite', true);
		if (opcoes.forcar) post.set('forcado', true);
		app.save(post);
		// dois agendamentos da mesma oferta no mesmo canal ao mesmo tempo (toque duplo, agente + pessoa):
		// os dois passaram pela checagem acima; fica só o mais antigo
		if (dupHoras > 0 && !opcoes.forcar && !opcoes.simulacao) {
			const irmaos = app.findRecordsByFilter(
				'posts',
				"oferta = {:o} && grupo = {:g} && id != {:id} && status != 'cancelado' && status != 'erro' && created >= {:d}",
				'created,id',
				5,
				0,
				{ o: oferta.id, g: grupo.id, id: post.id, d: u.dataPB(Date.now() - 10 * 60000) }
			);
			const maisAntigo = irmaos.find((x) => x.getString('created') < post.getString('created') || (x.getString('created') === post.getString('created') && x.id < post.id));
			if (maisAntigo) {
				app.delete(post);
				avisos.push(`"${nome}": esta oferta acabou de ser agendada (pedido repetido ignorado).`);
				continue;
			}
		}
		criados.push({ id: post.id, grupo: nome, agendado_para: post.getString('agendado_para') });
	}

	if (opcoes.simulacao) return { criados, avisos, conflitos };
	if (criados.length && oferta.getString('status') !== 'aprovada') {
		oferta.set('status', 'aprovada');
		app.save(oferta);
	}
	if (criados.length) {
		u.auditar(app, usuario ? usuario.id : '', usuario ? 'post.agendar' : 'post.agendar_auto', `"${oferta.getString('titulo').slice(0, 80)}" em ${criados.length} grupo(s)`, oferta.id);
	}
	return { criados, avisos, conflitos };
}

/**
 * Roda `fn(app)` numa transação que é sempre desfeita: serve para simular o
 * agendamento e descobrir quais posts passariam do limite diário.
 */
function simular(app, fn) {
	let res = null;
	try {
		app.runInTransaction((tx) => {
			res = fn(tx);
			throw new Error('__simulacao__');
		});
	} catch (err) {
		if (res === null || String((err && err.message) || err).indexOf('__simulacao__') < 0) throw err;
	}
	return res;
}

/** Resumo dos conflitos de limite para a tela perguntar o que fazer. */
function resumoLimite(app, conflitos) {
	const u = util();
	const cfg = u.config(app);
	const dias = {};
	for (const c of conflitos) {
		const d = new Date(c.sugestao.replace(' ', 'T')).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
		dias[d] = (dias[d] || 0) + 1;
	}
	return {
		total: conflitos.length,
		limite: conflitos[0] ? conflitos[0].limite : limiteDiario(cfg, false),
		aquecendo: cfg.getBool('aquecimento_ativo') && !!cfg.getString('aquecimento_inicio') && limiteDiario(cfg, false) < (cfg.getInt('envio_max_dia') || 1e9),
		fixo: conflitos.some((c) => c.fixo),
		dias: Object.keys(dias).map((d) => ({ dia: d, qtd: dias[d] })),
		itens: conflitos.slice(0, 50)
	};
}

/** Envia os posts vencidos. Para por volta de 45 s para não sobrepor a próxima rodada. */
/**
 * Pega o post para envio de forma atômica: só UMA rodada do despacho consegue passar
 * de "agendado" para "enviando" (UPDATE condicional). Sem isso, duas rodadas ao mesmo
 * tempo (a anterior ainda enviando quando o cron do minuto seguinte começa, ou dois
 * processos no mesmo banco) liam "agendado" e as duas enviavam — mensagem repetida.
 */
function reservarPost(app, id) {
	const u = util();
	const agoraTxt = u.dataPB(new Date());
	const res = app
		.db()
		.newQuery("UPDATE posts SET status = 'enviando', updated = {:agora} WHERE id = {:id} AND status = 'agendado'")
		.bind({ id: id, agora: agoraTxt })
		.execute();
	if (!res || res.rowsAffected() !== 1) return false;
	// linha do tempo (o UPDATE direto não passa pelo hook)
	try {
		const p = app.findRecordById('posts', id);
		let lista = [];
		try {
			const v = JSON.parse(p.getString('eventos') || '[]');
			if (Array.isArray(v)) lista = v;
		} catch (_) {}
		lista.push({ em: new Date().toISOString(), de: 'agendado', para: 'enviando' });
		app.db()
			.newQuery('UPDATE posts SET eventos = {:ev} WHERE id = {:id}')
			.bind({ id: id, ev: JSON.stringify(lista.slice(-40)) })
			.execute();
	} catch (_) {}
	return true;
}

function despachar(app) {
	const u = util();
	// uma rodada por vez neste processo: se a anterior ainda está enviando, esta não começa
	const trava = $app.store().get('despacho_rodando');
	if (trava && Date.now() - Number(trava) < 10 * 60000) return { enviados: 0, motivo: 'rodada anterior ainda enviando' };
	$app.store().set('despacho_rodando', String(Date.now()));
	try {
		return despacharAgora(app, u);
	} finally {
		$app.store().remove('despacho_rodando');
	}
}

function despacharAgora(app, u) {
	const waha = require(`${__hooks}/lib/waha.js`);
	const cfg = u.config(app);
	if (cfg.getBool('envio_pausado')) return { enviados: 0, motivo: 'pausado' };

	const agora = new Date();
	let vencidos = app.findRecordsByFilter("posts", "status = 'agendado' && agendado_para <= {:a}", 'agendado_para', 20, 0, {
		a: u.dataPB(agora)
	});
	if (!vencidos.length) return { enviados: 0 };

	// número que vai enviar: o principal; se ele cair, o reserva (se houver e estiver conectado)
	let st;
	try {
		st = waha.status(app);
	} catch (_) {
		st = { status: 'OFFLINE' };
	}
	let sessaoEnvio = st.sessao || cfg.getString('waha_sessao') || 'default';
	let usandoReserva = false;
	if (st.status !== 'WORKING' && waha.sessaoReserva(app)) {
		try {
			const r = waha.status(app, waha.sessaoReserva(app));
			if (r.status === 'WORKING') {
				st = r;
				sessaoEnvio = r.sessao;
				usandoReserva = true;
			}
		} catch (_) {}
	}
	if (st.status !== 'WORKING') {
		let expirados = 0;
		// WhatsApp desconectado: não envia; o que ficou atrasado demais não sai depois (vira erro).
		for (const p of vencidos) {
			const quando = u.lerData(p, 'agendado_para');
			if (quando && agora - quando > 3 * 3600000) {
				p.set('status', 'erro');
				p.set('erro', 'Não enviado: WhatsApp desconectado por mais de 3 horas. Reagende se ainda fizer sentido.');
				app.save(p);
				expirados++;
			}
		}
		if (expirados) {
			require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', `${expirados} post(s) não saíram`, 'WhatsApp desconectado por mais de 3 horas. Reconecte e reagende.', {
				prioridade: 4,
				tags: ['warning'],
				caminho: '/fila'
			});
		}
		return { enviados: 0, motivo: 'whatsapp ' + st.status };
	}

	// limite diário do número (com aquecimento para número novo)
	const limite = limiteDiario(cfg, usandoReserva);
	let enviadosHoje = enviadosHojePor(app, sessaoEnvio, usandoReserva);
	if (limite > 0 && enviadosHoje >= limite) {
		// os que a pessoa confirmou "enviar mesmo passando do limite" saem; o resto vai para o próximo dia
		adiarParaAmanha(app, cfg, vencidos.filter((p) => !p.getBool('ignorar_limite')), `Limite de ${limite} posts/dia do número atingido`);
		vencidos = vencidos.filter((p) => p.getBool('ignorar_limite'));
		if (!vencidos.length) return { enviados: 0, motivo: 'limite diário' };
	}

	const inicio = Date.now();
	let enviados = 0;
	const cacheValidacao = {};
	for (let i = 0; i < vencidos.length; i++) {
		if (Date.now() - inicio > 45000) break;
		if (!reservarPost(app, vencidos[i].id)) continue; // outra rodada já pegou este post
		const p = app.findRecordById('posts', vencidos[i].id);

		let grupo = null;
		let saiu = false; // a mensagem já foi para o WhatsApp: daqui em diante, erro não pode virar reenvio
		try {
			grupo = app.findRecordById('grupos', p.getString('grupo'));
			if (!grupo.getBool('ativo')) throw new Error('Grupo desativado.');
			const chat = grupo.getString('chat_id');
			// rede de segurança: a mesma oferta acabou de sair neste canal por outro post (e ninguém pediu reenvio)
			if (!p.getBool('forcado')) {
				const recente = app.findRecordsByFilter(
					'posts',
					"oferta = {:o} && grupo = {:g} && id != {:id} && ((status = 'enviado' && enviado_em >= {:d}) || status = 'enviando')",
					'',
					1,
					0,
					{ o: p.getString('oferta'), g: p.getString('grupo'), id: p.id, d: u.dataPB(Date.now() - 30 * 60000) }
				);
				if (recente.length) {
					p.set('status', 'erro');
					p.set('erro', 'Esta oferta acabou de sair neste canal por outro post — não enviada de novo para não repetir. Use "Reenviar" se quiser mandar mesmo assim.');
					app.save(p);
					continue;
				}
			}
			if (cfg.getBool('envio_validar')) {
				const v = validarAntesDeEnviar(app, p, cfg, cacheValidacao);
				if (!v.ok) {
					p.set('status', 'erro');
					p.set('erro', v.motivo);
					app.save(p);
					require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', 'Post barrado na conferência de preço', `${grupo.getString('nome')}: ${v.motivo}`, {
						prioridade: 3,
						tags: ['mag'],
						caminho: '/fila'
					});
					continue;
				}
				if (v.texto && v.texto !== p.getString('texto')) {
					p.set('texto', v.texto);
					app.save(p);
				}
			}
			// canal (@newsletter) não tem "digitando": publica direto
			const canal = waha.ehCanal(chat);
			if (!canal) {
				waha.digitando(app, chat, true, sessaoEnvio);
				sleep(u.aleatorioEntre(1500, 3500));
			}
			let msgId = '';
			const textoPost = p.getString('texto');
			const inicioEnvio = Math.floor(Date.now() / 1000);
			let semConfirmacao = false;
			/**
			 * Formato principal falhou: só tenta outro formato se teve certeza de que não saiu.
			 * Sem resposta / erro 5xx do WAHA ("incerto"): confere no chat; se achou ou não deu
			 * para conferir, considera enviado (melhor do que a mesma oferta duas vezes).
			 */
			const reserva = (err, tentarOutro) => {
				if (err && err.incerto) {
					const achou = waha.jaEnviada(app, chat, textoPost, sessaoEnvio, inicioEnvio);
					if (achou !== false) {
						semConfirmacao = achou === null;
						console.log('[despacho] envio sem resposta, mas', achou ? 'a mensagem está no chat' : 'não deu para conferir', '— não reenvia');
						return '';
					}
				}
				return tentarOutro();
			};
			// texto simples; se ficar sem resposta, também confere antes de cair na nova tentativa
			const textoSeguro = () => {
				try {
					return waha.enviarTexto(app, chat, textoPost, sessaoEnvio);
				} catch (errTexto) {
					return reserva(errTexto, () => {
						throw errTexto;
					});
				}
			};
			const formato = cfg.getString('envio_formato') || 'link_grande';
			let ofertaEnvio = null;
			try {
				ofertaEnvio = app.findRecordById('ofertas', p.getString('oferta'));
			} catch (_) {}
			let foto = '';
			const infoPrevia = {};
			if (formato === 'imagem' && textoPost.length <= 1000 && ofertaEnvio) foto = ofertaEnvio.getString('imagem_url');
			const urlNoTexto = (/https?:\/\/[^\s*_~]+/.exec(textoPost) || [''])[0];
			if (formato === 'link_grande' && urlNoTexto && ofertaEnvio) {
				// cartão de prévia grande (foto em alta em cima do título/preço); se o WAHA não suportar, texto com prévia comum
				let desc = '';
				if (ofertaEnvio.getFloat('preco') > 0) {
					desc = 'Por ' + u.brl(ofertaEnvio.getFloat('preco'));
					if (ofertaEnvio.getFloat('desconto') > 0) desc += ` (${Math.round(ofertaEnvio.getFloat('desconto'))}% OFF)`;
				}
				try {
					msgId = waha.enviarPreviaGrande(app, chat, textoPost, { url: urlNoTexto, titulo: ofertaEnvio.getString('titulo'), descricao: desc, imagem: ofertaEnvio.getString('imagem_url') }, sessaoEnvio, infoPrevia);
				} catch (errPrevia) {
					console.log('[despacho] prévia grande falhou:', errPrevia);
					msgId = reserva(errPrevia, textoSeguro);
				}
			} else if (foto) {
				// foto grande com o texto na legenda; se o WhatsApp recusar a imagem, cai para texto com prévia
				try {
					msgId = waha.enviarImagem(app, chat, foto, textoPost, sessaoEnvio);
				} catch (errFoto) {
					console.log('[despacho] imagem falhou:', errFoto);
					msgId = reserva(errFoto, textoSeguro);
				}
			} else {
				// sem formato alternativo: se não saiu, cai no tratamento de erro (nova tentativa em 5 min)
				msgId = textoSeguro();
			}
			saiu = true;
			if (!canal) waha.digitando(app, chat, false, sessaoEnvio);
			p.set('sessao', sessaoEnvio);
			p.set('status', 'enviado');
			p.set('enviado_em', u.dataPB(new Date()));
			p.set('waha_msg_id', msgId);
			p.set(
				'erro',
				semConfirmacao
					? 'O WhatsApp não confirmou o envio a tempo; não reenviado para não repetir. Confira no canal.'
					: infoPrevia.semFotoGrande
						? 'Saiu, mas o WhatsApp não gerou a foto grande da prévia (ficou com a foto pequena).'
						: ''
			);
			app.save(p);
			try {
				const of = app.findRecordById('ofertas', p.getString('oferta'));
				of.set('ultimo_envio', u.dataPB(new Date()));
				app.save(of);
			} catch (_) {}
			enviados++;
			enviadosHoje++;
			if (limite > 0 && enviadosHoje >= limite) {
				const resto = vencidos
					.slice(i + 1)
					.map((x) => app.findRecordById('posts', x.id))
					.filter((x) => x.getString('status') === 'agendado' && !x.getBool('ignorar_limite'));
				adiarParaAmanha(app, cfg, resto, `Limite de ${limite} posts/dia do número atingido`);
				break;
			}
		} catch (err) {
			if (saiu) {
				// a mensagem saiu; só a gravação depois falhou: marca como enviado, nunca reenvia
				console.log('[despacho] erro depois de enviar (não reenvia):', err);
				try {
					const pp = app.findRecordById('posts', p.id);
					pp.set('status', 'enviado');
					pp.set('enviado_em', u.dataPB(new Date()));
					pp.set('sessao', sessaoEnvio);
					app.save(pp);
				} catch (err2) {
					console.log('[despacho] não consegui marcar como enviado:', err2);
				}
				continue;
			}
			const tent = p.getInt('tentativas') + 1;
			const msg = String((err && err.message) || err).slice(0, 500);
			p.set('tentativas', tent);
			p.set('erro', msg);
			if (tent < 3) {
				p.set('status', 'agendado');
				p.set('agendado_para', u.dataPB(Date.now() + 5 * 60000));
			} else {
				p.set('status', 'erro');
			}
			app.save(p);
			if (tent >= 3) {
				require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', 'Post não saiu', `${grupo ? grupo.getString('nome') : 'Canal'}: ${msg}`, {
					prioridade: 4,
					tags: ['warning'],
					caminho: '/fila'
				});
			}
		}
		const restante = vencidos.length - i - 1;
		if (restante > 0) {
			const pausa = u.aleatorioEntre(cfg.getInt('envio_pausa_min_seg'), cfg.getInt('envio_pausa_max_seg')) * 1000;
			if (Date.now() - inicio + pausa > 45000) break;
			sleep(pausa);
		}
	}
	return { enviados };
}

/**
 * Limite de posts por dia do número. Com aquecimento ligado, número novo começa
 * em `aquecimento_inicial` e sobe `aquecimento_passo` por dia até o limite.
 */
function limiteDiario(cfg, reserva) {
	return limiteNoDia(cfg, new Date(), reserva);
}

/** Limite do número num dia qualquer (o aquecimento conta dias de calendário). */
function limiteNoDia(cfg, data, reserva) {
	const u = util();
	// teto do plano (se houver) vale mesmo que a configuração peça mais
	const tetoPlano = require(`${__hooks}/lib/plano.js`).atual().max_posts_dia;
	let max = cfg.getInt('envio_max_dia');
	if (tetoPlano && (!max || max > tetoPlano)) max = tetoPlano;
	if (reserva || !cfg.getBool('aquecimento_ativo')) return max;
	const inicio = u.lerData(cfg, 'aquecimento_inicio');
	if (!inicio) return max;
	const d0 = new Date(inicio.getTime());
	d0.setHours(0, 0, 0, 0);
	const d1 = new Date(new Date(data).getTime());
	d1.setHours(0, 0, 0, 0);
	const dias = Math.max(0, Math.round((d1.getTime() - d0.getTime()) / 86400000));
	const aquecido = (cfg.getInt('aquecimento_inicial') || 10) + dias * (cfg.getInt('aquecimento_passo') || 10);
	return max > 0 ? Math.min(max, aquecido) : aquecido;
}

/**
 * Começo da contagem do limite num dia: meia-noite, ou a hora em que o número
 * atual foi conectado (aquecimento), se foi nesse dia — o que o número
 * anterior enviou antes da troca não conta para o número novo.
 */
function inicioContagem(app, diaIni) {
	const u = util();
	const cfg = u.config(app);
	const ini = new Date(new Date(diaIni).getTime());
	ini.setHours(0, 0, 0, 0);
	if (!cfg.getBool('aquecimento_ativo')) return ini;
	const conectado = u.lerData(cfg, 'aquecimento_inicio');
	return conectado && conectado > ini ? conectado : ini;
}

function enviadosHojePor(app, sessao, reserva) {
	const u = util();
	const desde = reserva ? (() => {
		const h = new Date();
		h.setHours(0, 0, 0, 0);
		return h;
	})() : inicioContagem(app, new Date());
	return app.countRecords(
		'posts',
		$dbx.exp("status = 'enviado' AND enviado_em >= {:d} AND (sessao = {:s} OR sessao = '')", { d: u.dataPB(desde), s: sessao })
	);
}

/** Posts que ocupam o limite de um dia: agendados/enviando para o dia + enviados no dia. */
function ocupadosNoDia(app, data, ignorar) {
	const u = util();
	const ini = new Date(new Date(data).getTime());
	ini.setHours(0, 0, 0, 0);
	const fim = new Date(ini.getTime());
	fim.setDate(fim.getDate() + 1);
	let ign = '';
	const params = { a: u.dataPB(ini), b: u.dataPB(fim) };
	(ignorar || []).slice(0, 200).forEach((id, i) => {
		ign += ` AND id != {:ig${i}}`;
		params['ig' + i] = id;
	});
	return (
		app.countRecords('posts', $dbx.exp("(status = 'agendado' OR status = 'enviando') AND agendado_para >= {:a} AND agendado_para < {:b}" + ign, params)) +
		app.countRecords('posts', $dbx.exp("status = 'enviado' AND enviado_em >= {:c} AND enviado_em < {:b}", { c: u.dataPB(inicioContagem(app, ini)), b: params.b }))
	);
}

/** Início da janela de envio no dia seguinte ao de `data`. */
function inicioDoDiaSeguinte(cfg, data) {
	const u = util();
	const ini = u.minutosDe(cfg.getString('envio_inicio'), 480);
	const d = new Date(new Date(data).getTime());
	d.setDate(d.getDate() + 1);
	d.setHours(Math.floor(ini / 60), ini % 60, 0, 0);
	return d;
}

/**
 * Leva um horário para o primeiro dia que ainda cabe no limite diário do número
 * (aquecimento incluído). Assim a Programação já mostra o dia em que o post vai
 * sair, em vez de ele ser empurrado de um dia para o outro na hora do envio.
 */
function encaixarNoLimite(app, grupo, cfg, horario, ignorar) {
	let h = horario;
	for (let i = 0; i < 60; i++) {
		const lim = limiteNoDia(cfg, h, false);
		if (!lim || ocupadosNoDia(app, h, ignorar) < lim) return h;
		h = proximoHorario(app, grupo, cfg, inicioDoDiaSeguinte(cfg, h), ignorar);
	}
	return h;
}

/**
 * Reorganiza a fila pela capacidade de cada dia: o que passa do limite do dia
 * vai para o dia seguinte (na ordem), até tudo caber. Devolve quantos mudaram.
 */
function reorganizarPeloLimite(app) {
	const u = util();
	const cfg = u.config(app);
	let movidos = 0;
	const dia = new Date();
	dia.setHours(0, 0, 0, 0);
	for (let k = 0; k < 90; k++) {
		const lim = limiteNoDia(cfg, dia, false);
		if (!lim) break;
		const fim = new Date(dia.getTime());
		fim.setDate(fim.getDate() + 1);
		const posts = app.findRecordsByFilter("posts", "(status = 'agendado' || status = 'enviando') && agendado_para >= {:a} && agendado_para < {:b}", 'agendado_para,id', 2000, 0, {
			a: k === 0 ? '2000-01-01 00:00:00.000Z' : u.dataPB(dia),
			b: u.dataPB(fim)
		});
		const enviados = app.countRecords('posts', $dbx.exp("status = 'enviado' AND enviado_em >= {:a} AND enviado_em < {:b}", { a: u.dataPB(inicioContagem(app, dia)), b: u.dataPB(fim) }));
		const livres = Math.max(0, lim - enviados);
		const depois = app.countRecords('posts', $dbx.exp("status = 'agendado' AND agendado_para >= {:b}", { b: u.dataPB(fim) }));
		if (posts.length <= livres && !depois) break;
		const quando = new Date(inicioDoDiaSeguinte(cfg, dia).getTime());
		for (const p of posts.slice(livres)) {
			if (p.getString('status') !== 'agendado') continue;
			const grupo = app.findRecordById('grupos', p.getString('grupo'));
			const novo = proximoHorario(app, grupo, cfg, quando, [p.id]);
			p.set('agendado_para', u.dataPB(novo));
			p.set('erro', `Limite de ${lim} posts/dia do número — remarcado para ${novo.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}.`);
			app.save(p);
			movidos++;
		}
		dia.setDate(dia.getDate() + 1);
	}
	return movidos;
}

/** Total enviado hoje por todos os números (para a tela). */
function enviadosHoje(app) {
	const u = util();
	return app.countRecords('posts', $dbx.exp("status = 'enviado' AND enviado_em >= {:d}", { d: u.dataPB(inicioContagem(app, new Date())) }));
}

/** Passa posts para o próximo dia (início da janela), mantendo o ritmo de cada grupo. */
function adiarParaAmanha(app, cfg, posts, motivo) {
	const u = util();
	if (posts.length) {
		// avisa uma vez por dia: sem isso os posts "sumiam" do dia sem ninguém saber
		const hojeStr = new Date().toISOString().slice(0, 10);
		const c = u.config(app);
		if (c.getString('limite_avisado_em') !== hojeStr) {
			c.set('limite_avisado_em', hojeStr);
			app.save(c);
			require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', 'Limite diário de posts atingido', `${motivo}. Os posts que faltavam hoje foram remarcados para amanhã. Ajuste em Configurações → Envio.`, {
				prioridade: 4,
				tags: ['hourglass'],
				caminho: '/fila'
			});
			u.auditar(app, '', 'fila.limite', `${motivo} — posts restantes remarcados para amanhã`, '');
		}
	}
	const amanha = new Date();
	amanha.setDate(amanha.getDate() + 1);
	amanha.setHours(Math.floor(u.minutosDe(cfg.getString('envio_inicio'), 480) / 60), u.minutosDe(cfg.getString('envio_inicio'), 480) % 60, 0, 0);
	for (const p of posts) {
		try {
			const grupo = app.findRecordById('grupos', p.getString('grupo'));
			const novo = encaixarNoLimite(app, grupo, cfg, proximoHorario(app, grupo, cfg, amanha, [p.id]), [p.id]);
			p.set('agendado_para', u.dataPB(novo));
			p.set('erro', `${motivo} — remarcado para ${novo.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}.`);
			app.save(p);
		} catch (err) {
			console.log('[limite] não remarcou', p.id, err);
		}
	}
}

/** Posts presos em "enviando" (servidor reiniciou no meio): não reenviamos às cegas. */
function destravar(app) {
	const u = util();
	const presos = app.findRecordsByFilter("posts", "status = 'enviando' && updated <= {:d}", '', 50, 0, { d: u.dataPB(Date.now() - 10 * 60000) });
	for (const p of presos) {
		p.set('status', 'erro');
		p.set('erro', 'Envio interrompido — confira no grupo se a mensagem saiu antes de reenviar.');
		app.save(p);
	}
	return presos.length;
}

module.exports = { atualizarPostsDoModelo, primeiroBuraco, simular, resumoLimite, reorganizarPeloLimite, encaixarNoLimite, limiteNoDia, ocupadosNoDia, enviadosHoje, intervaloMinutos, automaticosDesde, empurrarAutomaticos, lerHorarios, limiteDiario, avisosDoModelo, validarAntesDeEnviar, renderizarPost, urlDoLink, destinosDaCategoria, ajustarJanela, proximoHorario, escolherModelo, linkCurto, montarTexto, agendar, despachar, destravar, podeUsarGrupo };
