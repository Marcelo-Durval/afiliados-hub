/// <reference path="../pb_data/types.d.ts" />

/**
 * Mercado Livre: dados pela API oficial (app do afiliado em
 * developers.mercadolivre.com.br, conectado por OAuth) e link de afiliado com
 * a etiqueta do Programa de Afiliados (matt_word / matt_tool), que não tem API.
 *
 * - ml_client_id: app do ML (o Client Secret e os tokens ficam em `segredos`)
 * - ml_usuario: apelido da conta conectada
 * - ml_matt_word / ml_matt_tool: etiqueta de afiliado (copiada de um link do Gerador de links)
 * - busca_ml: a busca automática também procura no Mercado Livre
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new TextField({ name: 'ml_client_id', max: 100 }));
		cfg.fields.add(new TextField({ name: 'ml_usuario', max: 200 }));
		cfg.fields.add(new DateField({ name: 'ml_conectado_em' }));
		cfg.fields.add(new TextField({ name: 'ml_matt_word', max: 100 }));
		cfg.fields.add(new TextField({ name: 'ml_matt_tool', max: 40 }));
		cfg.fields.add(new BoolField({ name: 'busca_ml' }));
		app.save(cfg);

		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.add(new BoolField({ name: 'frete_gratis' }));
		app.save(ofertas);
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['ml_client_id', 'ml_usuario', 'ml_conectado_em', 'ml_matt_word', 'ml_matt_tool', 'busca_ml']) cfg.fields.removeByName(n);
		app.save(cfg);
		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.removeByName('frete_gratis');
		app.save(ofertas);
	}
);
