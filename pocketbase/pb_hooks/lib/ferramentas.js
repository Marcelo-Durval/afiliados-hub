/// <reference path="../../pb_data/types.d.ts" />

/**
 * Ferramentas da API para IA pessoal: a pessoa conecta o Afiliados Hub no Claude,
 * ChatGPT, Gemini… (MCP em /mcp, ou REST + OpenAPI em /api/ia) e opera conversando:
 * buscar e importar ofertas, categorizar, agendar, ver e mexer na fila.
 *
 * Cada ferramenta age com o usuário dono do token e respeita o perfil dele:
 * analista só lê; editor e dono também alteram. As regras são as mesmas do app
 * (fila.agendar, acoes.acaoPost, ofertas.gravarBusca…).
 */

const ESCRITA = ['dono', 'editor'];
const BRASILIA_MS = 3 * 3600000; // Brasil sem horário de verão

function util() {
	return require(`${__hooks}/lib/util.js`);
}

/** Data do PocketBase (UTC) → "dd/mm/aaaa hh:mm" no horário de Brasília. */
function horaBR(s) {
	if (!s) return '';
	const d = new Date(String(s).replace(' ', 'T'));
	if (isNaN(d.getTime())) return '';
	const b = new Date(d.getTime() - BRASILIA_MS);
	const p = (n) => String(n).padStart(2, '0');
	return `${p(b.getUTCDate())}/${p(b.getUTCMonth() + 1)}/${b.getUTCFullYear()} ${p(b.getUTCHours())}:${p(b.getUTCMinutes())}`;
}

/** "2026-12-08T10:00" (sem fuso) é horário de Brasília; com Z/offset vale como está. */
function lerHorario(v) {
	const s = String(v || '').trim();
	if (!s || s === 'proximo' || s === 'agora') return s || 'proximo';
	const comFuso = /(Z|[+-]\d{2}:?\d{2})$/i.test(s);
	const d = new Date(comFuso ? s : s.replace(' ', 'T') + '-03:00');
	if (isNaN(d.getTime())) throw new BadRequestError('Horário inválido. Use "proximo", "agora" ou data e hora (ex.: 2026-12-08T10:00, horário de Brasília).');
	return d.toISOString();
}

function lista(v) {
	if (Array.isArray(v)) return v.map(String).filter(Boolean);
	if (v == null || v === '') return [];
	return String(v)
		.split(',')
		.map((x) => x.trim())
		.filter(Boolean);
}

function limiteDe(v, padrao, max) {
	const n = Math.floor(Number(v || padrao));
	return Math.max(1, Math.min(max, isFinite(n) ? n : padrao));
}

function resumoOferta(app, o, cats) {
	const u = util();
	let categoria = '';
	const c = o.getString('categoria');
	if (c) {
		if (cats && cats[c] !== undefined) categoria = cats[c];
		else {
			try {
				categoria = app.findRecordById('categorias', c).getString('nome');
			} catch (_) {}
			if (cats) cats[c] = categoria;
		}
	}
	return {
		id: o.id,
		titulo: o.getString('titulo'),
		plataforma: o.getString('plataforma'),
		loja: o.getString('loja'),
		loja_oficial: o.getBool('loja_oficial'),
		preco: o.getFloat('preco'),
		preco_texto: o.getFloat('preco') > 0 ? u.brl(o.getFloat('preco')) : '',
		preco_de: o.getFloat('preco_de') || null,
		desconto_pct: Math.round(o.getFloat('desconto')) || 0,
		comissao_pct: o.getFloat('comissao_taxa') || null,
		vendas: o.getInt('vendas') || null,
		avaliacao: o.getFloat('avaliacao') || null,
		cupom: o.getString('cupom'),
		status: o.getString('status'),
		categoria_id: c,
		categoria: categoria,
		nota: o.getInt('score') || null,
		link_produto: o.getString('link_produto'),
		criada: horaBR(o.getString('created'))
	};
}

function resumoPost(app, p, cache) {
	const pega = (col, id, campo) => {
		if (!id) return '';
		const k = col + ':' + id;
		if (cache[k] === undefined) {
			try {
				cache[k] = app.findRecordById(col, id).getString(campo);
			} catch (_) {
				cache[k] = '';
			}
		}
		return cache[k];
	};
	return {
		id: p.id,
		status: p.getString('status'),
		oferta_id: p.getString('oferta'),
		oferta: pega('ofertas', p.getString('oferta'), 'titulo'),
		canal_id: p.getString('grupo'),
		canal: pega('grupos', p.getString('grupo'), 'nome'),
		agendado_para: horaBR(p.getString('agendado_para')),
		enviado_em: horaBR(p.getString('enviado_em')),
		erro: p.getString('erro'),
		texto: p.getString('texto')
	};
}

