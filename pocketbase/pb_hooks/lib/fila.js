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

function proximoHorario(app, grupo, cfg, minimo) {
	const u = util();
	const intervalo = grupo.getInt('intervalo_min') || cfg.getInt('envio_intervalo_min') || 20;
	let candidato = minimo ? new Date(minimo.getTime()) : new Date();
	const ultimos = app.findRecordsByFilter(
		'posts',
		"grupo = {:g} && (status = 'agendado' || status = 'enviando' || status = 'enviado')",
		'-agendado_para',
		1,
		0,
		{ g: grupo.id }
	);
	if (ultimos.length) {
		const ultimo = u.lerData(ultimos[0], 'agendado_para');
		if (ultimo) {
			const depois = new Date(ultimo.getTime() + intervalo * 60000);
			if (depois > candidato) candidato = depois;
		}
	}
	candidato.setSeconds(0, 0);
	return ajustarJanela(candidato, u.minutosDe(cfg.getString('envio_inicio'), 8 * 60), u.minutosDe(cfg.getString('envio_fim'), 22 * 60));
}

/** Escolhe o modelo: o pedido → o do grupo → o da categoria → o padrão → qualquer um. */
function escolherModelo(app, modeloId, grupo, oferta) {
	const tentar = (id) => {
		if (!id) return null;
		try {
			return app.findRecordById('modelos', id);
		} catch (_) {
			return null;
		}
	};
	let m = tentar(modeloId) || tentar(grupo && grupo.getString('modelo'));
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
	return m;
}

/** Link curto (um por oferta + grupo). Gera o link de afiliado na plataforma na primeira vez. */
function linkCurto(app, oferta, grupo) {
	const u = util();
	let link = null;
	const achados = app.findRecordsByFilter('links', 'oferta = {:o} && grupo = {:g}', '-created', 1, 0, { o: oferta.id, g: grupo ? grupo.id : '' });
	if (achados.length) link = achados[0];
	if (!link) {
		const plat = require(`${__hooks}/lib/plataformas/index.js`).obter(oferta.getString('plataforma'));
		const origem = oferta.getString('link_produto') || oferta.getString('link_oferta');
		if (!origem) throw new BadRequestError('Oferta sem link do produto.');
		const subId = grupo ? 'g' + grupo.id : 'avulso';
		const destino = plat.gerarLinkAfiliado(app, origem, [subId]);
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
	if (!base) {
		modeloRec = escolherModelo(app, opcoes && opcoes.modelo, grupo, oferta);
		base = modelo.sortearVariacao(modeloRec ? modelo.variacoesDe(modeloRec) : []);
	}
	let texto = modelo.renderizar(base, modelo.variaveis(modelo.ofertaParaObjeto(oferta), link.url));
	// garante que o link sempre vai no post, mesmo se o modelo esquecer o {link}
	if (texto.indexOf(link.url) < 0) texto = `${texto}\n\n${link.url}`;
	return { texto, modelo: modeloRec, link };
}

function podeUsarGrupo(usuario, grupo) {
	if (!usuario) return true; // modo automático (sistema)
	if (usuario.getString('role') === 'dono') return true;
	const editores = grupo.get('editores') || [];
	const lista = Array.isArray(editores) ? editores : [];
	return lista.length === 0 || lista.indexOf(usuario.id) >= 0;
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
		const montado = montarTexto(app, oferta, grupo, opcoes);
		let horario;
		if (opcoes.quando === 'agora') horario = new Date();
		else if (quando) horario = quando;
		else horario = proximoHorario(app, grupo, cfg);

		const post = new Record(app.findCollectionByNameOrId('posts'));
		post.set('oferta', oferta.id);
		post.set('grupo', grupo.id);
		post.set('modelo', montado.modelo ? montado.modelo.id : '');
		post.set('texto', montado.texto);
		post.set('link', montado.link.rec.id);
		post.set('agendado_para', u.dataPB(horario));
		post.set('status', 'agendado');
		post.set('tentativas', 0);
		post.set('criado_por', usuario ? usuario.id : '');
		app.save(post);
		criados.push({ id: post.id, grupo: nome, agendado_para: post.getString('agendado_para') });
	}

	if (criados.length && oferta.getString('status') !== 'aprovada') {
		oferta.set('status', 'aprovada');
		app.save(oferta);
	}
	if (criados.length) {
		u.auditar(app, usuario ? usuario.id : '', usuario ? 'post.agendar' : 'post.agendar_auto', `"${oferta.getString('titulo').slice(0, 80)}" em ${criados.length} grupo(s)`, oferta.id);
	}
	return { criados, avisos };
}

/** Envia os posts vencidos. Para por volta de 45 s para não sobrepor a próxima rodada. */
function despachar(app) {
	const u = util();
	const waha = require(`${__hooks}/lib/waha.js`);
	const cfg = u.config(app);
	if (cfg.getBool('envio_pausado')) return { enviados: 0, motivo: 'pausado' };

	const agora = new Date();
	const vencidos = app.findRecordsByFilter("posts", "status = 'agendado' && agendado_para <= {:a}", 'agendado_para', 20, 0, {
		a: u.dataPB(agora)
	});
	if (!vencidos.length) return { enviados: 0 };

	let st;
	try {
		st = waha.status(app);
	} catch (_) {
		st = { status: 'OFFLINE' };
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

	const inicio = Date.now();
	let enviados = 0;
	for (let i = 0; i < vencidos.length; i++) {
		if (Date.now() - inicio > 45000) break;
		const p = app.findRecordById('posts', vencidos[i].id);
		if (p.getString('status') !== 'agendado') continue;
		p.set('status', 'enviando');
		app.save(p);

		let grupo = null;
		try {
			grupo = app.findRecordById('grupos', p.getString('grupo'));
			if (!grupo.getBool('ativo')) throw new Error('Grupo desativado.');
			const chat = grupo.getString('chat_id');
			// canal (@newsletter) não tem "digitando": publica direto
			const canal = waha.ehCanal(chat);
			if (!canal) {
				waha.digitando(app, chat, true);
				sleep(u.aleatorioEntre(1500, 3500));
			}
			const msgId = waha.enviarTexto(app, chat, p.getString('texto'));
			if (!canal) waha.digitando(app, chat, false);
			p.set('status', 'enviado');
			p.set('enviado_em', u.dataPB(new Date()));
			p.set('waha_msg_id', msgId);
			p.set('erro', '');
			app.save(p);
			try {
				const of = app.findRecordById('ofertas', p.getString('oferta'));
				of.set('ultimo_envio', u.dataPB(new Date()));
				app.save(of);
			} catch (_) {}
			enviados++;
		} catch (err) {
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

module.exports = { destinosDaCategoria, ajustarJanela, proximoHorario, escolherModelo, linkCurto, montarTexto, agendar, despachar, destravar, podeUsarGrupo };
