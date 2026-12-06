/// <reference path="../pb_data/types.d.ts" />

/**
 * posts.forcado: a pessoa pediu de propósito para mandar de novo a mesma oferta no
 * mesmo canal ("Reenviar" ou "agendar mesmo assim"). Sem ele, o despacho não manda
 * uma oferta que acabou de sair no mesmo canal (rede de segurança contra repetição).
 */
migrate(
	(app) => {
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.add(new BoolField({ name: 'forcado' }));
		app.save(posts);
	},
	(app) => {
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.removeByName('forcado');
		app.save(posts);
	}
);
