/// <reference path="../pb_data/types.d.ts" />

/**
 * Linha do tempo de cada post: toda mudança de status ou de horário fica
 * registrada (quando, de → para, motivo), para nada "sumir" sem explicação.
 * Mais: data do último aviso de limite diário (um aviso por dia).
 */
migrate(
	(app) => {
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.add(new JSONField({ name: 'eventos', maxSize: 20000 }));
		app.save(posts);
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new TextField({ name: 'limite_avisado_em', max: 10 }));
		app.save(cfg);
	},
	(app) => {
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.removeByName('eventos');
		app.save(posts);
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.removeByName('limite_avisado_em');
		app.save(cfg);
	}
);
