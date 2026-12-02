/// <reference path="../pb_data/types.d.ts" />

/**
 * Alertas de preço na vitrine: o visitante entra com o Google, confirma o
 * WhatsApp com um código e cola o link de um produto. O sistema observa o
 * preço e, quando baixar, manda o link de afiliado pelo WhatsApp.
 *
 * - `clientes`: login dos visitantes (só Google; separado da equipe).
 * - `alertas`: produtos observados por cada cliente.
 * - As regras da equipe passam a exigir login da coleção `users`, para um
 *   cliente logado nunca casar com elas.
 */
const ANTES = "@request.auth.id != '' && @request.auth.ativo = true";
const DEPOIS = "@request.auth.collectionName = 'users' && @request.auth.ativo = true";
const REGRAS = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule'];

function trocarRegras(app, de, para) {
	for (const col of app.findAllCollections()) {
		if (col.system || col.name === 'clientes' || col.name === 'alertas') continue;
		let mudou = false;
		for (const r of REGRAS) {
			const v = col[r];
			if (typeof v === 'string' && v.indexOf(de) >= 0) {
				col[r] = v.split(de).join(para);
				mudou = true;
			}
		}
		if (mudou) app.save(col);
	}
}

migrate(
	(app) => {
		trocarRegras(app, ANTES, DEPOIS);

		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new BoolField({ name: 'alertas_ativo' }));
		cfg.fields.add(new NumberField({ name: 'alerta_queda_min', min: 1, max: 90 }));
		cfg.fields.add(new NumberField({ name: 'alerta_max_cliente', min: 1, max: 100 }));
		cfg.fields.add(new TextField({ name: 'alerta_mensagem', max: 2000 }));
		cfg.fields.add(new TextField({ name: 'google_client_id', max: 300 }));
		app.save(cfg);
		for (const c of app.findAllRecords(cfg)) {
			c.set('alertas_ativo', false);
			c.set('alerta_queda_min', 10);
			c.set('alerta_max_cliente', 10);
			c.set('alerta_mensagem', '');
			app.save(c);
		}

		const USERS = DEPOIS;
		const DONO = `${DEPOIS} && @request.auth.role = 'dono'`;

		const clientes = new Collection({
			type: 'auth',
			name: 'clientes',
			listRule: USERS,
			viewRule: `id = @request.auth.id || (${USERS})`,
			createRule: '', // cadastro só pelo Google (criação direta é barrada no hook)
			updateRule: null, // muda pelas rotas próprias
			deleteRule: `id = @request.auth.id || (${DONO})`,
			authRule: 'bloqueado = false',
			passwordAuth: { enabled: false, identityFields: ['email'] },
			oauth2: { enabled: false, mappedFields: { name: 'name', avatarURL: 'avatar' } },
			fields: [
				{ name: 'name', type: 'text', max: 200 },
				{ name: 'avatar', type: 'url' },
				{ name: 'whatsapp', type: 'text', max: 40 },
				{ name: 'whatsapp_chat', type: 'text', max: 80 },
				{ name: 'whatsapp_verificado', type: 'bool' },
				{ name: 'whatsapp_pendente', type: 'text', max: 40, hidden: true },
				{ name: 'whatsapp_chat_pendente', type: 'text', max: 80, hidden: true },
				{ name: 'codigo_hash', type: 'text', max: 200, hidden: true },
				{ name: 'codigo_expira', type: 'date', hidden: true },
				{ name: 'codigo_tentativas', type: 'number', hidden: true },
				{ name: 'codigos_enviados', type: 'number', hidden: true },
				{ name: 'codigos_janela', type: 'date', hidden: true },
				{ name: 'aceite_em', type: 'date' },
				{ name: 'bloqueado', type: 'bool' },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			]
		});
		app.save(clientes);

		const alertas = new Collection({
			type: 'base',
			name: 'alertas',
			listRule: `cliente = @request.auth.id || (${USERS})`,
			viewRule: `cliente = @request.auth.id || (${USERS})`,
			createRule: null,
			updateRule: null,
			deleteRule: `cliente = @request.auth.id || (${DONO})`,
			fields: [
				{ name: 'cliente', type: 'relation', collectionId: clientes.id, maxSelect: 1, required: true, cascadeDelete: true },
				{ name: 'plataforma', type: 'text', max: 30 },
				{ name: 'item_id', type: 'text', max: 40, required: true },
				{ name: 'shop_id', type: 'text', max: 40 },
				{ name: 'link_produto', type: 'url' },
				{ name: 'titulo', type: 'text', max: 500 },
				{ name: 'imagem_url', type: 'url' },
				{ name: 'preco_inicial', type: 'number' },
				{ name: 'preco_atual', type: 'number' },
				{ name: 'menor_preco', type: 'number' },
				{ name: 'preco_alvo', type: 'number' },
				{ name: 'preco_referencia', type: 'number' },
				{ name: 'avisos', type: 'number' },
				{ name: 'ultimo_aviso', type: 'date' },
				{ name: 'ultimo_preco_avisado', type: 'number' },
				{ name: 'verificado_em', type: 'date' },
				{ name: 'status', type: 'select', values: ['ativo', 'indisponivel'], maxSelect: 1 },
				{ name: 'erro', type: 'text', max: 500 },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: ['CREATE UNIQUE INDEX idx_alertas_item ON alertas (cliente, plataforma, item_id)', 'CREATE INDEX idx_alertas_verif ON alertas (status, verificado_em)']
		});
		app.save(alertas);
	},
	(app) => {
		for (const n of ['alertas', 'clientes']) {
			try {
				app.delete(app.findCollectionByNameOrId(n));
			} catch (_) {}
		}
		const cfg = app.findCollectionByNameOrId('configuracoes');
		for (const n of ['alertas_ativo', 'alerta_queda_min', 'alerta_max_cliente', 'alerta_mensagem', 'google_client_id']) cfg.fields.removeByName(n);
		app.save(cfg);
		trocarRegras(app, DEPOIS, ANTES);
	}
);
