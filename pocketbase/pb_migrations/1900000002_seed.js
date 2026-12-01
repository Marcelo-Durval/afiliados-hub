/// <reference path="../pb_data/types.d.ts" />

/**
 * Dados iniciais:
 * - o primeiro login (papel "dono"), vindo de HUB_ADMIN_EMAIL/HUB_ADMIN_PASSWORD
 *   (o SaaS Hub preenche na venda) — em desenvolvimento, dono@afiliados.local / teste1234;
 * - a configuração (singleton) com valores padrão seguros;
 * - as categorias (Tech, Lar, Kids) e os modelos de post do afiliado.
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

		// categorias do afiliado (o canal de cada uma é escolhido na tela Categorias e canais)
		const cats = app.findCollectionByNameOrId('categorias');
		const iniciais = [
			['Tech', 'fone, headset, carregador, celular, smartphone, smartwatch, relogio inteligente, caixa de som, bluetooth, cabo usb, mouse, teclado, notebook, tablet, monitor, ssd, pendrive, power bank, camera, gamer, smart tv, alexa, echo dot, roteador'],
			['Lar', 'panela, cozinha, air fryer, fritadeira, liquidificador, batedeira, organizador, cama, banho, toalha, lencol, travesseiro, decoracao, utensilio, aspirador, mop, limpeza, cafeteira, pote, tapete, cortina, luminaria, ventilador, jogo de pratos'],
			['Kids', 'brinquedo, infantil, crianca, bebe, kids, boneca, carrinho de controle, lego, blocos de montar, mamadeira, fralda, pelucia, quebra-cabeca, escolar, mochila infantil']
		];
		for (const [nome, palavras] of iniciais) {
			const c = new Record(cats);
			c.set('nome', nome);
			c.set('palavras', palavras);
			app.save(c);
		}

		// modelos do afiliado. [[a||b]] = trecho opcional/alternativo (some se faltar o dado)
		const RODAPE = (t) => `_${t}_`;
		const MENOR_PRECO = [
			'📉 BAIXOU MUITO: Menor preço encontrado!',
			'',
			'✨ *{titulo}*',
			'',
			'• Desconto real comparado ao valor normal',
			'• Loja oficial com envio rápido e seguro',
			'• Excelente avaliação dos compradores',
			'',
			'💰 *[[De ~{preco_de}~ por ]]{preco}*[[ (ou *{parcelamento}*)]]',
			'',
			'👇 *Aproveite o desconto neste link:*',
			'{link}',
			'',
			RODAPE('Condições de preço, parcelamento e estoque sujeitos a alteração pela loja.')
		].join('\n');
		const RELAMPAGO = [
			'⚡ ACHADO RELÂMPAGO: Corre que vale a pena!',
			'',
			'✨ *{titulo}*',
			'',
			'• {descricao_curta}',
			'• Ótima nota de avaliação na loja oficial',
			'• Alta procura nesse valor',
			'',
			'💳 *[[{parcelamento}||{preco} à vista]]*',
			'',
			'👇 *Acesse a oferta direto no link:*',
			'{link}',
			'',
			RODAPE('Condições de parcelamento e estoque sujeitos a alteração pela loja.')
		].join('\n');
		const GARIMPO = [
			'🔥 GARIMPO DO DIA: Preço caiu bastante!',
			'',
			'✨ *{titulo}*',
			'',
			'• Excelente custo-benefício na categoria',
			'• Muito bem avaliado por quem já comprou',
			'• Use o cupom *{cupom}*',
			'',
			'💰 *Saindo por apenas {preco} à vista*[[ (ou *{parcelamento}*)]]',
			'',
			'👇 *Garanta o seu antes que o preço mude:*',
			'{link}',
			'',
			RODAPE('Condições de preço, cupom e estoque sujeitos a alteração pela loja.')
		].join('\n');
		const ALERTA = [
			'🚨 ALERTA DE OFERTA: Últimas unidades nesse valor!',
			'',
			'✨ *{titulo}*',
			'',
			'• Condição especial ativa neste momento',
			'• Alta procura — o preço costuma subir rápido',
			'• Compra garantida direto pela plataforma',
			'',
			'💳 *Por {preco} à vista*[[ (ou *{parcelamento}*)]]',
			'',
			'👇 *Clique para conferir se ainda está disponível:*',
			'{link}',
			'',
			RODAPE('Valores e disponibilidade sujeitos a alteração a qualquer momento pela loja.')
		].join('\n');
		const PRATICIDADE = [
			'💡 PRATICIDADE NO DIA A DIA: Vale cada centavo!',
			'',
			'✨ *{titulo}*',
			'',
			'• Facilita a rotina e entrega ótimo desempenho',
			'• Acabamento resistente e fácil de usar',
			'• Muito elogiado nas avaliações da loja',
			'',
			'💰 *Por apenas {preco}*[[ (ou *{parcelamento}*)]]',
			'',
			'👇 *Confira todas as informações aqui:*',
			'{link}',
			'',
			RODAPE('Condições de preço e estoque sujeitos a alteração pela loja.')
		].join('\n');
		const CAMPEAO = [
			'🏆 CAMPEÃO DE VENDAS: Um dos mais pedidos!',
			'',
			'✨ *{titulo}*',
			'',
			'• Milhares de unidades vendidas com nota máxima',
			'• Ótima durabilidade e entrega acima da média',
			'• Disponível com envio rápido',
			'',
			'💳 *[[Parcele em {parcelamento}||Por {preco} à vista]]*',
			'',
			'👇 *Veja os comentários e garanta o seu:*',
			'{link}',
			'',
			RODAPE('Condições de parcelamento e estoque sujeitos a alteração pela loja.')
		].join('\n');

		const modelos = app.findCollectionByNameOrId('modelos');
		const prontos = [
			{ nome: 'Sortear entre todos', padrao: true, variacoes: [MENOR_PRECO, RELAMPAGO, GARIMPO, ALERTA, PRATICIDADE, CAMPEAO] },
			{ nome: 'Baixou muito (menor preço)', padrao: false, variacoes: [MENOR_PRECO] },
			{ nome: 'Achado relâmpago', padrao: false, variacoes: [RELAMPAGO] },
			{ nome: 'Garimpo do dia', padrao: false, variacoes: [GARIMPO] },
			{ nome: 'Alerta de oferta', padrao: false, variacoes: [ALERTA] },
			{ nome: 'Praticidade no dia a dia', padrao: false, variacoes: [PRATICIDADE] },
			{ nome: 'Campeão de vendas', padrao: false, variacoes: [CAMPEAO] }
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
