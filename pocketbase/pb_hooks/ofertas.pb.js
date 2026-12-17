/// <reference path="../pb_data/types.d.ts" />

/**
 * Ofertas: lojas, busca manual, importação, relâmpago/pesquisa e fontes.
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- plataformas

routerAdd('GET', '/api/app/plataformas', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	return e.json(
		200,
		reg.CATALOGO.map((p) => Object.assign({}, p, { configurada: reg.pronta(e.app, p.id) }))
	);
});

/** Busca manual de ofertas (grava as que passam nos filtros). */
routerAdd('POST', '/api/app/ofertas/buscar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const pid = b.plataforma || 'shopee';
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const plat = reg.obter(pid);
	const filtros = ofertas.filtrosDaConfig(u.config(e.app), {
		descontoMin: b.desconto_min != null ? b.desconto_min : null,
		comissaoMin: b.comissao_min != null ? b.comissao_min : null
	});
	const catShopee = reg.tem(pid, 'categorias_loja') && /^\d+$/.test(String(b.shopee_cat || '')) ? String(b.shopee_cat) : '';
	// meta: busca página após página até juntar `minimo` ofertas que passam nos filtros
	const minimo = Math.min(200, Math.max(1, Number(b.minimo || 50)));
	const maxPaginas = reg.tem(pid, 'busca_vazia') ? 20 : 10;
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
	// lojas que só buscam com palavra (Mercado Livre): sem palavra, usa as palavras de busca da categoria escolhida
	if (!termos[0].trim() && !reg.tem(pid, 'busca_vazia') && b.categoria) {
		try {
			const dasCat = e.app
				.findRecordById('categorias', b.categoria)
				.getString('busca_palavras')
				.split(/[\n,]/)
				.map((x) => x.trim())
				.filter(Boolean)
				.slice(0, 5);
			if (dasCat.length) termos = dasCat;
		} catch (_) {}
	}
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

/**
 * Cola um link de produto → consulta a plataforma e grava a oferta.
 * Sem a API da loja (ou com `sem_api`): devolve { precisa_dados, … } com o que
 * deu para reconhecer/ler; com `manual` ({ titulo, preco, … }) grava a oferta digitada.
 */
routerAdd('POST', '/api/app/ofertas/importar', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	const b = u.corpo(e);
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	b.url = String(b.url || '').trim();
	const id = reg.detectar(b.url);
	if (!id) throw new BadRequestError('Link não reconhecido. Por enquanto: Shopee, Mercado Livre e Amazon.');
	if (b.sem_api || b.manual || !reg.podeLer(e.app, id)) {
		const sa = require(`${__hooks}/lib/semapi.js`);
		if (!b.manual) return e.json(200, sa.sugestao(e.app, id, b.url, b.titulo));
		const r = sa.gravarManual(e.app, id, b.url, b.manual, user.id);
		u.auditar(e.app, user.id, 'oferta.importar', `${r.rec.getString('titulo').slice(0, 110)} (sem API)`, r.rec.id);
		return e.json(200, { id: r.rec.id, nova: r.nova });
	}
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
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	if (rec.getBool('manual') && (!reg.podeLer(e.app, rec.getString('plataforma')) || rec.getString('item_id').indexOf('link-') === 0)) {
		throw new BadRequestError('Esta oferta foi cadastrada sem a API da loja: para mudar o preço, cole o link de novo e confira os dados.');
	}
	const plat = reg.obter(rec.getString('plataforma'));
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
	if (acao !== 'excluir' && acao !== 'descartar' && acao !== 'categoria') throw new BadRequestError('Ação inválida.');
	// mudar a categoria de várias de uma vez ('' = sem categoria)
	let catNova = '';
	if (acao === 'categoria') {
		catNova = String(b.categoria || '');
		if (catNova) {
			try {
				e.app.findRecordById('categorias', catNova);
			} catch (_) {
				throw new BadRequestError('Categoria não encontrada.');
			}
		}
	}
	const vistos = {};
	const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((id) => /^[a-z0-9]{15}$/.test(id) && !vistos[id] && (vistos[id] = true));
	if (!ids.length) throw new BadRequestError('Selecione ao menos uma oferta.');
	if (ids.length > 1000) throw new BadRequestError('No máximo 1000 ofertas por vez.');
	let feitas = 0;
	const mantidas = [];
	if (acao === 'categoria') {
		const of = require(`${__hooks}/lib/ofertas.js`);
		const alvos = [];
		e.app.runInTransaction((tx) => {
			for (const id of ids) {
				let rec;
				try {
					rec = tx.findRecordById('ofertas', id);
				} catch (_) {
					continue;
				}
				feitas++;
				if (rec.getString('categoria') === catNova) continue;
				rec.set('categoria', catNova);
				tx.save(rec);
				alvos.push(of.catShopeeDe(rec));
			}
			// as próximas ofertas dessas categorias da Shopee já chegam classificadas.
			// Em lote, só aprende a categoria da Shopee que se repete (um produto
			// misturado por engano na seleção não ensina a categoria errada)
			if (catNova) {
				const qtd = {};
				for (const a of alvos) if (a) qtd[a] = (qtd[a] || 0) + 1;
				of.aprenderCategorias(tx, catNova, alvos.length === 1 ? alvos : Object.keys(qtd).filter((a) => qtd[a] >= 2));
			}
		});
		let nome = 'Sem categoria';
		if (catNova) nome = e.app.findRecordById('categorias', catNova).getString('nome');
		u.auditar(e.app, user.id, 'oferta.categoria', `${feitas} oferta(s) movida(s) para "${nome}"`, catNova);
		return e.json(200, { feitas, mantidas: 0, categoria: nome });
	}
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


// ---------------------------------------------------------------- fontes (canais e grupos que a conta segue)

/** Canais que o número segue e grupos de que participa (menos os destinos e os que já são fonte). */
routerAdd('GET', '/api/app/fontes/seguidos', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e, ['dono']);
	const waha = require(`${__hooks}/lib/waha.js`);
	const fora = {};
	for (const f of e.app.findRecordsByFilter('fontes', '', '', 500, 0)) fora[f.getString('chat_id')] = true;
	for (const g of e.app.findRecordsByFilter('grupos', 'ativo = true', '', 1000, 0)) fora[g.getString('chat_id')] = true;
	let canais = [];
	let grupos = [];
	let erroCanais = null;
	try {
		canais = waha.canaisSeguidos(e.app);
	} catch (err) {
		erroCanais = err;
	}
	try {
		grupos = waha.listarGrupos(e.app);
	} catch (err) {
		if (erroCanais) throw erroCanais;
	}
	const lista = canais.concat(grupos).filter((c) => !fora[c.chat_id]);
	return e.json(200, lista);
});

