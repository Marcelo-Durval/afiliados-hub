/// <reference path="../pb_data/types.d.ts" />

/**
 * Texto com IA também pelo OpenRouter (uma chave só para centenas de modelos:
 * GPT, Claude, Gemini, Llama, DeepSeek…, inclusive os gratuitos ":free").
 * - ia_provedor ganha 'openrouter'
 * - ia_modelo_openrouter: código do modelo no OpenRouter (ex.: openai/gpt-5-mini);
 *   "openrouter/auto" deixa o próprio OpenRouter escolher.
 * A chave fica em `segredos` (openrouter_key).
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.getByName('ia_provedor').values = ['claude', 'gemini', 'openai', 'openrouter'];
		cfg.fields.add(new TextField({ name: 'ia_modelo_openrouter', max: 150 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('ia_modelo_openrouter', 'openrouter/auto');
			app.save(c);
		}
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const c of app.findAllRecords(cfg)) {
			if (c.getString('ia_provedor') === 'openrouter') {
				c.set('ia_provedor', 'claude');
				app.save(c);
			}
		}
		cfg.fields.getByName('ia_provedor').values = ['claude', 'gemini', 'openai'];
		cfg.fields.removeByName('ia_modelo_openrouter');
		app.save(cfg);
	}
);
