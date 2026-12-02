/// <reference path="../pb_data/types.d.ts" />

/**
 * Formato "link_grande": texto com o cartão de prévia GRANDE (foto do produto
 * em alta qualidade em cima, título e preço embaixo) — igual aos canais de
 * ofertas conhecidos. Usa o envio de prévia personalizada do WAHA
 * (/api/send/link-custom-preview, motores GOWS/NOWEB). Vira o padrão.
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		const f = cfg.fields.getByName('envio_formato');
		f.values = ['link_grande', 'imagem', 'previa'];
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('envio_formato', 'link_grande');
			app.save(c);
		}
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const c of app.findAllRecords(cfg)) {
			if (c.getString('envio_formato') === 'link_grande') {
				c.set('envio_formato', 'imagem');
				app.save(c);
			}
		}
		const f = cfg.fields.getByName('envio_formato');
		f.values = ['imagem', 'previa'];
		app.save(cfg);
	}
);
