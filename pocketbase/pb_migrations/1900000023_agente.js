/// <reference path="../pb_data/types.d.ts" />

/**
 * Agente de IA (operador): de tempos em tempos confere a fila de cada canal e,
 * se faltar post para as próximas horas, busca ofertas, categoriza e agenda
 * sozinho. Parâmetros ficam na configuração; cada execução vira um registro
 * no diário `agente_execucoes` (o que viu, o que decidiu e o que fez).
 */
const EQUIPE = "@request.auth.id != '' && @request.auth.ativo = true";

migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new BoolField({ name: 'agente_ativo' }));
		cfg.fields.add(new SelectField({ name: 'agente_modo', values: ['executar', 'simular'], maxSelect: 1 }));
		cfg.fields.add(new NumberField({ name: 'agente_intervalo_horas', min: 1, max: 24 }));
		cfg.fields.add(new NumberField({ name: 'agente_horizonte_horas', min: 2, max: 72 }));
		cfg.fields.add(new NumberField({ name: 'agente_max_posts', min: 1, max: 200 }));
		cfg.fields.add(new NumberField({ name: 'agente_max_buscas', min: 0, max: 20 }));
		cfg.fields.add(new NumberField({ name: 'agente_desconto_min', min: 0, max: 99 }));
		cfg.fields.add(new NumberField({ name: 'agente_comissao_min', min: 0, max: 99 }));
		cfg.fields.add(new NumberField({ name: 'agente_repetir_dias', min: 0, max: 90 }));
		cfg.fields.add(new BoolField({ name: 'agente_texto_ia' }));
		cfg.fields.add(new TextField({ name: 'agente_instrucoes', max: 2000 }));
		cfg.fields.add(new DateField({ name: 'agente_ultima' }));
		cfg.fields.add(new DateField({ name: 'agente_rodando' }));
		// "Rodar agora" na tela: o pedido fica aqui e o cron de 1 minuto executa
		cfg.fields.add(new DateField({ name: 'agente_pedido' }));
		cfg.fields.add(new TextField({ name: 'agente_pedido_modo', max: 20 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('agente_modo', 'executar');
			c.set('agente_intervalo_horas', 3);
			c.set('agente_horizonte_horas', 12);
			c.set('agente_max_posts', 30);
			c.set('agente_max_buscas', 6);
			c.set('agente_desconto_min', 15);
			c.set('agente_comissao_min', 0);
			c.set('agente_repetir_dias', 7);
			app.save(c);
		}

		const exec = new Collection({
			type: 'base',
			name: 'agente_execucoes',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'gatilho', type: 'select', values: ['agenda', 'urgente', 'manual'], maxSelect: 1 },
				{ name: 'modo', type: 'select', values: ['executar', 'simular'], maxSelect: 1 },
				{ name: 'status', type: 'select', values: ['ok', 'nada', 'parcial', 'erro'], maxSelect: 1 },
				{ name: 'resumo', type: 'text', max: 1000 },
				{ name: 'passos', type: 'json', maxSize: 200000 },
				{ name: 'buscas', type: 'number' },
				{ name: 'novas', type: 'number' },
				{ name: 'categorizadas', type: 'number' },
				{ name: 'agendados', type: 'number' },
				{ name: 'chamadas_ia', type: 'number' },
				{ name: 'duracao_seg', type: 'number' },
				{ name: 'erro', type: 'text', max: 1000 },
				{ name: 'created', type: 'autodate', onCreate: true }
			],
			indexes: ['CREATE INDEX idx_agente_exec_created ON agente_execucoes (created)']
		});
		app.save(exec);
	},
	(app) => {
		try {
			app.delete(app.findCollectionByNameOrId('agente_execucoes'));
		} catch (_) {}
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of [
			'agente_ativo',
			'agente_modo',
			'agente_intervalo_horas',
			'agente_horizonte_horas',
			'agente_max_posts',
			'agente_max_buscas',
			'agente_desconto_min',
			'agente_comissao_min',
			'agente_repetir_dias',
			'agente_texto_ia',
			'agente_instrucoes',
			'agente_ultima',
			'agente_rodando',
			'agente_pedido',
			'agente_pedido_modo'
		])
			cfg.fields.removeByName(n);
		app.save(cfg);
	}
);
