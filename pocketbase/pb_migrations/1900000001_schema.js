/// <reference path="../pb_data/types.d.ts" />

/**
 * Esquema inicial do Afiliados Hub.
 *
 * Papéis (users.role): dono (tudo), editor (curadoria, agenda e envia) e
 * analista (só leitura). Regras abaixo usam estes atalhos:
 *   EQUIPE = qualquer usuário logado e ativo
 *   EDITA  = dono ou editor
 *   DONO   = só o dono
 *
 * Plataformas: o campo `plataforma` já nasce com shopee, amazon e mercadolivre
 * para as próximas integrações — hoje só a Shopee está implementada
 * (pb_hooks/lib/plataformas/).
 */
const EQUIPE = "@request.auth.id != '' && @request.auth.ativo = true";
const EDITA = `${EQUIPE} && (@request.auth.role = 'dono' || @request.auth.role = 'editor')`;
const DONO = `${EQUIPE} && @request.auth.role = 'dono'`;
const PLATAFORMAS = ['shopee', 'amazon', 'mercadolivre'];

migrate(
	(app) => {
		// ---------- users ----------
		const users = app.findCollectionByNameOrId('users');
		users.fields.add(new SelectField({ name: 'role', values: ['dono', 'editor', 'analista'], maxSelect: 1 }));
		users.fields.add(new BoolField({ name: 'ativo' }));
		users.listRule = EQUIPE;
		users.viewRule = `${EQUIPE} || id = @request.auth.id`;
		users.createRule = DONO;
		// o próprio usuário edita nome/senha, mas não o papel nem o "ativo"
		users.updateRule = `${DONO} || (id = @request.auth.id && @request.body.role:isset = false && @request.body.ativo:isset = false)`;
		users.deleteRule = `${DONO} && id != @request.auth.id`;
		// o dono redefine a senha de quem é da equipe sem precisar da senha antiga
		users.manageRule = DONO;
		app.save(users);

		// ---------- configuracoes (singleton, sem segredos) ----------
		const config = new Collection({
			type: 'base',
			name: 'configuracoes',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null,
			updateRule: DONO,
			deleteRule: null,
			fields: [
				{ name: 'nome_empresa', type: 'text' },
				{ name: 'link_base', type: 'url' },
				{ name: 'shopee_app_id', type: 'text' },
				{ name: 'busca_ativa', type: 'bool' },
				{ name: 'busca_palavras', type: 'text', max: 5000 },
				{ name: 'busca_desconto_min', type: 'number', min: 0, max: 100 },
				{ name: 'busca_comissao_min', type: 'number', min: 0, max: 100 },
				{ name: 'busca_intervalo_horas', type: 'number', min: 1, max: 168 },
				{ name: 'busca_ordem', type: 'select', values: ['relevancia', 'mais_vendidos', 'maior_comissao', 'menor_preco'], maxSelect: 1 },
				{ name: 'busca_ultima', type: 'date' },
				{ name: 'busca_ultima_msg', type: 'text', max: 2000 },
				{ name: 'envio_inicio', type: 'text', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
				{ name: 'envio_fim', type: 'text', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
				{ name: 'envio_intervalo_min', type: 'number', min: 1, max: 1440 },
				{ name: 'envio_pausa_min_seg', type: 'number', min: 0, max: 600 },
				{ name: 'envio_pausa_max_seg', type: 'number', min: 0, max: 600 },
				{ name: 'envio_pausado', type: 'bool' },
				{ name: 'duplicata_horas', type: 'number', min: 0, max: 720 },
				{ name: 'waha_sessao', type: 'text' },
				{ name: 'atualizado', type: 'autodate', onCreate: true, onUpdate: true }
			]
		});
		app.save(config);

		// ---------- segredos (só o servidor lê; o dono grava por rota própria) ----------
		const segredos = new Collection({
			type: 'base',
			name: 'segredos',
			listRule: null,
			viewRule: null,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'chave', type: 'text', required: true },
				{ name: 'valor', type: 'text', max: 5000 }
			],
			indexes: ['CREATE UNIQUE INDEX idx_segredos_chave ON segredos (chave)']
		});
		app.save(segredos);

		// ---------- categorias ----------
		const categorias = new Collection({
			type: 'base',
			name: 'categorias',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: EDITA,
			updateRule: EDITA,
			deleteRule: EDITA,
			fields: [
				{ name: 'nome', type: 'text', required: true, max: 60 },
				{ name: 'palavras', type: 'text', max: 2000 },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: ['CREATE UNIQUE INDEX idx_categorias_nome ON categorias (nome)']
		});
		app.save(categorias);

		// ---------- modelos de post ----------
		const modelos = new Collection({
			type: 'base',
			name: 'modelos',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: EDITA,
			updateRule: EDITA,
			deleteRule: EDITA,
			fields: [
				{ name: 'nome', type: 'text', required: true, max: 80 },
				{ name: 'variacoes', type: 'json', maxSize: 50000 },
				{ name: 'padrao', type: 'bool' },
				{ name: 'categoria', type: 'relation', collectionId: categorias.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			]
		});
		app.save(modelos);

		// ---------- grupos/canais do WhatsApp ----------
		const grupos = new Collection({
			type: 'base',
			name: 'grupos',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: DONO,
			updateRule: DONO,
			deleteRule: DONO,
			fields: [
				{ name: 'chat_id', type: 'text', required: true },
				{ name: 'nome', type: 'text', max: 200 },
				{ name: 'tipo', type: 'select', values: ['grupo', 'canal'], maxSelect: 1 },
				{ name: 'ativo', type: 'bool' },
				{ name: 'categorias', type: 'relation', collectionId: categorias.id, maxSelect: 50, cascadeDelete: false },
				{ name: 'modelo', type: 'relation', collectionId: modelos.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'intervalo_min', type: 'number', min: 0, max: 1440 },
				{ name: 'editores', type: 'relation', collectionId: users.id, maxSelect: 100, cascadeDelete: false },
				{ name: 'sumiu', type: 'bool' },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: ['CREATE UNIQUE INDEX idx_grupos_chat ON grupos (chat_id)']
		});
		app.save(grupos);

		// ---------- ofertas ----------
		const ofertas = new Collection({
			type: 'base',
			name: 'ofertas',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null, // nascem pelas rotas de busca/importação
			updateRule: EDITA,
			deleteRule: EDITA,
			fields: [
				{ name: 'plataforma', type: 'select', values: PLATAFORMAS, maxSelect: 1, required: true },
				{ name: 'item_id', type: 'text', required: true },
				{ name: 'shop_id', type: 'text' },
				{ name: 'titulo', type: 'text', max: 500 },
				{ name: 'descricao_curta', type: 'text', max: 500 },
				{ name: 'imagem_url', type: 'url' },
				{ name: 'preco', type: 'number' },
				{ name: 'preco_de', type: 'number' },
				{ name: 'desconto', type: 'number' },
				{ name: 'comissao_taxa', type: 'number' },
				{ name: 'comissao_valor', type: 'number' },
				{ name: 'vendas', type: 'number' },
				{ name: 'avaliacao', type: 'number' },
				{ name: 'loja', type: 'text', max: 200 },
				{ name: 'cupom', type: 'text', max: 100 },
				{ name: 'parcelas', type: 'number', min: 0, max: 24 },
				{ name: 'parcela_sem_juros', type: 'bool' },
				{ name: 'link_produto', type: 'url' },
				{ name: 'link_oferta', type: 'url' },
				{ name: 'categoria', type: 'relation', collectionId: categorias.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'status', type: 'select', values: ['nova', 'aprovada', 'descartada'], maxSelect: 1 },
				{ name: 'origem', type: 'select', values: ['busca', 'link'], maxSelect: 1 },
				{ name: 'palavra_chave', type: 'text', max: 200 },
				{ name: 'criado_por', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'editando_por', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'editando_ate', type: 'date' },
				{ name: 'ultimo_envio', type: 'date' },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: [
				'CREATE UNIQUE INDEX idx_ofertas_item ON ofertas (plataforma, item_id)',
				'CREATE INDEX idx_ofertas_status ON ofertas (status, created)'
			]
		});
		app.save(ofertas);

		// ---------- posts (agendamentos) ----------
		const posts = new Collection({
			type: 'base',
			name: 'posts',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null, // nascem pela rota /api/app/posts/agendar
			updateRule: null, // edições passam por rota própria (valida status/permissão)
			deleteRule: null,
			fields: [
				{ name: 'oferta', type: 'relation', collectionId: ofertas.id, maxSelect: 1, cascadeDelete: true, required: true },
				{ name: 'grupo', type: 'relation', collectionId: grupos.id, maxSelect: 1, cascadeDelete: true, required: true },
				{ name: 'modelo', type: 'relation', collectionId: modelos.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'texto', type: 'text', max: 4000 },
				{ name: 'agendado_para', type: 'date', required: true },
				{ name: 'status', type: 'select', values: ['agendado', 'enviando', 'enviado', 'erro', 'cancelado'], maxSelect: 1 },
				{ name: 'enviado_em', type: 'date' },
				{ name: 'erro', type: 'text', max: 2000 },
				{ name: 'tentativas', type: 'number' },
				{ name: 'waha_msg_id', type: 'text' },
				{ name: 'criado_por', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'created', type: 'autodate', onCreate: true },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: [
				'CREATE INDEX idx_posts_fila ON posts (status, agendado_para)',
				'CREATE INDEX idx_posts_grupo ON posts (grupo, agendado_para)'
			]
		});
		app.save(posts);

		// ---------- links curtos (encurtador próprio) ----------
		const links = new Collection({
			type: 'base',
			name: 'links',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'codigo', type: 'text', required: true },
				{ name: 'oferta', type: 'relation', collectionId: ofertas.id, maxSelect: 1, cascadeDelete: true },
				{ name: 'grupo', type: 'relation', collectionId: grupos.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'destino', type: 'url', required: true },
				{ name: 'cliques', type: 'number' },
				{ name: 'created', type: 'autodate', onCreate: true }
			],
			indexes: [
				'CREATE UNIQUE INDEX idx_links_codigo ON links (codigo)',
				'CREATE INDEX idx_links_oferta_grupo ON links (oferta, grupo)'
			]
		});
		app.save(links);

		const cliques = new Collection({
			type: 'base',
			name: 'cliques',
			listRule: EQUIPE,
			viewRule: EQUIPE,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'link', type: 'relation', collectionId: links.id, maxSelect: 1, cascadeDelete: true },
				{ name: 'oferta', type: 'relation', collectionId: ofertas.id, maxSelect: 1, cascadeDelete: true },
				{ name: 'grupo', type: 'relation', collectionId: grupos.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'dispositivo', type: 'select', values: ['celular', 'computador', 'outro'], maxSelect: 1 },
				{ name: 'created', type: 'autodate', onCreate: true }
			],
			indexes: ['CREATE INDEX idx_cliques_created ON cliques (created)']
		});
		app.save(cliques);

		// ---------- histórico de ações ----------
		const auditoria = new Collection({
			type: 'base',
			name: 'auditoria',
			listRule: DONO,
			viewRule: DONO,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'usuario', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
				{ name: 'acao', type: 'text', required: true, max: 80 },
				{ name: 'descricao', type: 'text', max: 1000 },
				{ name: 'alvo', type: 'text', max: 100 },
				{ name: 'created', type: 'autodate', onCreate: true }
			],
			indexes: ['CREATE INDEX idx_auditoria_created ON auditoria (created)']
		});
		app.save(auditoria);
	},
	(app) => {
		for (const nome of ['auditoria', 'cliques', 'links', 'posts', 'ofertas', 'grupos', 'modelos', 'categorias', 'segredos', 'configuracoes']) {
			try {
				app.delete(app.findCollectionByNameOrId(nome));
			} catch {}
		}
		const users = app.findCollectionByNameOrId('users');
		users.fields.removeByName('role');
		users.fields.removeByName('ativo');
		app.save(users);
	}
);
