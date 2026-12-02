/// <reference path="../pb_data/types.d.ts" />

/**
 * Ajustes pedidos pelo cliente:
 * - busca: mais páginas por palavra; "só categorias específicas" (descarta o
 *   que não se encaixa em nenhuma categoria); palavras de busca por categoria;
 * - categorias aprendem as categorias da Shopee (shopee_cats) quando a equipe
 *   classifica uma oferta à mão — a classificação automática fica mais certeira;
 * - parcelamento automático (máx. de parcelas, parcela mínima, sem juros, formato);
 * - intervalo de envio aleatório (mínimo e máximo);
 * - formato do envio: foto grande (imagem + legenda) ou prévia do link.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new NumberField({ name: 'busca_paginas', min: 1, max: 10 }));
		cfg.fields.add(new BoolField({ name: 'busca_so_categorias' }));
		cfg.fields.add(new BoolField({ name: 'parcelas_auto' }));
		cfg.fields.add(new NumberField({ name: 'parcelas_max', min: 2, max: 24 }));
		cfg.fields.add(new NumberField({ name: 'parcela_minima', min: 0 }));
		cfg.fields.add(new BoolField({ name: 'parcelas_sem_juros' }));
		cfg.fields.add(new SelectField({ name: 'parcela_formato', values: ['completo', 'curto', 'ate'], maxSelect: 1 }));
		cfg.fields.add(new NumberField({ name: 'envio_intervalo_max', min: 0, max: 1440 }));
		cfg.fields.add(new SelectField({ name: 'envio_formato', values: ['imagem', 'previa'], maxSelect: 1 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('busca_paginas', 3);
			c.set('busca_so_categorias', false);
			c.set('parcelas_auto', false);
			c.set('parcelas_max', 12);
			c.set('parcela_minima', 20);
			c.set('parcelas_sem_juros', true);
			c.set('parcela_formato', 'completo');
			c.set('envio_intervalo_max', c.getInt('envio_intervalo_min') || 20);
			c.set('envio_formato', 'imagem');
			app.save(c);
		}
		const cats = app.findCollectionByNameOrId('categorias');
		cats.fields.add(new TextField({ name: 'busca_palavras', max: 3000 }));
		cats.fields.add(new JSONField({ name: 'shopee_cats', maxSize: 5000 }));
		app.save(cats);
		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.add(new JSONField({ name: 'shopee_cats', maxSize: 2000 }));
		app.save(ofertas);
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['busca_paginas', 'busca_so_categorias', 'parcelas_auto', 'parcelas_max', 'parcela_minima', 'parcelas_sem_juros', 'parcela_formato', 'envio_intervalo_max', 'envio_formato']) cfg.fields.removeByName(n);
		app.save(cfg);
		const cats = app.findCollectionByNameOrId('categorias');
		for (const n of ['busca_palavras', 'shopee_cats']) cats.fields.removeByName(n);
		app.save(cats);
		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.removeByName('shopee_cats');
		app.save(ofertas);
	}
);
