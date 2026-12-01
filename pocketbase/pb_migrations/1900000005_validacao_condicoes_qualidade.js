/// <reference path="../pb_data/types.d.ts" />

/**
 * Regras de confiança e qualidade:
 * - envio: conferir o preço na plataforma antes de enviar (tolerância de alta em %);
 * - posts.texto_base / posts.variacao: o modelo antes de preencher (permite
 *   remontar o texto com o preço atual na hora do envio) e qual variação saiu (A/B);
 * - modelos.condicoes / modelos.sorteio: cada modelo só é usado quando a oferta
 *   bate com o que o texto promete (ex.: "Campeão de vendas" só com 1.000+ vendas);
 *   um modelo "sorteio" escolhe entre os compatíveis;
 * - ofertas.loja_oficial / oferta_fim / score; filtros de qualidade na busca.
 * Os modelos já existentes recebem as condições pelo nome (nada é apagado).
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new BoolField({ name: 'envio_validar' }));
		cfg.fields.add(new NumberField({ name: 'envio_tolerancia_pct', min: 0, max: 100 }));
		cfg.fields.add(new NumberField({ name: 'busca_avaliacao_min', min: 0, max: 5 }));
		cfg.fields.add(new NumberField({ name: 'busca_vendas_min', min: 0 }));
		cfg.fields.add(new BoolField({ name: 'busca_so_oficiais' }));
		cfg.fields.add(new TextField({ name: 'bloqueio_lojas', max: 5000 }));
		cfg.fields.add(new TextField({ name: 'bloqueio_palavras', max: 5000 }));
		cfg.fields.add(new NumberField({ name: 'auto_score_min', min: 0, max: 100 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('envio_validar', true);
			c.set('envio_tolerancia_pct', 5);
			c.set('busca_avaliacao_min', 0);
			c.set('busca_vendas_min', 0);
			c.set('busca_so_oficiais', false);
			c.set('bloqueio_palavras', 'replica, réplica, primeira linha, 1ª linha, 1a linha, falsificado, imitação');
			c.set('auto_score_min', 0);
			app.save(c);
		}

		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.add(new BoolField({ name: 'loja_oficial' }));
		ofertas.fields.add(new DateField({ name: 'oferta_fim' }));
		ofertas.fields.add(new NumberField({ name: 'score' }));
		app.save(ofertas);

		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.add(new TextField({ name: 'texto_base', max: 4000 }));
		posts.fields.add(new NumberField({ name: 'variacao' }));
		// preço que estava no texto quando ele foi montado/editado (base da conferência)
		posts.fields.add(new NumberField({ name: 'preco_texto' }));
		app.save(posts);

		const modelos = app.findCollectionByNameOrId('modelos');
		modelos.fields.add(new JSONField({ name: 'condicoes', maxSize: 2000 }));
		modelos.fields.add(new BoolField({ name: 'sorteio' }));
		app.save(modelos);

		// condições dos modelos do afiliado: o texto só sai quando é verdade
		const CONDICOES = {
			'Baixou muito (menor preço)': { queda: true },
			'Achado relâmpago': { avaliacao_min: 4.5 },
			'Garimpo do dia': { desconto_min: 30 },
			'Alerta de oferta': { desconto_min: 20 },
			'Praticidade no dia a dia': { avaliacao_min: 4.5 },
			'Campeão de vendas': { vendas_min: 1000, avaliacao_min: 4.7 }
		};
		for (const m of app.findAllRecords(modelos)) {
			const nome = m.getString('nome');
			if (nome === 'Sortear entre todos') {
				m.set('nome', 'Sortear entre os compatíveis');
				m.set('sorteio', true);
			} else if (CONDICOES[nome]) {
				m.set('condicoes', CONDICOES[nome]);
			}
			app.save(m);
		}
		// modelo neutro: sem promessas, usado quando nenhum outro se aplica
		const neutro = new Record(modelos);
		neutro.set('nome', 'Oferta do dia (neutro)');
		neutro.set('padrao', false);
		neutro.set('condicoes', {});
		neutro.set(
			'variacoes',
			[
				[
					'⭐ OFERTA DO DIA',
					'',
					'✨ *{titulo}*',
					'',
					'• {descricao_curta}',
					'',
					'💰 *[[De ~{preco_de}~ por ]]{preco}*[[ (ou *{parcelamento}*)]]',
					'',
					'👇 *Confira no link:*',
					'{link}',
					'',
					'_Condições de preço e estoque sujeitos a alteração pela loja._'
				].join('\n')
			]
		);
		app.save(neutro);
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['envio_validar', 'envio_tolerancia_pct', 'busca_avaliacao_min', 'busca_vendas_min', 'busca_so_oficiais', 'bloqueio_lojas', 'bloqueio_palavras', 'auto_score_min']) cfg.fields.removeByName(n);
		app.save(cfg);
		const ofertas = app.findCollectionByNameOrId('ofertas');
		for (const n of ['loja_oficial', 'oferta_fim', 'score']) ofertas.fields.removeByName(n);
		app.save(ofertas);
		const posts = app.findCollectionByNameOrId('posts');
		for (const n of ['texto_base', 'variacao', 'preco_texto']) posts.fields.removeByName(n);
		app.save(posts);
		const modelos = app.findCollectionByNameOrId('modelos');
		try {
			app.delete(app.findFirstRecordByFilter('modelos', "nome = 'Oferta do dia (neutro)'"));
		} catch {}
		for (const n of ['condicoes', 'sorteio']) modelos.fields.removeByName(n);
		app.save(modelos);
	}
);
