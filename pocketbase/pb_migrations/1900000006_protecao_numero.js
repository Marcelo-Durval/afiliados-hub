/// <reference path="../pb_data/types.d.ts" />

/**
 * Proteção do número de WhatsApp (o maior motivo de cancelamento é número banido):
 * - envio_max_dia: limite de posts por número por dia (0 = sem limite);
 * - aquecimento: número novo começa com poucos posts/dia e sobe aos poucos;
 * - número reserva: segunda sessão do WAHA que assume se a principal cair
 *   (precisa ser admin dos mesmos canais).
 */
migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new NumberField({ name: 'envio_max_dia', min: 0, max: 2000 }));
		cfg.fields.add(new BoolField({ name: 'aquecimento_ativo' }));
		cfg.fields.add(new DateField({ name: 'aquecimento_inicio' }));
		cfg.fields.add(new NumberField({ name: 'aquecimento_inicial', min: 1, max: 500 }));
		cfg.fields.add(new NumberField({ name: 'aquecimento_passo', min: 1, max: 500 }));
		cfg.fields.add(new TextField({ name: 'wa_conta', max: 100 }));
		cfg.fields.add(new TextField({ name: 'waha_sessao_reserva', max: 60 }));
		cfg.fields.add(new TextField({ name: 'wa_reserva_status', max: 40 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('envio_max_dia', 80);
			c.set('aquecimento_ativo', true);
			c.set('aquecimento_inicial', 10);
			c.set('aquecimento_passo', 10);
			app.save(c);
		}
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.add(new TextField({ name: 'sessao', max: 60 }));
		app.save(posts);
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['envio_max_dia', 'aquecimento_ativo', 'aquecimento_inicio', 'aquecimento_inicial', 'aquecimento_passo', 'wa_conta', 'waha_sessao_reserva', 'wa_reserva_status']) cfg.fields.removeByName(n);
		app.save(cfg);
		const posts = app.findCollectionByNameOrId('posts');
		posts.fields.removeByName('sessao');
		app.save(posts);
	}
);
