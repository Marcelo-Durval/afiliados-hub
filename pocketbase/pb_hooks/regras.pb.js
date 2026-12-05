/// <reference path="../pb_data/types.d.ts" />

/**
 * Regras extras nas coleções e limites do plano.
 * Cada handler roda numa VM própria, por isso os `require` ficam dentro dos handlers.
 * Papéis: dono (tudo) · editor (curadoria, agenda e envia) · analista (leitura).
 */

// ---------------------------------------------------------------- regras extras

// o último dono ativo não pode ser rebaixado/desativado (senão ninguém administra mais)
onRecordUpdateRequest((e) => {
	const antes = e.record.original();
	const deixaDeSerDono =
		antes.getString('role') === 'dono' && antes.getBool('ativo') && (e.record.getString('role') !== 'dono' || !e.record.getBool('ativo'));
	if (deixaDeSerDono) {
		const outros = e.app.countRecords('users', $dbx.exp("role = 'dono' AND ativo = 1 AND id != {:id}", { id: e.record.id }));
		if (outros === 0) throw new BadRequestError('É preciso ter ao menos um dono ativo.');
	}
	let corpo = {};
	try {
		corpo = e.requestInfo().body || {};
	} catch (_) {}
	const trocouSenha = !!corpo.password;
	// trocar a PRÓPRIA senha sempre pede a atual (o PocketBase dispensa para quem gerencia contas, como o dono)
	if (trocouSenha && e.auth && e.auth.id === e.record.id && !antes.validatePassword(String(corpo.oldPassword || ''))) {
		throw new BadRequestError('Senha atual incorreta.', { oldPassword: new ValidationError('validation_invalid_old_password', 'Senha atual incorreta.') });
	}
	e.next();
	if (e.auth && e.auth.id === e.record.id && trocouSenha) {
		require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.senha', 'Trocou a própria senha', e.record.id);
	}
	if (e.auth && e.auth.id !== e.record.id) {
		require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.alterar', `${e.record.getString('email')} → ${e.record.getString('role')}${e.record.getBool('ativo') ? '' : ' (desativado)'}`, e.record.id);
	}
}, 'users');

onRecordCreateRequest((e) => {
	e.next();
	if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.criar', `${e.record.getString('email')} (${e.record.getString('role')})`, e.record.id);
}, 'users');

onRecordDeleteRequest((e) => {
	const email = e.record.getString('email');
	e.next();
	if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'usuario.remover', email, '');
}, 'users');

// conta desativada não loga
onRecordAuthRequest((e) => {
	if (e.record && e.record.collection().name === 'users' && !e.record.getBool('ativo')) {
		throw new ForbiddenError('Conta desativada. Fale com o dono da conta.');
	}
	e.next();
}, 'users');

// auditoria das edições feitas direto pela API
// (handlers rodam isolados: não usam variáveis de fora, por isso o nome da coleção vem do registro)
onRecordUpdateRequest((e) => {
	e.next();
	if (!e.auth) return;
	// aprende: a categoria escolhida à mão passa a reconhecer a categoria da Shopee deste produto
	const catNova = e.record.getString('categoria');
	if (catNova && catNova !== e.record.original().getString('categoria')) {
		try {
			const sc = JSON.parse(e.record.getString('shopee_cats') || '[]');
			const alvo = Array.isArray(sc) && sc.length ? String(sc[sc.length - 1]) : '';
			if (alvo) {
				for (const c of e.app.findRecordsByFilter('categorias', '', '', 200, 0)) {
					let lista = [];
					try {
						lista = JSON.parse(c.getString('shopee_cats') || '[]').map(String);
					} catch (_) {}
					const tem = lista.indexOf(alvo) >= 0;
					if (c.id === catNova && !tem) lista.push(alvo);
					else if (c.id !== catNova && tem) lista = lista.filter((x) => x !== alvo);
					else continue;
					c.set('shopee_cats', lista);
					e.app.save(c);
				}
			}
		} catch (err) {
			console.log('[aprender categoria]', err);
		}
	}
	const campos = [];
	for (const f of ['status', 'descricao_curta', 'cupom', 'categoria', 'titulo']) {
		if (String(e.record.original().get(f)) !== String(e.record.get(f))) campos.push(f);
	}
	if (campos.length) {
		require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, 'oferta.editar', `${e.record.getString('titulo').slice(0, 80)} (${campos.join(', ')})`, e.record.id);
	}
}, 'ofertas');

onRecordUpdateRequest(
	(e) => {
		e.next();
		const col = e.record.collection().name;
		if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, col + '.editar', e.record.getString('nome') || e.record.getString('nome_empresa'), e.record.id);
	},
	'modelos',
	'grupos',
	'configuracoes',
	'categorias'
);
onRecordCreateRequest(
	(e) => {
		e.next();
		if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, e.record.collection().name + '.criar', e.record.getString('nome'), e.record.id);
	},
	'modelos',
	'categorias'
);
onRecordDeleteRequest(
	(e) => {
		const nome = e.record.getString('nome');
		const col = e.record.collection().name;
		e.next();
		if (e.auth) require(`${__hooks}/lib/util.js`).auditar(e.app, e.auth.id, col + '.remover', nome, '');
	},
	'modelos',
	'grupos',
	'categorias'
);

// ---------------------------------------------------------------- limites do plano

onRecordUpdateRequest((e) => {
	const plano = require(`${__hooks}/lib/plano.js`).atual();
	if (plano.max_canais && e.record.getBool('ativo') && !e.record.original().getBool('ativo')) {
		const ativos = e.app.countRecords('grupos', $dbx.exp('ativo = 1 AND id != {:id}', { id: e.record.id }));
		if (ativos >= plano.max_canais) {
			throw new BadRequestError(`Seu plano permite ${plano.max_canais} canal(is)/grupo(s) ativo(s). Desative outro ou faça upgrade.`);
		}
	}
	e.next();
}, 'grupos');

onRecordCreateRequest((e) => {
	const plano = require(`${__hooks}/lib/plano.js`).atual();
	if (plano.max_usuarios && e.app.countRecords('users') >= plano.max_usuarios) {
		throw new BadRequestError(`Seu plano permite ${plano.max_usuarios} usuário(s). Remova alguém ou faça upgrade.`);
	}
	e.next();
}, 'users');
