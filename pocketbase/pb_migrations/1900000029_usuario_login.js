/// <reference path="../pb_data/types.d.ts" />

/**
 * Login por nome de usuário (além do e-mail) e limpeza das datas "sem prazo"
 * da Shopee (01/01/3000) gravadas como fim da promoção.
 */
migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.fields.add(new TextField({ name: 'username', max: 40, pattern: '^[a-z0-9._-]{3,40}$' }));
		users.addIndex('idx_users_username', true, 'username', "username != ''");
		users.passwordAuth.identityFields = ['email', 'username'];
		app.save(users);

		app.db().newQuery("UPDATE ofertas SET oferta_fim = '' WHERE oferta_fim >= '2900-01-01'").execute();
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.passwordAuth.identityFields = ['email'];
		users.removeIndex('idx_users_username');
		users.fields.removeByName('username');
		app.save(users);
	}
);
