/// <reference path="../pb_data/types.d.ts" />

/**
 * Horários de pico: em vez de "um post a cada X minutos", o canal pode ter
 * horários fixos (ex.: 08:00, 12:00, 19:00, 21:00) — um post por horário.
 * configuracoes.envio_horarios vale para todos; grupos.horarios sobrescreve.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new TextField({ name: 'envio_horarios', max: 1000 }));
		app.save(cfg);
		const grupos = app.findCollectionByNameOrId('grupos');
		grupos.fields.add(new TextField({ name: 'horarios', max: 1000 }));
		app.save(grupos);
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.removeByName('envio_horarios');
		app.save(cfg);
		const grupos = app.findCollectionByNameOrId('grupos');
		grupos.fields.removeByName('horarios');
		app.save(grupos);
	}
);
