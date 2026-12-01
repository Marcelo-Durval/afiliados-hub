/// <reference path="../pb_data/types.d.ts" />

/**
 * - vendas: compras fechadas vindas do relatório de conversões da plataforma
 *   (Shopee: conversionReport), ligadas ao canal pelo Sub ID e à oferta pelo item;
 * - precos: histórico de preço de cada oferta (base do "menor preço" de verdade);
 * - posts.link: o link curto (e o de afiliado por trás) usado no post;
 * - ofertas: preco_anterior, menor_preco_30d e queda_pct (calculados ao atualizar o preço);
 * - configuracoes: modo automático (oferta classificada entra sozinha na fila) e avisos por ntfy.
 */
const EQUIPE = "@request.auth.id != '' && @request.auth.ativo = true";

migrate(
	(app) => {
		const ofertas = app.findCollectionByNameOrId('ofertas');
		const grupos = app.findCollectionByNameOrId('grupos');

		const vendas = new Collection({
			type: 'base',
			name: 'vendas',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'chave', type: 'text', required: true },
				{ name: 'plataforma', type: 'select', values: ['shopee', 'amazon', 'mercadolivre'], maxSelect: 1 },
				{ name: 'conversao_id', type: 'text' },
				{ name: 'pedido_id', type: 'text' },
				{ name: 'status', type: 'text', max: 60 },
				{ name: 'cancelada', type: 'bool' },
				{ name: 'data_compra', type: 'date' },
				{ name: 'data_clique', type: 'date' },
				{ name: 'item_id', type: 'text' },
				{ name: 'item_nome', type: 'text', max: 500 },
				{ name: 'qtd', type: 'number' },
				{ name: 'valor', type: 'number' },
				{ name: 'comissao', type: 'number' },
				{ name: 'sub_id', type: 'text', max: 300 },
				{ name: 'grupo', type: 'relation', collectionId: grupos.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'oferta', type: 'relation', collectionId: ofertas.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: ['CREATE UNIQUE INDEX idx_vendas_chave ON vendas (chave)', 'CREATE INDEX idx_vendas_data ON vendas (data_compra)']
		});
		app.save(vendas);

		const precos = new Collection({
			type: 'base',
			name: 'precos',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'oferta', type: 'relation', collectionId: ofertas.id, maxSelect: 1, cascadeDelete: true, required: true },
				{ name: 'preco', type: 'number' },
				{ name: 'created', type: 'autodate', onCreate: true }
			],
			indexes: ['CREATE INDEX idx_precos_oferta ON precos (oferta, created)']
		});
		app.save(precos);

		// post guarda qual link curto/afiliado usou (para mostrar e copiar na Programação)
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.add(new RelationField({ name: 'link', collectionId: app.findCollectionByNameOrId('links').id, maxSelect: 1, cascadeDelete: false }));
		app.save(posts);

		ofertas.fields.add(new NumberField({ name: 'preco_anterior' }));
		ofertas.fields.add(new NumberField({ name: 'menor_preco_30d' }));
		ofertas.fields.add(new NumberField({ name: 'queda_pct' }));
		app.save(ofertas);

		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new BoolField({ name: 'auto_ativo' }));
		cfg.fields.add(new NumberField({ name: 'auto_desconto_min', min: 0, max: 100 }));
		cfg.fields.add(new NumberField({ name: 'auto_comissao_min', min: 0, max: 100 }));
		cfg.fields.add(new BoolField({ name: 'auto_so_queda' }));
		cfg.fields.add(new NumberField({ name: 'auto_max_dia', min: 1, max: 200 }));
		cfg.fields.add(new BoolField({ name: 'ntfy_ativo' }));
		cfg.fields.add(new URLField({ name: 'ntfy_url' }));
		cfg.fields.add(new TextField({ name: 'ntfy_topico', max: 120 }));
		cfg.fields.add(new BoolField({ name: 'ntfy_whatsapp' }));
		cfg.fields.add(new BoolField({ name: 'ntfy_erros' }));
		cfg.fields.add(new BoolField({ name: 'ntfy_vendas' }));
		cfg.fields.add(new TextField({ name: 'wa_ultimo_status', max: 40 }));
		cfg.fields.add(new DateField({ name: 'vendas_ultima' }));
		cfg.fields.add(new TextField({ name: 'vendas_ultima_msg', max: 2000 }));
		app.save(cfg);

		for (const c of app.findAllRecords(cfg)) {
			c.set('auto_ativo', false);
			c.set('auto_desconto_min', 30);
			c.set('auto_comissao_min', 0);
			c.set('auto_so_queda', false);
			c.set('auto_max_dia', 20);
			c.set('ntfy_ativo', false);
			c.set('ntfy_url', 'https://ntfy.sh');
			c.set('ntfy_whatsapp', true);
			c.set('ntfy_erros', true);
			c.set('ntfy_vendas', true);
			app.save(c);
		}
	},
	(app) => {
		for (const n of ['vendas', 'precos']) {
			try {
				app.delete(app.findCollectionByNameOrId(n));
			} catch {}
		}
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.removeByName('link');
		app.save(posts);
		const ofertas = app.findCollectionByNameOrId('ofertas');
		for (const n of ['preco_anterior', 'menor_preco_30d', 'queda_pct']) ofertas.fields.removeByName(n);
		app.save(ofertas);
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['auto_ativo', 'auto_desconto_min', 'auto_comissao_min', 'auto_so_queda', 'auto_max_dia', 'ntfy_ativo', 'ntfy_url', 'ntfy_topico', 'ntfy_whatsapp', 'ntfy_erros', 'ntfy_vendas', 'wa_ultimo_status', 'vendas_ultima', 'vendas_ultima_msg']) {
			cfg.fields.removeByName(n);
		}
		app.save(cfg);
	}
);