/** Adiciona uma fonte: { chat_id, nome } de um canal/grupo da lista, ou { link } de convite (canal ou grupo). */
routerAdd('POST', '/api/app/fontes', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('fontes', 'Ler ofertas de canais e grupos seguidos');
	const b = u.corpo(e);
	let chat = String(b.chat_id || '').trim();
	let nome = String(b.nome || '').trim();
	let tipo = /@g\.us$/.test(chat) ? 'grupo' : 'canal';
	let entrou = false;
	if (b.link) {
		const waha = require(`${__hooks}/lib/waha.js`);
		const c = /chat\.whatsapp\.com\//i.test(String(b.link)) ? waha.grupoPorConvite(e.app, b.link) : waha.canalPorConvite(e.app, b.link);
		chat = c.chat_id;
		nome = c.nome;
		tipo = c.tipo;
		entrou = !!c.entrou;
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
	u.auditar(e.app, user.id, 'fonte.adicionar', rec.getString('nome') + (entrou ? ' (entrou no grupo pelo convite)' : ''), rec.id);
	return e.json(200, { id: rec.id, nome: rec.getString('nome'), tipo: tipo, entrou: entrou });
});

routerAdd('POST', '/api/app/fontes/{id}/ler', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const user = u.exigir(e, ['dono', 'editor']);
	require(`${__hooks}/lib/plano.js`).exigirRecurso('fontes', 'Ler ofertas de canais e grupos seguidos');
	const f = e.app.findRecordById('fontes', e.request.pathValue('id'));
	const r = require(`${__hooks}/lib/fontes.js`).lerFonte(e.app, f);
	let agendados = 0;
	if (r.ids.length) agendados = require(`${__hooks}/lib/auto.js`).rodar(e.app, r.ids).agendados;
	u.auditar(e.app, user.id, 'fonte.ler', `${f.getString('nome')}: ${r.importadas} nova(s)`, f.id);
	return e.json(200, {
		importadas: r.importadas,
		ignoradas: r.ignoradas,
		repetidas: r.repetidas,
		erros: r.erros,
		agendados,
		mensagens: r.mensagens,
		mercadolivre: r.mercadolivre,
		outras: r.outras,
		bloqueadas: r.bloqueadas,
		pendentes: r.pendentes,
		lida_antes: f.getString('ultima_leitura')
	});
});

/**
 * Por que a oferta cairia nesta categoria? Pontuação de cada categoria
 * (palavras, categoria da Shopee aprendida, ofertas aprovadas parecidas).
 * Body: { oferta } ou { titulo, shopee_cats }.
 */
routerAdd('POST', '/api/app/categorias/sugerir', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	u.exigir(e);
	const b = e.requestInfo().body || {};
	let titulo = String(b.titulo || '');
	let sc = Array.isArray(b.shopee_cats) ? b.shopee_cats : [];
	if (b.oferta) {
		const o = e.app.findRecordById('ofertas', String(b.oferta));
		titulo = o.getString('titulo');
		try {
			sc = JSON.parse(o.getString('shopee_cats') || '[]');
		} catch (_) {}
	}
	const ranking = ofertas.pontuarCategorias(e.app, titulo, sc).filter((r) => r.pontos > 0);
	return e.json(200, { categoria: ranking.length ? ranking[0].id : '', ranking });
});

/**
 * Categorias da Shopee que uma categoria aprendeu (com um produto de exemplo),
 * para a equipe conferir e esquecer as que foram aprendidas por engano.
 */
routerAdd('GET', '/api/app/categorias/{id}/aprendidas', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const cat = e.app.findRecordById('categorias', e.request.pathValue('id'));
	let lista = [];
	try {
		lista = JSON.parse(cat.getString('shopee_cats') || '[]').map(String);
	} catch (_) {}
	const shopee = require(`${__hooks}/lib/plataformas/shopee.js`);
	const itens = lista.map((sc) => {
		const info = shopee.infoCategoria(sc);
		let exemplo = '';
		let qtd = 0;
		try {
			// shopee_cats é uma lista JSON de ids (números longos): basta procurar o texto
			const achadas = e.app.findRecordsByFilter('ofertas', 'shopee_cats ~ {:a}', '-updated', 1, 0, { a: sc });
			if (achadas.length) exemplo = achadas[0].getString('titulo');
			qtd = e.app.countRecords('ofertas', $dbx.exp('categoria = {:c} AND shopee_cats LIKE {:a}', { c: cat.id, a: '%' + sc + '%' }));
		} catch (_) {}
		return { id: sc, nome: info ? info.titulo : '', exemplo: exemplo.slice(0, 120), qtd: qtd };
	});
	return e.json(200, { itens });
});
