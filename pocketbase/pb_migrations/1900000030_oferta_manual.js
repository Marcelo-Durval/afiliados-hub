/// <reference path="../pb_data/types.d.ts" />

/**
 * Ofertas cadastradas sem a API da loja (link colado + dados digitados):
 * `manual` marca a oferta (o preço não é conferido na loja antes do envio) e
 * `imagem` guarda a foto enviada do celular quando não há link da imagem.
 */
migrate(
	(app) => {
		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.add(new BoolField({ name: 'manual' }));
		ofertas.fields.add(
			new FileField({
				name: 'imagem',
				maxSelect: 1,
				maxSize: 5 * 1024 * 1024,
				mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
			})
		);
		app.save(ofertas);
	},
	(app) => {
		const ofertas = app.findCollectionByNameOrId('ofertas');
		ofertas.fields.removeByName('manual');
		ofertas.fields.removeByName('imagem');
		app.save(ofertas);
	}
);
