/// <reference path="../pb_data/types.d.ts" />

/**
 * Texto com IA (Claude), opcional e só no agendamento manual — o modo
 * automático usa sempre os modelos prontos. A chave fica em `segredos`
 * (ia_key); o texto gerado fica guardado na oferta (reaproveitado) e há um
 * teto mensal de gerações.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new BoolField({ name: 'ia_ativa' }));
		cfg.fields.add(new SelectField({ name: 'ia_modelo', values: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], maxSelect: 1 }));
		cfg.fields.add(new TextField({ name: 'ia_tom', max: 1500 }));
		cfg.fields.add(new NumberField({ name: 'ia_limite_mes', min: 0, max: 100000 }));
		cfg.fields.add(new NumberField({ name: 'ia_uso_mes', min: 0 }));
		cfg.fields.add(new TextField({ name: 'ia_mes', max: 7 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('ia_ativa', false);
			c.set('ia_modelo', 'claude-opus-5-5');
			c.set('ia_tom', 'Animado e direto, com emojis na medida, frases curtas. Português do Brasil.');
			c.set('ia_limite_mes', 300);
			c.set('ia_uso_mes', 0);
			app.save(c);
		}
		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.add(new TextField({ name: 'texto_ia', max: 4000 }));
		ofertas.fields.add(new DateField({ name: 'texto_ia_em' }));
		app.save(ofertas);
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['ia_ativa', 'ia_modelo', 'ia_tom', 'ia_limite_mes', 'ia_uso_mes', 'ia_mes']) cfg.fields.removeByName(n);
		app.save(cfg);
		const ofertas = app.findCollectionByNameOrId('ofertas');
		for (const n of ['texto_ia', 'texto_ia_em']) ofertas.fields.removeByName(n);
		app.save(ofertas);
	}
);
