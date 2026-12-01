/// <reference path="../pb_data/types.d.ts" />

/**
 * Marca do cliente (logo e cor de destaque no painel, no login e na vitrine) e
 * vitrine pública (/vitrine): página com as ofertas do dia e os links de convite
 * dos canais — para link na bio e captação de membros.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(
			new FileField({
				name: 'logo',
				maxSelect: 1,
				maxSize: 2 * 1024 * 1024,
				mimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'],
				protected: false
			})
		);
		cfg.fields.add(new TextField({ name: 'cor_marca', max: 9, pattern: '^(#[0-9a-fA-F]{6})?$' }));
		cfg.fields.add(new BoolField({ name: 'vitrine_ativa' }));
		cfg.fields.add(new TextField({ name: 'vitrine_titulo', max: 120 }));
		cfg.fields.add(new TextField({ name: 'vitrine_texto', max: 500 }));
		app.save(cfg);
		const grupos = app.findCollectionByNameOrId('grupos');
		grupos.fields.add(new TextField({ name: 'convite', max: 300 }));
		app.save(grupos);
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['logo', 'cor_marca', 'vitrine_ativa', 'vitrine_titulo', 'vitrine_texto']) cfg.fields.removeByName(n);
		app.save(cfg);
		const grupos = app.findCollectionByNameOrId('grupos');
		grupos.fields.removeByName('convite');
		app.save(grupos);
	}
);
