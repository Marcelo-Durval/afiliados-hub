/// <reference path="../pb_data/types.d.ts" />

/**
 * Painel, relatórios e informações da instância.
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- painel

routerAdd('GET', '/api/app/resumo', (e) => {
	const u = require(`${__hooks}/lib/util.js`);
	u.exigir(e);
	const per = u.periodo(e, 7);
	const dias = per.dias;
	const desde = per.desde;
	const ate = per.ate;
	const hoje = new Date();
	hoje.setHours(0, 0, 0, 0);
	const amanha = new Date(hoje.getTime() + 86400000);
	const cont = (col, filtro, params) => e.app.countRecords(col, $dbx.exp(filtro, params || {}));

	const porDia = arrayOf(new DynamicModel({ dia: '', total: 0 }));
	e.app
		.db()
		.newQuery("SELECT strftime('%Y-%m-%d', created, 'localtime') AS dia, COUNT(*) AS total FROM cliques WHERE created >= {:d} AND created < {:a} GROUP BY dia ORDER BY dia")
		.bind({ d: desde, a: ate })
		.all(porDia);

	const topOfertas = arrayOf(new DynamicModel({ id: '', titulo: '', imagem_url: '', plataforma: '', total: 0 }));
	e.app
		.db()
		.newQuery(
			'SELECT o.id AS id, o.titulo AS titulo, o.imagem_url AS imagem_url, o.plataforma AS plataforma, COUNT(c.id) AS total FROM cliques c JOIN ofertas o ON o.id = c.oferta WHERE c.created >= {:d} AND c.created < {:a} GROUP BY o.id ORDER BY total DESC LIMIT 10'
		)
		.bind({ d: desde, a: ate })
		.all(topOfertas);

	// grupos ativos + desativados que tiveram movimento no período (senão o total não bate)
	const porGrupo = arrayOf(new DynamicModel({ id: '', nome: '', ativo: false, cliques: 0, posts: 0, vendas: 0, comissao: 0 }));
	e.app
		.db()
		.newQuery(
			"SELECT * FROM (SELECT g.id AS id, g.nome AS nome, g.ativo AS ativo, (SELECT COUNT(*) FROM cliques c WHERE c.grupo = g.id AND c.created >= {:d} AND c.created < {:a}) AS cliques, (SELECT COUNT(*) FROM posts p WHERE p.grupo = g.id AND p.status = 'enviado' AND p.enviado_em >= {:d} AND p.enviado_em < {:a}) AS posts, (SELECT COUNT(*) FROM vendas v WHERE v.grupo = g.id AND v.cancelada = 0 AND v.data_compra >= {:d} AND v.data_compra < {:a}) AS vendas, (SELECT CAST(ROUND(COALESCE(SUM(v.comissao), 0) * 100) AS INTEGER) FROM vendas v WHERE v.grupo = g.id AND v.cancelada = 0 AND v.data_compra >= {:d} AND v.data_compra < {:a}) AS comissao FROM grupos g) WHERE ativo = 1 OR posts > 0 OR cliques > 0 OR vendas > 0 ORDER BY ativo DESC, comissao DESC, cliques DESC, posts DESC"
		)
		.bind({ d: desde, a: ate })
		.all(porGrupo);

	// confirmada = pedido concluído na Shopee (COMPLETED); o resto (não cancelado) ainda está pendente
	const totVendas = new DynamicModel({ qtd: 0, valor: 0, comissao: 0, conf_qtd: 0, conf_comissao: 0, canc_qtd: 0, canc_comissao: 0 });
	e.app
		.db()
		.newQuery(
			"SELECT COALESCE(SUM(CASE WHEN cancelada = 0 THEN 1 ELSE 0 END), 0) AS qtd, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 0 THEN valor ELSE 0 END), 0) * 100) AS INTEGER) AS valor, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 0 THEN comissao ELSE 0 END), 0) * 100) AS INTEGER) AS comissao, COALESCE(SUM(CASE WHEN cancelada = 0 AND UPPER(status) = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS conf_qtd, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 0 AND UPPER(status) = 'COMPLETED' THEN comissao ELSE 0 END), 0) * 100) AS INTEGER) AS conf_comissao, COALESCE(SUM(CASE WHEN cancelada = 1 THEN 1 ELSE 0 END), 0) AS canc_qtd, CAST(ROUND(COALESCE(SUM(CASE WHEN cancelada = 1 THEN comissao ELSE 0 END), 0) * 100) AS INTEGER) AS canc_comissao FROM vendas WHERE data_compra >= {:d} AND data_compra < {:a}"
		)
		.bind({ d: desde, a: ate })
		.one(totVendas);

	// vendas do período, uma por linha, com o status que a Shopee informa
	const listaVendas = arrayOf(new DynamicModel({ id: '', data_compra: '', pedido_id: '', item_nome: '', qtd: 0, valor: 0, comissao: 0, status: '', cancelada: false, canal: '' }));
	e.app
		.db()
		.newQuery(
			"SELECT v.id AS id, v.data_compra AS data_compra, v.pedido_id AS pedido_id, COALESCE(NULLIF(o.titulo, ''), v.item_nome) AS item_nome, v.qtd AS qtd, CAST(ROUND(v.valor * 100) AS INTEGER) AS valor, CAST(ROUND(v.comissao * 100) AS INTEGER) AS comissao, v.status AS status, v.cancelada AS cancelada, COALESCE(g.nome, '') AS canal FROM vendas v LEFT JOIN ofertas o ON o.id = v.oferta LEFT JOIN grupos g ON g.id = v.grupo WHERE v.data_compra >= {:d} AND v.data_compra < {:a} ORDER BY v.data_compra DESC LIMIT 500"
		)
		.bind({ d: desde, a: ate })
		.all(listaVendas);

	// por plataforma: posts enviados e cliques (vendas: só a Shopee informa)
	const porPlat = {};
	const plat = (p) => (porPlat[p || 'shopee'] = porPlat[p || 'shopee'] || { plataforma: p || 'shopee', posts: 0, cliques: 0 });
	const pp = arrayOf(new DynamicModel({ plataforma: '', total: 0 }));
	e.app
		.db()
		.newQuery("SELECT COALESCE(o.plataforma, '') AS plataforma, COUNT(*) AS total FROM posts p LEFT JOIN ofertas o ON o.id = p.oferta WHERE p.status = 'enviado' AND p.enviado_em >= {:d} AND p.enviado_em < {:a} GROUP BY 1")
		.bind({ d: desde, a: ate })
		.all(pp);
	for (const x of pp) plat(x.plataforma).posts += x.total;
	const pc = arrayOf(new DynamicModel({ plataforma: '', total: 0 }));
	e.app
		.db()
		.newQuery("SELECT COALESCE(o.plataforma, '') AS plataforma, COUNT(*) AS total FROM cliques c LEFT JOIN ofertas o ON o.id = c.oferta WHERE c.created >= {:d} AND c.created < {:a} GROUP BY 1")
		.bind({ d: desde, a: ate })
		.all(pc);
	for (const x of pc) plat(x.plataforma).cliques += x.total;

	const topVendas = arrayOf(new DynamicModel({ nome: '', imagem_url: '', vendas: 0, comissao: 0 }));
	e.app
		.db()
		.newQuery(
			"SELECT COALESCE(o.titulo, v.item_nome) AS nome, COALESCE(o.imagem_url, '') AS imagem_url, COUNT(*) AS vendas, CAST(ROUND(COALESCE(SUM(v.comissao), 0) * 100) AS INTEGER) AS comissao FROM vendas v LEFT JOIN ofertas o ON o.id = v.oferta WHERE v.cancelada = 0 AND v.data_compra >= {:d} AND v.data_compra < {:a} GROUP BY v.item_id ORDER BY comissao DESC LIMIT 10"
		)
		.bind({ d: desde, a: ate })
		.all(topVendas);

	return e.json(200, {
		dias,
		periodo: per.periodo,
		ofertas_novas: cont('ofertas', "status = 'nova'"),
		agendados: cont('posts', "status = 'agendado'"),
		erros: cont('posts', "status = 'erro'"),
		enviados_hoje: cont('posts', "status = 'enviado' AND enviado_em >= {:a} AND enviado_em < {:b}", { a: u.dataPB(hoje), b: u.dataPB(amanha) }),
		enviados_periodo: cont('posts', "status = 'enviado' AND enviado_em >= {:d} AND enviado_em < {:a}", { d: desde, a: ate }),
		cliques_periodo: cont('cliques', 'created >= {:d} AND created < {:a}', { d: desde, a: ate }),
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
	const per = u.periodo(e, 30);
	const dias = per.dias;
	const desde = per.desde;
	const ate = per.ate;
	const posts = e.app.findRecordsByFilter('posts', "status = 'enviado' && enviado_em >= {:d} && enviado_em < {:a}", 'enviado_em', 20000, 0, { d: desde, a: ate });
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
	for (const c of e.app.findRecordsByFilter('cliques', 'created >= {:d} && created < {:a}', '', 100000, 0, { d: desde, a: ate })) {
		const t = u.lerData(c, 'created');
		porHora[t.getHours()].cliques++;
		const x = atribuir(porLink[c.getString('link')], t.getTime());
		if (x) stats[x.k].cliques++;
	}
	for (const v of e.app.findRecordsByFilter('vendas', 'cancelada = false && data_compra >= {:d} && data_compra < {:a}', '', 20000, 0, { d: desde, a: ate })) {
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
	return e.json(200, { dias, periodo: per.periodo, modelos, por_hora: porHora, horarios_sugeridos: picos.map((h) => (h < 10 ? '0' : '') + h + ':00') });
});
