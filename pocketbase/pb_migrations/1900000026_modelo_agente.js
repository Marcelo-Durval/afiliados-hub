/// <reference path="../pb_data/types.d.ts" />

/**
 * - agente_modelo: modelo de IA só do agente (vazio = o mesmo das legendas), para usar
 *   um modelo mais forte nas decisões e um barato nos textos.
 * - ChatGPT: o padrão fixo "gpt-5-mini" (já antigo) vira "automático" (vazio): o
 *   sistema usa o mini mais recente que a chave pode usar.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new TextField({ name: 'agente_modelo', max: 200 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			if (c.getString('ia_modelo_openai') === 'gpt-5-mini') {
				c.set('ia_modelo_openai', '');
				app.save(c);
			}
		}
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.removeByName('agente_modelo');
		app.save(cfg);
	}
);