function canaisAtivos(app) {
	return app.findRecordsByFilter('grupos', 'ativo = true', 'nome', 200, 0);
}

// ---------------------------------------------------------------- ferramentas

const FERRAMENTAS = [
	{
		nome: 'resumo',
		titulo: 'Resumo da operação',
		descricao: 'Situação geral agora: ofertas novas esperando curadoria, posts agendados, enviados hoje, posts com erro e cliques dos últimos 7 dias. Bom ponto de partida da conversa.',
		schema: { type: 'object', properties: {} },
		executar(app) {
			const u = util();
			const cont = (col, filtro, params) => app.countRecords(col, $dbx.exp(filtro, params || {}));
			const hoje = new Date(Date.now() - BRASILIA_MS);
			hoje.setUTCHours(0, 0, 0, 0);
			const inicioHoje = u.dataPB(hoje.getTime() + BRASILIA_MS);
			const cfg = u.config(app);
			return {
				ofertas_novas: cont('ofertas', "status = 'nova'"),
				posts_agendados: cont('posts', "status = 'agendado'"),
				posts_com_erro: cont('posts', "status = 'erro'"),
				enviados_hoje: cont('posts', "status = 'enviado' AND enviado_em >= {:d}", { d: inicioHoje }),
				cliques_7_dias: cont('cliques', 'created >= {:d}', { d: u.dataPB(Date.now() - 7 * 86400000) }),
				envio_pausado: cfg.getBool('envio_pausado'),
				janela_de_envio: `${cfg.getString('envio_inicio') || '08:00'}–${cfg.getString('envio_fim') || '22:00'}`,
				canais_ativos: canaisAtivos(app).map((g) => g.getString('nome'))
			};
		}
	},
	{
		nome: 'listar_categorias',
		titulo: 'Listar categorias',
		descricao: 'Categorias de ofertas (id, nome) e para quais canais cada uma envia. Use o id para categorizar ou filtrar.',
		schema: { type: 'object', properties: {} },
		executar(app) {
			const nomes = {};
			for (const g of app.findRecordsByFilter('grupos', '', 'nome', 500, 0)) nomes[g.id] = g.getString('nome');
			const categorias = app.findRecordsByFilter('categorias', '', 'nome', 300, 0).map((c) => ({
				id: c.id,
				nome: c.getString('nome'),
				ativa: c.get('ativa') === undefined ? true : c.getBool('ativa'),
				canais: (c.get('destinos') || []).map((id) => nomes[id]).filter(Boolean)
			}));
			return { categorias };
		}
	},
	{
		nome: 'listar_canais',
		titulo: 'Listar canais e grupos',
		descricao: 'Canais e grupos do WhatsApp que recebem ofertas (só os ativos, a menos que todos=true).',
		schema: { type: 'object', properties: { todos: { type: 'boolean', description: 'Incluir os desativados.' } } },
		executar(app, user, a) {
			const recs = a.todos ? app.findRecordsByFilter('grupos', '', 'nome', 500, 0) : canaisAtivos(app);
			return { canais: recs.map((g) => ({ id: g.id, nome: g.getString('nome'), tipo: g.getString('tipo'), ativo: g.getBool('ativo') })) };
		}
	},
	{
		nome: 'listar_modelos',
		titulo: 'Listar modelos de mensagem',
		descricao: 'Modelos de texto dos posts (id, nome, se é o padrão).',
		schema: { type: 'object', properties: {} },
		executar(app) {
			return { modelos: app.findRecordsByFilter('modelos', '', 'nome', 200, 0).map((m) => ({ id: m.id, nome: m.getString('nome'), padrao: m.getBool('padrao') })) };
		}
	},
	{
		nome: 'listar_ofertas',
		titulo: 'Listar ofertas da base',
		descricao:
			'Ofertas já salvas na base. Filtre por status (nova = esperando curadoria, aprovada = já agendada/enviada, descartada), texto no título, categoria ou sem categoria. Ordena pelas mais recentes ou pela nota.',
		schema: {
			type: 'object',
			properties: {
				status: { type: 'string', enum: ['nova', 'aprovada', 'descartada', 'todas'], description: 'Padrão: nova.' },
				texto: { type: 'string', description: 'Palavra(s) no título.' },
				categoria_id: { type: 'string', description: 'Só desta categoria.' },
				sem_categoria: { type: 'boolean', description: 'Só as que ainda não têm categoria.' },
				ordem: { type: 'string', enum: ['recentes', 'nota', 'desconto', 'menor_preco'], description: 'Padrão: recentes.' },
				limite: { type: 'integer', description: 'Máximo de itens (1–50, padrão 20).' }
			}
		},
		executar(app, user, a) {
			const f = [];
			const sql = [];
			const params = {};
			const st = a.status || 'nova';
			if (st !== 'todas') {
				f.push('status = {:st}');
				sql.push('status = {:st}');
				params.st = st;
			}
			if (a.texto) {
				f.push('titulo ~ {:t}');
				sql.push('titulo LIKE {:tl}');
				params.t = String(a.texto);
				params.tl = '%' + String(a.texto) + '%';
			}
			if (a.categoria_id) {
				f.push('categoria = {:c}');
				sql.push('categoria = {:c}');
				params.c = String(a.categoria_id);
			} else if (a.sem_categoria) {
				f.push("categoria = ''");
				sql.push("categoria = ''");
			}
			const ordem = { recentes: '-created', nota: '-score', desconto: '-desconto', menor_preco: 'preco' }[a.ordem] || '-created';
			const recs = app.findRecordsByFilter('ofertas', f.join(' && '), ordem, limiteDe(a.limite, 20, 50), 0, params);
			const total = sql.length ? app.countRecords('ofertas', $dbx.exp(sql.join(' AND '), params)) : app.countRecords('ofertas');
			const cats = {};
			return { total, mostrando: recs.length, ofertas: recs.map((o) => resumoOferta(app, o, cats)) };
		}
	},
	{
		nome: 'ver_oferta',
		titulo: 'Ver uma oferta',
		descricao: 'Detalhes de uma oferta da base, com os posts que ela já tem (agendados/enviados).',
		schema: { type: 'object', properties: { oferta_id: { type: 'string' } }, required: ['oferta_id'] },
		executar(app, user, a) {
			const o = app.findRecordById('ofertas', String(a.oferta_id || ''));
			const cache = {};
			const posts = app.findRecordsByFilter('posts', 'oferta = {:o}', '-agendado_para', 20, 0, { o: o.id }).map((p) => resumoPost(app, p, cache));
			return Object.assign(resumoOferta(app, o), { descricao_curta: o.getString('descricao_curta'), imagem_url: o.getString('imagem_url'), posts });
		}
	},
	{
		nome: 'buscar_nas_lojas',
		titulo: 'Buscar ofertas nas lojas',
		escreve: true,
		descricao:
			'Busca produtos na loja (Shopee por padrão; também mercadolivre e amazon se configuradas), aplica os filtros mínimos da configuração e salva os que passam na base como "nova". Devolve os melhores encontrados.',
		schema: {
			type: 'object',
			properties: {
				palavra: { type: 'string', description: 'O que buscar (ex.: "fone bluetooth").' },
				plataforma: { type: 'string', enum: ['shopee', 'mercadolivre', 'amazon'] },
				categoria_id: { type: 'string', description: 'Já salvar nesta categoria do app.' },
				ordem: { type: 'string', enum: ['mais_vendidos', 'maior_comissao', 'relevancia', 'menor_preco'] },
				limite: { type: 'integer', description: 'Quantos devolver (1–30, padrão 10).' }
			},
			required: ['palavra']
		},
		executar(app, user, a) {
			const u = util();
			const reg = require(`${__hooks}/lib/plataformas/index.js`);
			const ofertas = require(`${__hooks}/lib/ofertas.js`);
			const pid = a.plataforma || 'shopee';
			if (!reg.podeLer(app, pid)) throw new BadRequestError(`A loja "${pid}" não está configurada neste app.`);
			const res = reg.obter(pid).buscarOfertas(app, { palavra: String(a.palavra || ''), ordem: a.ordem || 'mais_vendidos', pagina: 1, limite: 50 });
			const filtros = ofertas.filtrosDaConfig(u.config(app), {});
			const g = ofertas.gravarBusca(app, res.ofertas, filtros, { origem: 'busca', palavra: String(a.palavra || ''), usuario: user.id, categoria: a.categoria_id || '' });
			u.auditar(app, user.id, 'ia.buscar', `"${a.palavra}" pela IA: ${g.novas} novas, ${g.atualizadas} atualizadas`, '');
			const cats = {};
			const achadas = g.ids.slice(0, limiteDe(a.limite, 10, 30)).map((id) => resumoOferta(app, app.findRecordById('ofertas', id), cats));
			return { recebidas: res.ofertas.length, novas: g.novas, atualizadas: g.atualizadas, ignoradas_pelos_filtros: g.ignoradas, motivos: ofertas.resumoMotivos(g.motivos), ofertas: achadas };
		}
	},
	{
		nome: 'importar_link',
		titulo: 'Importar oferta por link',
		escreve: true,
		descricao: 'Importa um produto pelo link (Shopee, Mercado Livre ou Amazon) para a base, com o link de afiliado do app.',
		schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
		executar(app, user, a) {
			const reg = require(`${__hooks}/lib/plataformas/index.js`);
			const id = reg.detectar(a.url);
			if (!id) throw new BadRequestError('Link não reconhecido. Por enquanto: Shopee, Mercado Livre e Amazon.');
			const dados = reg.obter(id).importarPorLink(app, String(a.url));
			const r = require(`${__hooks}/lib/ofertas.js`).gravar(app, dados, { origem: 'link', usuario: user.id, status: 'nova' });
			util().auditar(app, user.id, 'oferta.importar', `${dados.titulo.slice(0, 120)} (pela IA)`, r.rec.id);
			return Object.assign({ nova: r.nova }, resumoOferta(app, r.rec));
		}
	},
	{
		nome: 'categorizar',
		titulo: 'Categorizar ofertas',
		escreve: true,
		descricao: 'Define a categoria de uma ou mais ofertas (a categoria decide para qual canal a oferta vai ao agendar). Use listar_categorias para pegar o id.',
		schema: {
			type: 'object',
			properties: {
				oferta_ids: { type: 'array', items: { type: 'string' }, description: 'Ids das ofertas.' },
				categoria_id: { type: 'string', description: 'Id da categoria (vazio tira a categoria).' }
			},
			required: ['oferta_ids', 'categoria_id']
		},
		executar(app, user, a) {
			const cat = String(a.categoria_id || '');
			let nome = '';
			if (cat) nome = app.findRecordById('categorias', cat).getString('nome');
			const feitos = [];
			const erros = [];
			for (const id of lista(a.oferta_ids).slice(0, 100)) {
				try {
					const o = app.findRecordById('ofertas', id);
					o.set('categoria', cat);
					app.save(o);
					feitos.push({ id, titulo: o.getString('titulo').slice(0, 80) });
				} catch (err) {
					erros.push(`${id}: ${String((err && err.message) || err).slice(0, 120)}`);
				}
			}
			if (feitos.length) util().auditar(app, user.id, 'ia.categorizar', `${feitos.length} oferta(s) → ${nome || 'sem categoria'} (pela IA)`, '');
			return { categoria: nome || '(sem categoria)', categorizadas: feitos, erros };
		}
	},
	{
		nome: 'mudar_status_oferta',
		titulo: 'Aprovar, descartar ou voltar oferta para novas',
		escreve: true,
		descricao: 'Muda o status de ofertas: "descartada" (tira da curadoria), "nova" (volta para curadoria) ou "aprovada".',
		schema: {
			type: 'object',
			properties: {
				oferta_ids: { type: 'array', items: { type: 'string' } },
				status: { type: 'string', enum: ['nova', 'aprovada', 'descartada'] }
			},
			required: ['oferta_ids', 'status']
		},
		executar(app, user, a) {
			if (['nova', 'aprovada', 'descartada'].indexOf(a.status) < 0) throw new BadRequestError('Status inválido.');
			let n = 0;
			for (const id of lista(a.oferta_ids).slice(0, 100)) {
				const o = app.findRecordById('ofertas', id);
				o.set('status', a.status);
				app.save(o);
				n++;
			}
			util().auditar(app, user.id, 'ia.status', `${n} oferta(s) → ${a.status} (pela IA)`, '');
			return { alteradas: n, status: a.status };
		}
	},
	{
		nome: 'previa_post',
		titulo: 'Prévia do texto do post',
		descricao: 'Mostra como ficaria a mensagem de uma oferta (modelo do canal/categoria, ou o modelo pedido, ou um texto livre com {campos}). Não agenda nada.',
		schema: {
			type: 'object',
			properties: {
				oferta_id: { type: 'string' },
				canal_id: { type: 'string', description: 'Canal (para usar o modelo dele).' },
				modelo_id: { type: 'string' },
				texto: { type: 'string', description: 'Texto livre com campos como {titulo} {preco} {link}.' }
			},
			required: ['oferta_id']
		},
		executar(app, user, a) {
			const u = util();
			const modelo = require(`${__hooks}/lib/modelo.js`);
			const fila = require(`${__hooks}/lib/fila.js`);
			const oferta = app.findRecordById('ofertas', String(a.oferta_id));
			let base = String(a.texto || '').trim();
			let nomeModelo = '';
			if (!base) {
				let grupo = null;
				if (a.canal_id) {
					try {
						grupo = app.findRecordById('grupos', String(a.canal_id));
					} catch (_) {}
				}
				const m = fila.escolherModelo(app, a.modelo_id || '', grupo, oferta);
				nomeModelo = m ? m.getString('nome') : '';
				const vars = m ? modelo.variacoesDe(m) : [];
				base = vars.length ? vars[0] : modelo.sortearVariacao([]);
			}
			const texto = modelo.renderizar(base, modelo.variaveis(modelo.ofertaParaObjeto(oferta), (u.linkBase(app) || 'https://seu.link') + '/r/AbC123x'));
			return { modelo: nomeModelo, texto };
		}
	},
	{
		nome: 'agendar',
		titulo: 'Agendar oferta',
		escreve: true,
		descricao:
			'Agenda uma oferta para envio. Sem canal_ids, vai para os canais da categoria da oferta. quando: "proximo" (próximo horário livre, padrão), "agora" ou data e hora (horário de Brasília, ex.: 2026-12-08T10:00). Respeita a trava de repetição e o limite diário (se passar, encaixa no próximo dia possível).',
		schema: {
			type: 'object',
			properties: {
				oferta_id: { type: 'string' },
				canal_ids: { type: 'array', items: { type: 'string' }, description: 'Opcional: canais específicos.' },
				quando: { type: 'string', description: '"proximo", "agora" ou data/hora.' },
				modelo_id: { type: 'string', description: 'Opcional: modelo de texto.' },
				texto: { type: 'string', description: 'Opcional: texto livre com {campos} (ex.: {titulo} {preco} {link}).' }
			},
			required: ['oferta_id']
		},
		executar(app, user, a) {
			const fila = require(`${__hooks}/lib/fila.js`);
			const r = fila.agendar(app, user, String(a.oferta_id), {
				grupos: lista(a.canal_ids),
				quando: lerHorario(a.quando),
				texto: a.texto || '',
				modelo: a.modelo_id || '',
				limite: 'ajustar'
			});
			return { criados: r.criados.map((c) => ({ post_id: c.id, canal: c.grupo, agendado_para: horaBR(c.agendado_para) })), avisos: r.avisos };
		}
	},
	{
		nome: 'agendar_varias',
		titulo: 'Agendar várias ofertas',
		escreve: true,
		descricao: 'Agenda várias ofertas de uma vez, cada uma nos canais da sua categoria, nos próximos horários livres (até 50 por vez).',
		schema: { type: 'object', properties: { oferta_ids: { type: 'array', items: { type: 'string' } } }, required: ['oferta_ids'] },
		executar(app, user, a) {
			const fila = require(`${__hooks}/lib/fila.js`);
			const ids = lista(a.oferta_ids).slice(0, 50);
			const tocados = {};
			const criados = [];
			const nao = [];
			for (const id of ids) {
				try {
					const r = fila.agendar(app, user, id, { grupos: [], quando: 'proximo', gruposTocados: tocados, limite: 'ajustar' });
					for (const c of r.criados) criados.push({ oferta_id: id, post_id: c.id, canal: c.grupo, agendado_para: horaBR(c.agendado_para) });
					if (!r.criados.length) nao.push({ oferta_id: id, motivo: r.avisos.join(' ') || 'Nenhum canal de destino aceitou esta oferta (sem categoria com canal?).' });
				} catch (err) {
					nao.push({ oferta_id: id, motivo: String((err && err.message) || err).slice(0, 200) });
				}
			}
			util().auditar(app, user.id, 'post.lote', `${ids.length} oferta(s) pela IA: ${criados.length} post(s) criado(s)`, '');
			return { criados, nao_agendadas: nao };
		}
	},
	{
		nome: 'ver_fila',
		titulo: 'Ver a programação',
		descricao: 'Posts da programação: agendados (próximos primeiro), com erro, enviados (mais recentes) ou cancelados. Pode filtrar por canal.',
		schema: {
			type: 'object',
			properties: {
				status: { type: 'string', enum: ['agendado', 'erro', 'enviado', 'cancelado'], description: 'Padrão: agendado.' },
				canal_id: { type: 'string' },
				limite: { type: 'integer', description: '1–50, padrão 20.' }
			}
		},
		executar(app, user, a) {
			const st = ['agendado', 'erro', 'enviado', 'cancelado'].indexOf(a.status) >= 0 ? a.status : 'agendado';
			const f = ['status = {:st}'];
			const params = { st };
			if (a.canal_id) {
				f.push('grupo = {:g}');
				params.g = String(a.canal_id);
			}
			const ordem = st === 'agendado' ? 'agendado_para' : st === 'enviado' ? '-enviado_em' : '-updated';
			const cache = {};
			const recs = app.findRecordsByFilter('posts', f.join(' && '), ordem, limiteDe(a.limite, 20, 50), 0, params);
			return { status: st, posts: recs.map((p) => resumoPost(app, p, cache)) };
		}
	},
	{
		nome: 'acao_post',
		titulo: 'Agir sobre um post',
		escreve: true,
		descricao:
			'Ação num post da programação: "cancelar" (com motivo opcional), "voltar_para_fila" (post cancelado volta à programação, no horário original se ainda der), "enviar_agora" (inclusive post com erro; se o preço mudou, sai com o preço atual), "reagendar" (novo horário) ou "editar_texto" (texto final, como vai sair).',
		schema: {
			type: 'object',
			properties: {
				post_id: { type: 'string' },
				acao: { type: 'string', enum: ['cancelar', 'voltar_para_fila', 'enviar_agora', 'reagendar', 'editar_texto'] },
				motivo: { type: 'string', description: 'Para cancelar.' },
				quando: { type: 'string', description: 'Para reagendar: data/hora (horário de Brasília).' },
				texto: { type: 'string', description: 'Para editar_texto.' }
			},
			required: ['post_id', 'acao']
		},
		executar(app, user, a) {
			const acoes = require(`${__hooks}/lib/acoes.js`);
			const id = String(a.post_id);
			let b;
			if (a.acao === 'cancelar') b = { acao: 'cancelar', motivo: a.motivo || 'cancelado pela IA' };
			else if (a.acao === 'enviar_agora') b = { acao: 'agora', limite: 'ignorar' };
			else if (a.acao === 'voltar_para_fila') b = { acao: 'restaurar' };
			else if (a.acao === 'reagendar') {
				const q = lerHorario(a.quando);
				if (q === 'proximo' || q === 'agora') throw new BadRequestError('Para reagendar, informe data e hora (ex.: 2026-12-08T10:00).');
				b = { acao: 'editar', agendado_para: q };
			} else if (a.acao === 'editar_texto') b = { acao: 'editar', texto: a.texto };
			else throw new BadRequestError('Ação inválida.');
			const r = acoes.acaoPost(app, user, id, b);
			const p = app.findRecordById('posts', id);
			return Object.assign({ ok: true }, r.preco_aceito ? { saiu_com_preco: util().brl(r.preco_aceito) } : {}, { post: resumoPost(app, p, {}) });
		}
	}
];

