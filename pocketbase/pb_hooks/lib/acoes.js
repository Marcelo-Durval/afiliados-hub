/// <reference path="../../pb_data/types.d.ts" />

/**
 * Ações num post (editar, cancelar, enviar agora, voltar para a fila, reenviar). Usado pela rota da
 * Programação e pelas ferramentas da API para IA pessoal — a mesma regra nos dois.
 * Devolve o objeto de resposta (ou { confirmar_limite } quando precisa da decisão da pessoa).
 */
function acaoPost(app, user, postId, b) {
	const u = require(`${__hooks}/lib/util.js`);
	const p = app.findRecordById('posts', postId);
	const grupo = app.findRecordById('grupos', p.getString('grupo'));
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
					p.set('preco_texto', app.findRecordById('ofertas', p.getString('oferta')).getFloat('preco'));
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
					titulo = app.findRecordById('ofertas', p.getString('oferta')).getString('titulo');
				} catch (_) {}
				const motivo = p.getString('motivo_cancelamento');
				require(`${__hooks}/lib/ntfy.js`).enviar(
					app,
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
				const cfgL = u.config(app);
				const agora = new Date();
				const lim = fila.limiteNoDia(cfgL, agora, false);
				let quando = agora;
				if (lim && fila.ocupadosNoDia(app, agora, [p.id]) >= lim) {
					const sugestao = fila.encaixarNoLimite(app, grupo, cfgL, agora, [p.id]);
					if (b.limite === 'ignorar') p.set('ignorar_limite', true);
					else if (b.limite === 'ajustar') quando = sugestao;
					else {
						let titulo = '';
						try {
							titulo = app.findRecordById('ofertas', p.getString('oferta')).getString('titulo');
						} catch (_) {}
						return ({
							confirmar_limite: fila.resumoLimite(app, [{ titulo: titulo.slice(0, 90), grupo: grupo.getString('nome'), pedido: u.dataPB(agora), sugestao: u.dataPB(sugestao), limite: lim, fixo: true }])
						});
					}
				}
				p.set('agendado_para', u.dataPB(quando));
				// barrado porque o preço mudou e a pessoa mandou enviar mesmo assim: aceita o preço atual
				// (senão a conferência compara de novo com o preço antigo do texto e barra outra vez)
				if (st === 'erro' && /O preço (subiu|mudou)/.test(p.getString('erro'))) {
					try {
						const of = app.findRecordById('ofertas', p.getString('oferta'));
						const precoAgora = of.getFloat('preco');
						if (precoAgora > 0) {
							p.set('preco_texto', precoAgora);
							precoAceito = precoAgora;
							const base = p.getString('texto_base');
							if (base) {
								const linkRec = app.findRecordById('links', p.getString('link'));
								p.set('texto', fila.renderizarPost(of, base, fila.urlDoLink(app, linkRec), p.getString('grupo')));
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
		case 'restaurar':
			// cancelado → volta para a fila: no horário original se ainda der, senão no 1º horário livre do canal
			if (st !== 'cancelado') throw new BadRequestError('Só posts cancelados voltam para a fila.');
			{
				const fila = require(`${__hooks}/lib/fila.js`);
				const cfgR = u.config(app);
				let of;
				try {
					of = app.findRecordById('ofertas', p.getString('oferta'));
				} catch (_) {
					throw new BadRequestError('A oferta deste post não existe mais.');
				}
				if (of.getString('status') === 'descartada') throw new BadRequestError('A oferta foi descartada — restaure a oferta antes.');
				const dup = app.countRecords(
					'posts',
					$dbx.exp("oferta = {:o} AND grupo = {:g} AND id != {:id} AND status IN ('agendado', 'enviando')", { o: of.id, g: grupo.id, id: p.id })
				);
				if (dup) throw new BadRequestError(`Esta oferta já tem outro post agendado em ${grupo.getString('nome')}.`);
				const original = u.lerData(p, 'agendado_para');
				const desde = original && original.getTime() > Date.now() + 60000 ? original : new Date();
				let quando = fila.primeiroBuraco(app, grupo, cfgR, desde, [p.id]);
				quando = fila.encaixarNoLimite(app, grupo, cfgR, quando, [p.id]);
				p.set('agendado_para', u.dataPB(quando));
				p.set('status', 'agendado');
				p.set('tentativas', 0);
				p.set('erro', '');
				p.set('ignorar_limite', false);
				p.set('cancelado_por', '');
				p.set('cancelado_em', '');
				p.set('motivo_cancelamento', '');
				if (of.getString('status') !== 'aprovada') {
					of.set('status', 'aprovada');
					app.save(of);
				}
			}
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
				app.save(novo);
				u.auditar(app, user.id, 'post.reenviar', grupo.getString('nome'), novo.id);
				return ({ ok: true, id: novo.id });
			}
		default:
			throw new BadRequestError('Ação inválida.');
	}
	app.save(p);
	let desc = grupo.getString('nome');
	try {
		desc += ' · ' + app.findRecordById('ofertas', p.getString('oferta')).getString('titulo').slice(0, 120);
	} catch (_) {}
	if (b.acao === 'cancelar' && p.getString('motivo_cancelamento')) desc += ' — motivo: ' + p.getString('motivo_cancelamento');
	u.auditar(app, user.id, 'post.' + b.acao, desc, p.id);
	// cancelou o último post da oferta (nada agendado nem enviado): ela volta para "Novas"
	let voltouParaNovas = false;
	if (b.acao === 'cancelar') {
		try {
			const outros = app.countRecords('posts', $dbx.exp("oferta = {:o} AND status IN ('agendado', 'enviando', 'enviado')", { o: p.getString('oferta') }));
			const of = app.findRecordById('ofertas', p.getString('oferta'));
			if (!outros && of.getString('status') === 'aprovada') {
				of.set('status', 'nova');
				app.save(of);
				voltouParaNovas = true;
			}
		} catch (_) {}
	}
	return ({ ok: true, voltou_para_novas: voltouParaNovas, preco_aceito: precoAceito, texto_atualizado: textoAtualizado, agendado_para: p.getString('agendado_para') });
}

/**
 * Vários posts de uma vez (seleção na Programação):
 *   reagendar — a partir de `a_partir` (ou já), cada um no 1º horário livre do canal, na ordem
 *               em que estavam; respeita intervalo, janela, horários de pico e limite do dia.
 *   cancelar  — cancela (a oferta volta para "Novas" se não tiver outro post).
 */
function acaoLote(app, user, ids, b) {
	const u = require(`${__hooks}/lib/util.js`);
	const fila = require(`${__hooks}/lib/fila.js`);
	const lista = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean).slice(0, 500);
	if (!lista.length) throw new BadRequestError('Selecione ao menos um post.');
	const posts = [];
	for (const id of lista) {
		try {
			const p = app.findRecordById('posts', id);
			if (p.getString('status') === 'agendado' || p.getString('status') === 'erro') posts.push(p);
		} catch (_) {}
	}
	if (!posts.length) throw new BadRequestError('Nenhum dos posts selecionados está na fila (agendado ou com erro).');
	posts.sort((x, y) => (x.getString('agendado_para') < y.getString('agendado_para') ? -1 : 1));
	const feitos = [];
	const erros = [];
	let ofertasDeVolta = 0;
	if (b.acao === 'cancelar') {
		for (const p of posts) {
			try {
				const r = acaoPost(app, user, p.id, { acao: 'cancelar', motivo: b.motivo || '' });
				if (r.voltou_para_novas) ofertasDeVolta++;
				feitos.push(p.id);
			} catch (err) {
				erros.push(String((err && err.message) || err).slice(0, 160));
			}
		}
		return { ok: true, feitos: feitos.length, erros, ofertas_de_volta: ofertasDeVolta };
	}
	if (b.acao !== 'reagendar') throw new BadRequestError('Ação inválida.');
	let desde = new Date();
	if (b.a_partir) {
		desde = new Date(b.a_partir);
		if (isNaN(desde.getTime())) throw new BadRequestError('Data/hora inválida.');
	}
	const cfg = u.config(app);
	const grupos = {};
	// os horários antigos dos selecionados ficam livres; cada um que encaixa passa a ocupar o seu
	const pendentes = posts.map((p) => p.id);
	const horarios = [];
	for (const p of posts) {
		try {
			const gid = p.getString('grupo');
			const g = grupos[gid] || (grupos[gid] = app.findRecordById('grupos', gid));
			let quando = fila.primeiroBuraco(app, g, cfg, desde, pendentes);
			quando = fila.encaixarNoLimite(app, g, cfg, quando, pendentes);
			acaoPost(app, user, p.id, { acao: 'editar', agendado_para: quando.toISOString() });
			feitos.push(p.id);
			horarios.push(quando.getTime());
		} catch (err) {
			erros.push(String((err && err.message) || err).slice(0, 160));
		}
		pendentes.splice(pendentes.indexOf(p.id), 1);
	}
	horarios.sort((x, y) => x - y);
	return {
		ok: true,
		feitos: feitos.length,
		erros,
		primeiro: horarios.length ? u.dataPB(new Date(horarios[0])) : '',
		ultimo: horarios.length ? u.dataPB(new Date(horarios[horarios.length - 1])) : ''
	};
}

module.exports = { acaoPost, acaoLote };
