/// <reference path="../pb_data/types.d.ts" />

/**
 * Texto com IA: ChatGPT (API da OpenAI), além do Claude e do Gemini.
 * - ia_provedor ganha 'openai'
 * - ia_modelo_openai: código do modelo (ex.: gpt-5-mini); a lista vem da própria
 *   conta pelo botão "Carregar modelos".
 * A chave fica em `segredos` (openai_key), separada das outras.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		const prov = cfg.fields.getByName('ia_provedor');
		prov.values = ['claude', 'gemini', 'openai'];
		cfg.fields.add(new TextField({ name: 'ia_modelo_openai', max: 100 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('ia_modelo_openai', 'gpt-5-mini');
			app.save(c);
		}
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const c of app.findAllRecords(cfg)) {
			if (c.getString('ia_provedor') === 'openai') {
				c.set('ia_provedor', 'claude');
				app.save(c);
			}
		}
		cfg.fields.getByName('ia_provedor').values = ['claude', 'gemini'];
		cfg.fields.removeByName('ia_modelo_openai');
		app.save(cfg);
	}
);