function porNome(nome) {
	return FERRAMENTAS.filter((f) => f.nome === nome)[0] || null;
}

/** As ferramentas que este usuário pode usar (analista: só leitura). */
function disponiveis(user) {
	const pode = ESCRITA.indexOf(user.getString('role')) >= 0;
	return FERRAMENTAS.filter((f) => !f.escreve || pode);
}

/** Executa uma ferramenta como o usuário do token. */
function executar(app, user, nome, args) {
	const f = porNome(nome);
	if (!f) throw new NotFoundError(`Ferramenta desconhecida: ${nome}`);
	if (f.escreve && ESCRITA.indexOf(user.getString('role')) < 0) throw new ForbiddenError('Seu perfil (analista) só pode consultar.');
	return f.executar(app, user, args || {});
}

// ---------------------------------------------------------------- tokens

function hashDe(token) {
	return $security.sha256(String(token || ''));
}

/** Cria um token para o usuário. Devolve o token (só desta vez). */
function criarToken(app, user, nome) {
	const token = 'afh_' + $security.randomStringWithAlphabet(40, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
	const rec = new Record(app.findCollectionByNameOrId('api_tokens'));
	rec.set('usuario', user.id);
	rec.set('nome', String(nome || '').trim().slice(0, 80) || 'Minha IA');
	rec.set('hash', hashDe(token));
	rec.set('prefixo', token.slice(0, 10));
	rec.set('usos', 0);
	app.save(rec);
	return { id: rec.id, nome: rec.getString('nome'), token };
}

/** Usuário dono do token (ativo), ou erro 401/403. Marca o uso (no máximo 1x por minuto). */
function usuarioDoToken(app, token) {
	const t = String(token || '').trim();
	if (!/^afh_[A-Za-z0-9]{20,}$/.test(t)) throw new UnauthorizedError('Token da API ausente ou inválido. Crie um em Configurações → IA pessoal.');
	let rec;
	try {
		rec = app.findFirstRecordByFilter('api_tokens', 'hash = {:h}', { h: hashDe(t) });
	} catch (_) {
		throw new UnauthorizedError('Token da API inválido ou revogado.');
	}
	const user = app.findRecordById('users', rec.getString('usuario'));
	if (!user.getBool('ativo')) throw new ForbiddenError('A conta dona deste token está desativada.');
	require(`${__hooks}/lib/plano.js`).exigirRecurso('api', 'A API para IA pessoal');
	const ultimo = util().lerData(rec, 'ultimo_uso');
	if (!ultimo || Date.now() - ultimo.getTime() > 60000) {
		try {
			app
				.db()
				.newQuery('UPDATE api_tokens SET ultimo_uso = {:d}, usos = usos + 1 WHERE id = {:id}')
				.bind({ d: util().dataPB(new Date()), id: rec.id })
				.execute();
		} catch (_) {}
	}
	return user;
}

/** Token do pedido: cabeçalho Authorization (Bearer) ou X-Api-Key. */
function tokenDoPedido(e) {
	const h = String(e.request.header.get('Authorization') || '');
	const m = /^Bearer\s+(.+)$/i.exec(h);
	if (m) return m[1].trim();
	return String(e.request.header.get('X-Api-Key') || '').trim();
}

/** Endereço público do app (para a documentação/OpenAPI). */
function baseUrl(app, e) {
	const u = util();
	let base = '';
	try {
		base = app.settings().meta.appURL || '';
	} catch (_) {}
	if (!base || /localhost|127\.0\.0\.1/.test(base)) {
		const host = e && e.request ? String(e.request.host || '') : '';
		const proto = e && e.request ? String(e.request.header.get('X-Forwarded-Proto') || (e.request.tls ? 'https' : 'http')) : 'https';
		if (host) base = `${proto}://${host}`;
	}
	if (!base) base = u.linkBase(app) || '';
	return String(base).replace(/\/+$/, '');
}

// ---------------------------------------------------------------- MCP (JSON-RPC 2.0, Streamable HTTP sem SSE)

const VERSOES = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCOES =
	'Você está conectado ao Afiliados Hub, o sistema de ofertas de afiliado (Shopee, Mercado Livre, Amazon) que posta em canais e grupos do WhatsApp. ' +
	'Comece por "resumo". Fluxo comum: buscar_nas_lojas ou listar_ofertas → categorizar (a categoria decide o canal) → previa_post → agendar / agendar_varias → ver_fila. ' +
	'Horários são de Brasília. Antes de agendar muitas ofertas ou cancelar posts, confirme com a pessoa.';

function definicaoMcp(f) {
	return {
		name: f.nome,
		title: f.titulo,
		description: f.descricao,
		inputSchema: f.schema,
		annotations: { readOnlyHint: !f.escreve, destructiveHint: f.nome === 'acao_post' || f.nome === 'mudar_status_oferta', openWorldHint: f.nome === 'buscar_nas_lojas' || f.nome === 'importar_link' }
	};
}

function mensagemDeErro(err) {
	const m = String((err && err.message) || err || 'Erro');
	return m.replace(/^(GoError|Error):\s*/, '').slice(0, 1000);
}

/** Atende uma mensagem JSON-RPC. Devolve a resposta (ou null para notificações). */
function atenderMcp(app, user, msg) {
	const id = msg && msg.id !== undefined ? msg.id : null;
	const ok = (result) => ({ jsonrpc: '2.0', id, result });
	const falha = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
	if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return falha(-32600, 'Pedido inválido');
	const metodo = msg.method;
	const params = msg.params || {};
	if (msg.id === undefined) return null; // notificação (ex.: notifications/initialized): sem resposta
	switch (metodo) {
		case 'initialize': {
			const pedida = String(params.protocolVersion || '');
			return ok({
				protocolVersion: VERSOES.indexOf(pedida) >= 0 ? pedida : VERSOES[0],
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: 'afiliados-hub', title: 'Afiliados Hub', version: '1.0.0' },
				instructions: INSTRUCOES
			});
		}
		case 'ping':
			return ok({});
		case 'tools/list':
			return ok({ tools: disponiveis(user).map(definicaoMcp) });
		case 'tools/call': {
			const nome = String(params.name || '');
			if (!porNome(nome)) return falha(-32602, `Ferramenta desconhecida: ${nome}`);
			try {
				const r = executar(app, user, nome, params.arguments || {});
				const estruturado = r && typeof r === 'object' && !Array.isArray(r) ? r : { itens: r };
				return ok({ content: [{ type: 'text', text: JSON.stringify(r) }], structuredContent: estruturado, isError: false });
			} catch (err) {
				// erro da ferramenta volta como resultado (a IA lê e corrige), não como erro do protocolo
				return ok({ content: [{ type: 'text', text: 'Erro: ' + mensagemDeErro(err) }], isError: true });
			}
		}
		case 'resources/list':
			return ok({ resources: [] });
		case 'prompts/list':
			return ok({ prompts: [] });
		default:
			return falha(-32601, `Método não suportado: ${metodo}`);
	}
}

