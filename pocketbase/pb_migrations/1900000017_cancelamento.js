/// <reference path="../pb_data/types.d.ts" />

/**
 * Cancelamento rastreável: quem cancelou, quando e por quê.
 * Antes o post só virava "cancelado", sem justificativa na Programação.
 */
migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.add(new RelationField({ name: 'cancelado_por', collectionId: users.id, maxSelect: 1, cascadeDelete: false }));
		posts.fields.add(new DateField({ name: 'cancelado_em' }));
		posts.fields.add(new TextField({ name: 'motivo_cancelamento', max: 300 }));
		app.save(posts);
	},
	(app) => {
		const posts = app.findCollectionByNameOrId('posts');
		for (const n of ['cancelado_por', 'cancelado_em', 'motivo_cancelamento']) posts.fields.removeByName(n);
		app.save(posts);
	}
);
