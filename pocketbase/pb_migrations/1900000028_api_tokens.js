/// <reference path="../pb_data/types.d.ts" />

/**
 * Tokens da API para IA pessoal (Claude, ChatGPT, Gemini…): cada pessoa da equipe
 * cria os seus e conecta na IA que usa. Guarda só o hash; o token aparece uma vez.
 * A IA age com o perfil (dono/editor/analista) de quem criou o token.
 */
const DONO_DO_TOKEN = "@request.auth.id != '' && @request.auth.ativo = true && usuario = @request.auth.id";

migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		const col = new Collection({
			type: 'base',
			name: 'api_tokens',
			listRule: DONO_DO_TOKEN,
			viewRule: DONO_DO_TOKEN,
			createRule: null, // nasce pela rota (gera o token e guarda o hash)
			updateRule: null,
			deleteRule: DONO_DO_TOKEN,
			fields: [
				{ name: 'usuario', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: true, required: true },
				{ name: 'nome', type: 'text', max: 80 },
				{ name: 'hash', type: 'text', required: true, hidden: true },
				{ name: 'prefixo', type: 'text', max: 20 },
				{ name: 'ultimo_uso', type: 'date' },
				{ name: 'usos', type: 'number' },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: ['CREATE UNIQUE INDEX idx_api_tokens_hash ON api_tokens (hash)']
		});
		app.save(col);
	},
	(app) => {
		try {
			app.delete(app.findCollectionByNameOrId('api_tokens'));
		} catch (_) {}
	}
);