// ---------------------------------------------------------------- OpenAPI (Ações do GPT personalizado)

function openapi(app, e) {
	const paths = {};
	for (const f of FERRAMENTAS) {
		paths['/api/ia/' + f.nome] = {
			post: {
				operationId: f.nome,
				summary: f.titulo,
				description: f.descricao + (f.escreve ? ' (Altera dados; perfil analista não pode.)' : ''),
				'x-openai-isConsequential': !!f.escreve,
				requestBody: { required: false, content: { 'application/json': { schema: f.schema } } },
				responses: {
					200: { description: 'Resultado', content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } },
					400: { description: 'Pedido inválido' },
					401: { description: 'Token ausente ou inválido' },
					403: { description: 'Sem permissão' }
				}
			}
		};
	}
	return {
		openapi: '3.1.0',
		info: { title: 'Afiliados Hub', version: '1.0.0', description: INSTRUCOES },
		servers: [{ url: baseUrl(app, e) }],
		paths,
		components: { schemas: {}, securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
		security: [{ token: [] }]
	};
}

/** Atende um POST no endpoint MCP (mensagem única ou lote). */
function responderMcp(e, token) {
	const f = module.exports;
	const status = (err) => (err && err.status) || (err && err.value && err.value.status) || 0;
	let user;
	try {
		user = f.usuarioDoToken(e.app, token);
	} catch (err) {
		const st = status(err) || 401;
		if (st === 401) e.response.header().set('WWW-Authenticate', 'Bearer');
		return e.json(st, { jsonrpc: '2.0', id: null, error: { code: -32001, message: String((err && err.message) || err).replace(/^.*?Error:\s*/, '') } });
	}
	let msg;
	try {
		const bruto = readerToString(e.request.body);
		msg = JSON.parse(bruto || 'null');
	} catch (_) {
		return e.json(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } });
	}
	if (Array.isArray(msg)) {
		const resps = msg.map((m) => f.atenderMcp(e.app, user, m)).filter((r) => r);
		if (!resps.length) return e.noContent(202);
		return e.json(200, resps);
	}
	const r = f.atenderMcp(e.app, user, msg);
	if (!r) return e.noContent(202);
	return e.json(200, r);
}

module.exports = { responderMcp, FERRAMENTAS, disponiveis, executar, criarToken, usuarioDoToken, tokenDoPedido, atenderMcp, openapi, baseUrl, lerHorario, horaBR };
