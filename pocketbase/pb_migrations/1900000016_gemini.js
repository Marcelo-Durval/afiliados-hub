/// <reference path="../pb_data/types.d.ts" />

/**
 * Texto com IA: além do Claude, o Google Gemini.
 * - ia_provedor: 'claude' | 'gemini'
 * - ia_modelo_gemini: código do modelo (ex.: gemini-flash-latest); a lista
 *   vem da própria conta pelo botão "Carregar modelos".
 * A chave do Gemini fica em `segredos` (gemini_key), separada da do Claude.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new SelectField({ name: 'ia_provedor', values: ['claude', 'gemini'], maxSelect: 1 }));
		cfg.fields.add(new TextField({ name: 'ia_modelo_gemini', max: 100 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('ia_provedor', 'claude');
			c.set('ia_modelo_gemini', 'gemini-flash-latest');
			app.save(c);
		}
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['ia_provedor', 'ia_modelo_gemini']) cfg.fields.removeByName(n);
		app.save(cfg);
	}
);
