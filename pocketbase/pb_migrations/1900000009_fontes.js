/// <reference path="../pb_data/types.d.ts" />

/**
 * Fontes de ofertas: canais (ou grupos) do WhatsApp que a conta SEGUE — de
 * outros afiliados/achadinhos. O sistema lê as mensagens novas, extrai os links
 * da Shopee, identifica o produto e cria a oferta com o link de afiliado
 * PRÓPRIO (o link e o texto de quem postou nunca são reaproveitados).
 */
const EQUIPE = "@request.auth.id != '' && @request.auth.ativo = true";
const DONO = `${EQUIPE} && @request.auth.role = 'dono'`;

migrate(
	(app) => {
		const categorias = app.findCollectionByNameOrId('categorias');
		const fontes = new Collection({
			type: 'base',
			name: 'fontes',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null, // nascem pela rota (confere o chat no WhatsApp)
			updateRule: DONO,
			deleteRule: DONO,
			fields: [
				{ name: 'chat_id', type: 'text', required: true },
				{ name: 'nome', type: 'text', max: 200 },
				{ name: 'tipo', type: 'select', values: ['canal', 'grupo'], maxSelect: 1 },
				{ name: 'ativa', type: 'bool' },
				{ name: 'categoria', type: 'relation', collectionId: categorias.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'ultimo_ts', type: 'number' },
				{ name: 'ultima_leitura', type: 'date' },
				{ name: 'importadas', type: 'number' },
				{ name: 'ultimo_erro', type: 'text', max: 1000 },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: ['CREATE UNIQUE INDEX idx_fontes_chat ON fontes (chat_id)']
		});
		app.save(fontes);

		const ofertas = app.findCollectionByNameOrId('ofertas');
		const origem = ofertas.fields.getByName('origem');
		origem.values = ['busca', 'link', 'fonte'];
		ofertas.fields.add(new RelationField({ name: 'fonte', collectionId: fontes.id, maxSelect: 1, cascadeDelete: false }));
		app.save(ofertas);
	},
	(app) => {
		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.removeByName('fonte');
		ofertas.fields.getByName('origem').values = ['busca', 'link'];
		app.save(ofertas);
		try {
			app.delete(app.findCollectionByNameOrId('fontes'));
		} catch {}
	}
);
