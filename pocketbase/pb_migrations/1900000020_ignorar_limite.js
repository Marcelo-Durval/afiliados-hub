/// <reference path="../pb_data/types.d.ts" />

/**
 * Post que a pessoa mandou enviar no horário mesmo passando do limite diário
 * (confirmado na hora de agendar): o despacho não remarca este.
 */
migrate(
	(app) => {
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.add(new BoolField({ name: 'ignorar_limite' }));
		app.save(posts);
	},
	(app) => {
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.removeByName('ignorar_limite');
		app.save(posts);
	}
);
