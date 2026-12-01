/// <reference path="../pb_data/types.d.ts" />

/**
 * Dados iniciais:
 * - o primeiro login (papel "dono"), vindo de HUB_ADMIN_EMAIL/HUB_ADMIN_PASSWORD
 *   (o SaaS Hub preenche na venda) — em desenvolvimento, dono@afiliados.local / teste1234;
 * - a configuração (singleton) com valores padrão seguros;
 * - categorias e modelos de post prontos para usar.
 */
migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		const email = $os.getenv('HUB_ADMIN_EMAIL') || 'dono@afiliados.local';
		const senha = $os.getenv('HUB_ADMIN_PASSWORD') || 'teste1234';
		const dono = new Record(users);
		dono.set('email', email);
		dono.set('emailVisibility', true);
		dono.set('verified', true);
		dono.set('password', senha);
		dono.set('passwordConfirm', senha);
		dono.set('name', $os.getenv('HUB_CLIENTE_NOME') || 'Dono');
		dono.set('role', 'dono');
		dono.set('ativo', true);
		app.save(dono);

		const config = new Record(app.findCollectionByNameOrId('configuracoes'));
		config.set('nome_empresa', $os.getenv('HUB_CLIENTE_EMPRESA') || 'Minhas Ofertas');
		config.set('link_base', $os.getenv('APP_ORIGIN') || '');
		config.set('busca_ativa', false);
		config.set('busca_palavras', '');
		config.set('busca_desconto_min', 20);
		config.set('busca_comissao_min', 0);
		config.set('busca_intervalo_horas', 6);
		config.set('busca_ordem', 'mais_vendidos');
		config.set('envio_inicio', '08:00');
		config.set('envio_fim', '22:00');
		config.set('envio_intervalo_min', 20);
		config.set('envio_pausa_min_seg', 20);
		config.set('envio_pausa_max_seg', 45);
		config.set('envio_pausado', false);
		config.set('duplicata_horas', 24);
		config.set('waha_sessao', 'default');
		app.save(config);

		const cats = app.findCollectionByNameOrId('categorias');
		const iniciais = [
			['Casa e cozinha', 'panela, cozinha, organizador, cama, banho, decoração, utensílio'],
			['Eletrônicos', 'fone, carregador, celular, smartwatch, caixa de som, cabo, mouse, teclado'],
			['Moda', 'camiseta, tênis, vestido, bolsa, calça, relógio, óculos'],
			['Beleza', 'perfume, maquiagem, skincare, shampoo, creme, secador'],
			['Infantil', 'brinquedo, bebê, infantil, criança'],
			['Esporte', 'academia, garrafa, bicicleta, fitness, corrida']
		];
		for (const [nome, palavras] of iniciais) {
			const c = new Record(cats);
			c.set('nome', nome);
			c.set('palavras', palavras);
			app.save(c);
		}

		const modelos = app.findCollectionByNameOrId('modelos');
		const prontos = [
			{
				nome: 'Oferta padrão',
				padrao: true,
				variacoes: [
					'🔥 *{titulo}*\n\n{descricao_curta}\n\n~De {preco_de}~\n💰 *Por {preco}* ({desconto} OFF)\n🎟️ Cupom: *{cupom}*\n\n🛒 Compre aqui: {link}',
					'⚡ *OFERTA* ⚡\n*{titulo}*\n\n{descricao_curta}\n\n❌ ~{preco_de}~\n✅ *{preco}* — {desconto} de desconto\n🎟️ Use o cupom *{cupom}*\n\n👉 {link}',
					'🛍️ Achado do dia na {loja}!\n\n*{titulo}*\n{descricao_curta}\n\nDe ~{preco_de}~ por *{preco}*\n🎟️ Cupom: *{cupom}*\n\n🔗 {link}'
				]
			},
			{
				nome: 'Relâmpago',
				padrao: false,
				variacoes: [
					'🚨 *CORRE QUE ACABA!* 🚨\n\n*{titulo}*\n💥 *{preco}* (era ~{preco_de}~)\n\n⏳ Preço pode mudar a qualquer momento\n👉 {link}'
				]
			},
			{
				nome: 'Simples',
				padrao: false,
				variacoes: ['*{titulo}*\n{preco}\n{link}']
			}
		];
		for (const m of prontos) {
			const r = new Record(modelos);
			r.set('nome', m.nome);
			r.set('padrao', m.padrao);
			r.set('variacoes', m.variacoes);
			app.save(r);
		}
	},
	(app) => {
		for (const nome of ['modelos', 'categorias', 'configuracoes']) {
			try {
				const col = app.findCollectionByNameOrId(nome);
				app.findAllRecords(col).forEach((r) => app.delete(r));
			} catch {}
		}
	}
);
