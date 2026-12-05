/// <reference path="../pb_data/types.d.ts" />

/**
 * Amazon (Creators API): credencial (o Secret fica em segredos, rota própria),
 * versão da credencial, tag de associado e se entra na busca automática.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new TextField({ name: 'amazon_credential_id', max: 200 }));
		cfg.fields.add(new SelectField({ name: 'amazon_versao', values: ['2.1', '2.2', '2.3', '3.1', '3.2', '3.3'], maxSelect: 1 }));
		cfg.fields.add(new TextField({ name: 'amazon_tag', max: 64 }));
		cfg.fields.add(new BoolField({ name: 'busca_amazon' }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('amazon_versao', '3.1');
			app.save(c);
		}
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['amazon_credential_id', 'amazon_versao', 'amazon_tag', 'busca_amazon']) cfg.fields.removeByName(n);
		app.save(cfg);
	}
);
