/**
 * Teste de ponta a ponta da API (PocketBase real + dublês da Shopee e do WAHA).
 *
 *   npm run test:api
 *
 * Sobe um PocketBase limpo numa pasta temporária, com as migrations e hooks
 * do projeto, e percorre o fluxo: login → credenciais Shopee → busca e link
 * colado → sincronizar grupos → agendar → despacho pelo cron → clique no
 * link curto → permissões por papel.
 */
// datas do teste no mesmo fuso do servidor ("hoje"/"amanhã" de Brasília, inclusive depois das 21h)
process.env.TZ = 'America/Sao_Paulo';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { iniciar as iniciarMock, estado } from './mock-servicos.mjs';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PB_BIN = process.env.PB_BIN || 'pocketbase';
const PORTA = 8191;
const API = `http://127.0.0.1:${PORTA}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afiliados-pb-'));

const mock = await iniciarMock();
const pb = spawn(
	PB_BIN,
	[
		'serve',
		'--dev',
		'--automigrate=false',
		`--http=127.0.0.1:${PORTA}`,
		`--dir=${dir}`,
		`--migrationsDir=${RAIZ}/pocketbase/pb_migrations`,
		`--hooksDir=${RAIZ}/pocketbase/pb_hooks`
	],
	{
		env: {
			...process.env,
			TZ: 'America/Sao_Paulo',
			SHOPEE_API_URL: 'http://127.0.0.1:8787/graphql',
			WAHA_URL: 'http://127.0.0.1:8787',
			WAHA_API_KEY: 'chave-waha',
			APP_ORIGIN: 'https://ofertas.exemplo.com.br',
			IA_API_URL: 'http://127.0.0.1:8787/v1/messages',
			GEMINI_API_URL: 'http://127.0.0.1:8787/gemini/v1beta',
			OPENAI_API_URL: 'http://127.0.0.1:8787/openai/v1',
			OPENROUTER_API_URL: 'http://127.0.0.1:8787/openrouter/api/v1',
			ML_API_URL: 'http://127.0.0.1:8787/ml',
			ML_AUTH_URL: 'http://127.0.0.1:8787/mlauth',
			AMAZON_API_URL: 'http://127.0.0.1:8787/amazon',
			AMAZON_AUTH_URL: 'http://127.0.0.1:8787/amazon/token',
			HUB_ADMIN_EMAIL: 'dono@teste.com',
			HUB_ADMIN_PASSWORD: 'senha-forte-123'
		},
		stdio: ['ignore', 'pipe', 'pipe']
	}
);
let log = '';
pb.stdout.on('data', (d) => (log += d));
pb.stderr.on('data', (d) => (log += d));

function fim(codigo) {
	pb.kill();
	mock.close();
	fs.rmSync(dir, { recursive: true, force: true });
	process.exit(codigo);
}

async function req(metodo, caminho, corpo, token, extra = {}) {
	const r = await fetch(API + caminho, {
		method: metodo,
		redirect: 'manual',
		headers: {
			'Content-Type': 'application/json',
			...(token ? { Authorization: token } : {}),
			...(extra.headers || {})
		},
		body: corpo ? JSON.stringify(corpo) : undefined
	});
	const txt = await r.text();
	let json = null;
	try {
		json = JSON.parse(txt);
	} catch {}
	return { status: r.status, json, txt, headers: r.headers };
}

const passo = async (nome, fn) => {
	try {
		await fn();
		console.log('  ✓', nome);
	} catch (err) {
		console.log('  ✗', nome);
		console.error(err);
		console.error(
			'--- log do PocketBase ---\n' +
				log
					.split('\n')
					.filter(
						(l) =>
							!/^\s*(SELECT|INSERT|UPDATE|DELETE|PRAGMA|BEGIN|COMMIT)/.test(l) &&
							/rror|panic|xception/.test(l)
					)
					.slice(-30)
					.join('\n')
		);
		fim(1);
	}
};

// espera o servidor
for (let i = 0; i < 50; i++) {
	try {
		if ((await fetch(API + '/api/health')).ok) break;
	} catch {}
	await new Promise((r) => setTimeout(r, 200));
}
// superusuário só do teste (cria "clientes do Google" sem passar pelo Google)
{
	const { execFileSync } = await import('node:child_process');
	execFileSync(PB_BIN, ['superuser', 'upsert', 'su@teste.com', 'senha-super-123', `--dir=${dir}`], {
		stdio: 'ignore'
	});
}

let dono, ofertaId, grupoVip, grupoCasa, canalId, postId, codigo;

await passo('login do dono criado pela migration (HUB_ADMIN_*)', async () => {
	const r = await req('POST', '/api/collections/users/auth-with-password', {
		identity: 'dono@teste.com',
		password: 'senha-forte-123'
	});
	assert.equal(r.status, 200, r.txt);
	assert.equal(r.json.record.role, 'dono');
	dono = r.json.token;
});

await passo('sem credenciais a busca explica o que falta', async () => {
	const r = await req('POST', '/api/app/ofertas/buscar', { palavra: 'fone' }, dono);
	assert.equal(r.status, 400);
	assert.match(r.json.message, /App ID e o Secret/);
});

await passo('salva App ID (config) e Secret (rota própria, nunca volta pela API)', async () => {
	const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
		.items[0];
	assert.equal(cfg.link_base, 'https://ofertas.exemplo.com.br');
	const u = await req(
		'PATCH',
		`/api/collections/configuracoes/records/${cfg.id}`,
		{
			shopee_app_id: '123',
			envio_pausa_min_seg: 0,
			envio_pausa_max_seg: 1,
			envio_formato: 'previa'
		},
		dono
	);
	assert.equal(u.status, 200, u.txt);
	assert.equal(
		(await req('POST', '/api/app/segredos', { shopee_secret: 'segredo' }, dono)).status,
		200
	);
	const st = await req('GET', '/api/app/segredos', null, dono);
	assert.deepEqual(st.json, {
		shopee_secret: true,
		ntfy_token: false,
		ia_key: false,
		gemini_key: false,
		openai_key: false,
		openrouter_key: false,
		ml_client_secret: false,
		amazon_secret: false
	});
	const lista = await req('GET', '/api/collections/segredos/records', null, dono);
	assert.ok(
		lista.status === 403 || (lista.json.items || []).length === 0,
		'segredos não podem vazar'
	);
	const t = await req('POST', '/api/app/plataformas/shopee/testar', null, dono);
	assert.equal(t.status, 200, t.txt);
});

await passo('busca grava só ofertas acima do desconto mínimo', async () => {
	const r = await req(
		'POST',
		'/api/app/ofertas/buscar',
		{ palavra: 'casa', desconto_min: 20 },
		dono
	);
	assert.equal(r.status, 200, r.txt);
	assert.equal(r.json.novas, 1);
	assert.equal(r.json.ignoradas, 1);
	const of = (await req('GET', '/api/collections/ofertas/records?expand=categoria', null, dono))
		.json.items[0];
	assert.equal(of.titulo, 'Fone Bluetooth TWS com Case');
	assert.equal(of.preco, 59.9);
	assert.equal(of.preco_de, 99.83);
	assert.equal(of.comissao_taxa, 8);
	assert.equal(of.expand?.categoria?.nome, 'Tech', 'categoria automática por palavra-chave');
	ofertaId = of.id;
});

await passo(
	'busca por categoria da Shopee junta pelo menos 50 ofertas (várias páginas)',
	async () => {
		const cats = await req('GET', '/api/app/shopee/categorias', null, dono);
		assert.equal(cats.status, 200, cats.txt);
		const cel = cats.json.find((c) => c.nome === 'Celulares e Dispositivos');
		assert.ok(cel && cel.sub.length, 'lista de categorias da Shopee');
		const r = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ palavra: 'lote', shopee_cat: String(cel.id), minimo: 50, desconto_min: 0 },
			dono
		);
		assert.equal(r.status, 200, r.txt);
		assert.equal(r.json.paginas, 2, 'parou ao passar de 50');
		assert.equal(r.json.novas, 60);
		assert.equal(r.json.categoria_nome, 'Celulares e Dispositivos');
		const lista = (
			await req(
				'GET',
				'/api/collections/ofertas/records?perPage=200&filter=' +
					encodeURIComponent('titulo~"Produto lote"'),
				null,
				dono
			)
		).json.items;
		assert.ok(
			lista.every((o) => (o.shopee_cats || []).includes(String(cel.id))),
			'todas da categoria escolhida'
		);
		// limpa para não atrapalhar os próximos passos
		for (const o of lista)
			await req('DELETE', `/api/collections/ofertas/records/${o.id}`, null, dono);

		// API recusa a categoria (System Error 10000): busca pela palavra e filtra pelo número da categoria nos produtos
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ catErro: true })
		});
		const r2 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ palavra: 'lote', shopee_cat: String(cel.id), minimo: 50, desconto_min: 0 },
			dono
		);
		assert.equal(r2.status, 200, r2.txt);
		assert.equal(r2.json.categoria_por_nome, true);
		assert.equal(r2.json.novas, 60, 'metade de cada página é da categoria: 4 páginas × 15');
		const lista2 = (
			await req(
				'GET',
				'/api/collections/ofertas/records?perPage=200&filter=' +
					encodeURIComponent('titulo~"Produto lote"'),
				null,
				dono
			)
		).json.items;
		assert.ok(lista2.every((o) => (o.shopee_cats || []).includes(String(cel.id))));
		for (const o of lista2)
			await req('DELETE', `/api/collections/ofertas/records/${o.id}`, null, dono);
		// sem palavra: busca pelo nome da categoria e das subcategorias, sem erro
		const r3 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ shopee_cat: String(cel.id), minimo: 50, desconto_min: 99 },
			dono
		);
		assert.equal(r3.status, 200, r3.txt);
		assert.ok(r3.json.paginas >= 2, 'percorreu as subcategorias: ' + r3.json.paginas);
		// subcategoria "Outros": não busca a palavra "Outros"; e se a Shopee recusar a ordem, tenta por relevância
		const mae = cats.json.find((c) => c.sub.some((x) => x.nome === 'Outros'));
		const outros = mae.sub.find((x) => x.nome === 'Outros');
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ ordemErro: true })
		});
		const r4 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ shopee_cat: String(outros.id), ordem: 'mais_vendidos', minimo: 5, desconto_min: 99 },
			dono
		);
		assert.equal(r4.status, 200, r4.txt);
		assert.equal(r4.json.categoria_nome, `${mae.nome} › Outros`);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ catErro: false, ordemErro: false })
		});
		// página funda que falha no meio: guarda o que veio e avisa
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ paginaErroDe: 3 })
		});
		const r5 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ palavra: 'lote', minimo: 200, desconto_min: 0 },
			dono
		);
		assert.equal(r5.status, 200, r5.txt);
		assert.equal(r5.json.paginas, 2);
		assert.equal(r5.json.novas, 60);
		assert.match(r5.json.parou_por_erro, /10000/);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ paginaErroDe: 0 })
		});
		const lista5 = (
			await req(
				'GET',
				'/api/collections/ofertas/records?perPage=200&filter=' +
					encodeURIComponent('titulo~"Produto lote"'),
				null,
				dono
			)
		).json.items;
		for (const o of lista5)
			await req('DELETE', `/api/collections/ofertas/records/${o.id}`, null, dono);

		// "Mãe e Bebê (tudo)" no cliente: produto que quebra campo extra → repete com os campos básicos
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		const bebe = cats.json.find((c) => c.nome === 'Mãe e Bebê');
		await ctl({ catErro: true, erroCampos: true });
		const r6 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ shopee_cat: String(bebe.id), ordem: 'mais_vendidos', minimo: 5, desconto_min: 99 },
			dono
		);
		assert.equal(r6.status, 200, r6.txt);
		assert.ok(r6.json.recebidas > 0, 'trouxe ofertas sem os campos extras');
		// nome da categoria recusado de qualquer jeito (com e sem acento): vai pelas subcategorias
		await ctl({ erroCampos: false, palavrasErro: ['Mãe e Bebê', 'Mae e Bebe'] });
		const r7 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ shopee_cat: String(bebe.id), ordem: 'mais_vendidos', minimo: 5, desconto_min: 99 },
			dono
		);
		assert.equal(r7.status, 200, r7.txt);
		assert.equal(r7.json.categoria_por_nome, true);
		assert.ok(r7.json.recebidas > 0, 'trouxe pelas subcategorias');
		// tudo recusado: mensagem clara
		await ctl({
			palavrasErro: [
				'Mãe e Bebê',
				'Mae e Bebe',
				...bebe.sub.flatMap((x) => [
					x.nome,
					x.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
				])
			]
		});
		const r8 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ shopee_cat: String(bebe.id), minimo: 5, desconto_min: 99 },
			dono
		);
		assert.equal(r8.status, 400);
		assert.match(r8.json.message, /palavra-chave/);
		await ctl({ catErro: false, palavrasErro: [] });
	}
);

await passo('link colado da Shopee vira oferta (formato -i.shop.item)', async () => {
	const r = await req(
		'POST',
		'/api/app/ofertas/importar',
		{ url: 'https://shopee.com.br/Panela-de-Pressao-i.333444.99887766554?sp_atk=x' },
		dono
	);
	assert.equal(r.status, 200, r.txt);
	assert.equal(r.json.nova, true);
	const outra = await req(
		'POST',
		'/api/app/ofertas/importar',
		{ url: 'https://www.amazon.com.br/dp/B000' },
		dono
	);
	assert.equal(outra.status, 200, outra.txt);
	assert.equal(outra.json.precisa_dados, true, 'Amazon sem API: pede os dados');
	assert.match(outra.json.aviso, /etiqueta/, 'link sem tag e sem tag configurada: avisa');
});

await passo(
	'WhatsApp em "Falhou": reinicia; se o login não vale mais, limpa e mostra QR novo',
	async () => {
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		await ctl({ sessao: 'FAILED', loginInvalido: false, chamadasSessao: [] });
		const r1 = await req('POST', '/api/app/whatsapp/iniciar', {}, dono);
		assert.equal(r1.status, 200, r1.txt);
		assert.equal(
			r1.json.status,
			'WORKING',
			'queda passageira: reiniciar resolve sem perder o login'
		);
		assert.ok(!r1.json.relogin);
		await ctl({ sessao: 'FAILED', loginInvalido: true, chamadasSessao: [] });
		const r2 = await req('POST', '/api/app/whatsapp/iniciar', {}, dono);
		assert.equal(r2.status, 200, r2.txt);
		assert.equal(r2.json.status, 'SCAN_QR_CODE');
		assert.equal(r2.json.relogin, true);
		const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.deepEqual(
			est.chamadasSessao,
			['restart', 'logout'],
			'não usa /start (no WAHA ele não faz nada em sessão FAILED)'
		);
		await ctl({ sessao: 'WORKING' });
	}
);

await passo(
	'WhatsApp preso em "Iniciando": Reiniciar mantém o login; QR novo só quando pedido',
	async () => {
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		// passageiro: reiniciar resolve
		await ctl({
			sessao: 'STARTING',
			presoIniciando: false,
			loginInvalido: false,
			chamadasSessao: []
		});
		const r1 = await req('POST', '/api/app/whatsapp/iniciar', {}, dono);
		assert.equal(r1.status, 200, r1.txt);
		assert.equal(r1.json.status, 'WORKING');
		// preso de vez: avisa (travado) sem apagar o login
		await ctl({ sessao: 'STARTING', presoIniciando: true, chamadasSessao: [] });
		const r2 = await req('POST', '/api/app/whatsapp/iniciar', {}, dono);
		assert.equal(r2.status, 200, r2.txt);
		assert.equal(r2.json.status, 'STARTING');
		assert.equal(r2.json.travado, true);
		let est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.deepEqual(est.chamadasSessao, ['restart'], 'não desloga sem a pessoa pedir');
		// a pessoa pede QR novo
		const r3 = await req('POST', '/api/app/whatsapp/iniciar', { novo_login: true }, dono);
		assert.equal(r3.status, 200, r3.txt);
		assert.equal(r3.json.status, 'SCAN_QR_CODE');
		assert.equal(r3.json.relogin, true);
		est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.deepEqual(est.chamadasSessao, ['restart', 'logout']);
		await ctl({ sessao: 'WORKING', presoIniciando: false });
	}
);

await passo('conecta o WhatsApp por código de pareamento (sem QR)', async () => {
	const ctl = (b) =>
		fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
	const conectado = await req(
		'POST',
		'/api/app/whatsapp/codigo',
		{ telefone: '(11) 91234-5678' },
		dono
	);
	assert.equal(conectado.status, 400, 'sessão já conectada não pede código');
	assert.match(conectado.json.message, /Conectar WhatsApp/);
	await ctl({ sessao: 'SCAN_QR_CODE' });
	assert.equal(
		(await req('POST', '/api/app/whatsapp/codigo', { telefone: '1234' }, dono)).status,
		400,
		'número curto'
	);
	const r = await req('POST', '/api/app/whatsapp/codigo', { telefone: '(11) 91234-5678' }, dono);
	assert.equal(r.status, 200, r.txt);
	assert.equal(r.json.codigo, 'ABCD-1234');
	const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
	assert.equal(est.pareamento, '5511912345678', 'número com 55 na frente, só dígitos');
	await ctl({ sessao: 'WORKING' });
});

await passo('sincroniza grupos e canais do WhatsApp (novos nascem desativados)', async () => {
	const r = await req('POST', '/api/app/whatsapp/sincronizar', null, dono);
	assert.equal(r.status, 200, r.txt);
	assert.equal(r.json.total, 3, 'canal de terceiros fica de fora');
	const gs = (await req('GET', '/api/collections/grupos/records?sort=nome', null, dono)).json.items;
	assert.ok(gs.every((g) => g.ativo === false));
	grupoCasa = gs.find((g) => g.nome === 'Casa & Cozinha');
	grupoVip = gs.find((g) => g.nome === 'Ofertas VIP');
	assert.equal(gs.find((g) => g.tipo === 'canal').nome, 'Canal Ofertas');
	for (const g of [grupoVip, grupoCasa]) {
		assert.equal(
			(await req('PATCH', `/api/collections/grupos/records/${g.id}`, { ativo: true }, dono)).status,
			200
		);
	}
});

await passo('canal entra pelo link de convite (só se a conta for dona/admin)', async () => {
	const r = await req(
		'POST',
		'/api/app/whatsapp/canal',
		{ link: 'https://whatsapp.com/channel/0029VaPromo123' },
		dono
	);
	assert.equal(r.status, 200, r.txt);
	assert.equal(r.json.chat_id, '120363888888888888@newsletter');
	canalId = r.json.id;
	const c = (await req('GET', `/api/collections/grupos/records/${canalId}`, null, dono)).json;
	assert.equal(c.tipo, 'canal');
	assert.equal(c.ativo, true);
	const alheio = await req(
		'POST',
		'/api/app/whatsapp/canal',
		{ link: 'https://whatsapp.com/channel/0029VaAlheio99' },
		dono
	);
	assert.equal(alheio.status, 400);
	assert.match(alheio.json.message, /dona nem admin/);
	assert.equal(
		(await req('POST', '/api/app/whatsapp/canal', { link: 'qualquer coisa ;)' }, dono)).status,
		400
	);
});

await passo(
	'modelos: campos escritos de outro jeito ({produto}, {preço antigo}) funcionam',
	async () => {
		const r = await req(
			'POST',
			'/api/app/posts/previa',
			{
				oferta: ofertaId,
				texto: '✨ {produto}\nDe ~{preço antigo}~\nPor *{Preço}*\n{link}\n{nao_existe}'
			},
			dono
		);
		assert.equal(r.status, 200, r.txt);
		assert.doesNotMatch(r.json.texto, /\{produto\}|\{pre[çc]o/i, r.json.texto);
		assert.match(r.json.texto, /Por \*R\$ [\d.,]+\*/);
		assert.match(r.json.texto, /\{nao_existe\}/, 'o que não existe fica (o editor avisa)');
	}
);

await passo(
	'modelos: trechos condicionais [[se …]] (loja, cupom, desconto, categoria, canal)',
	async () => {
		const of = (
			await req('GET', `/api/collections/ofertas/records/${ofertaId}?expand=categoria`, null, dono)
		).json;
		const cat = of.expand?.categoria?.nome || '';
		const texto = [
			'*{titulo}*',
			'[[se loja = Shopee: 🎟️ Loja com cupom {cupom}]]',
			'[[se loja = Shopee e sem cupom: Shopee sem cupom]]',
			'[[se loja = Amazon: é Amazon | senão: não é Amazon]]',
			'[[se desconto >= 30 e avaliacao >= 4,5: 🔥 ótimo]]',
			'[[se preco < 10: barato demais]]',
			`[[se categoria = "${cat}": na categoria certa]]`,
			`[[se canal = "${grupoVip.nome}": só no VIP]]`,
			'[[se loja oficial: condição errada some]]',
			'{link}'
		].join('\n');
		const prev = async (extra) =>
			(await req('POST', '/api/app/posts/previa', { oferta: ofertaId, texto, ...extra }, dono)).json
				.texto;
		const t1 = await prev({});
		assert.doesNotMatch(t1, /Loja com cupom/, 'sem cupom: o trecho some (campo vazio)');
		assert.match(t1, /Shopee sem cupom/);
		assert.match(t1, /não é Amazon/);
		assert.doesNotMatch(t1, /^é Amazon$/m);
		assert.match(t1, /🔥 ótimo/);
		assert.doesNotMatch(t1, /barato demais|condição errada|\[\[|\]\]/);
		if (cat) assert.match(t1, /na categoria certa/);
		assert.doesNotMatch(t1, /só no VIP/, 'sem canal: não vale');
		assert.doesNotMatch(t1, /\n\n\n/, 'trecho que some não deixa linha em branco');
		assert.match(await prev({ grupo: grupoVip.id }), /só no VIP/, 'no canal VIP vale');
		await req('PATCH', `/api/collections/ofertas/records/${ofertaId}`, { cupom: 'FRETE10' }, dono);
		const t2 = await prev({});
		assert.match(t2, /🎟️ Loja com cupom FRETE10/);
		assert.doesNotMatch(t2, /Shopee sem cupom/);
		await req(
			'PATCH',
			`/api/collections/ofertas/records/${ofertaId}`,
			{ cupom: of.cupom || '' },
			dono
		);
	}
);

await passo('modelos do afiliado: trechos opcionais [[…]] e alternativas [[a||b]]', async () => {
	const modelos = (await req('GET', '/api/collections/modelos/records?perPage=50', null, dono)).json
		.items;
	const mid = (nome) => modelos.find((m) => m.nome.startsWith(nome)).id;
	const r = await req(
		'POST',
		'/api/app/posts/previa',
		{ oferta: ofertaId, modelo: mid('Baixou muito') },
		dono
	);
	assert.equal(r.status, 200, r.txt);
	assert.match(r.json.texto, /^📉 BAIXOU MUITO/);
	assert.match(
		r.json.avisos.join(' '),
		/preço não caiu/,
		'escolhido à mão: mostra o que o texto promete e a oferta não cumpre'
	);
	// sorteio (padrão) nunca escolhe um modelo cuja promessa a oferta não cumpre
	for (let i = 0; i < 12; i++) {
		const sorteado = await req('POST', '/api/app/posts/previa', { oferta: ofertaId }, dono);
		assert.notEqual(sorteado.json.modelo_nome, 'Baixou muito (menor preço)');
		assert.deepEqual(sorteado.json.avisos, []);
	}
	assert.match(r.json.texto, /✨ \*Fone Bluetooth TWS com Case\*/);
	assert.match(
		r.json.texto,
		/💰 \*De ~R\$ 99,83~ por R\$ 59,90\*\n/,
		'sem parcelamento o "(ou …)" some e a linha fica'
	);
	assert.doesNotMatch(r.json.texto, /\[\[|\]\]|\{/);
	// com parcelamento o trecho opcional aparece; [[a||b]] escolhe a alternativa completa
	await req(
		'PATCH',
		`/api/collections/ofertas/records/${ofertaId}`,
		{ parcelas: 10, parcela_sem_juros: true },
		dono
	);
	const p2 = await req(
		'POST',
		'/api/app/posts/previa',
		{ oferta: ofertaId, modelo: mid('Baixou muito') },
		dono
	);
	assert.match(p2.json.texto, /por R\$ 59,90\* \(ou \*10x de R\$ 5,99 sem juros\*\)/);
	const camp = await req(
		'POST',
		'/api/app/posts/previa',
		{ oferta: ofertaId, modelo: mid('Campeão') },
		dono
	);
	assert.deepEqual(camp.json.avisos, [], '1.520 vendas e nota 4,8: o "Campeão" vale');
	assert.match(camp.json.texto, /💳 \*Parcele em 10x de R\$ 5,99 sem juros\*/);
	await req('PATCH', `/api/collections/ofertas/records/${ofertaId}`, { parcelas: 0 }, dono);
	const camp2 = await req(
		'POST',
		'/api/app/posts/previa',
		{ oferta: ofertaId, modelo: mid('Campeão') },
		dono
	);
	assert.match(camp2.json.texto, /💳 \*Por R\$ 59,90\*/);
	const garimpo = await req(
		'POST',
		'/api/app/posts/previa',
		{ oferta: ofertaId, modelo: mid('Garimpo') },
		dono
	);
	assert.doesNotMatch(garimpo.json.texto, /cupom \*/, 'sem cupom a linha do cupom some');
	assert.doesNotMatch(r.json.texto, /\{/);
});

await passo('agendar no próximo horário respeita intervalo por grupo', async () => {
	const r = await req(
		'POST',
		'/api/app/posts/agendar',
		{ oferta: ofertaId, grupos: [canalId, grupoVip.id, grupoCasa.id], quando: 'agora' },
		dono
	);
	assert.equal(r.status, 200, r.txt);
	assert.equal(r.json.criados.length, 3);
	postId = r.json.criados[0].id;
	const dup = await req(
		'POST',
		'/api/app/posts/agendar',
		{ oferta: ofertaId, grupos: [grupoVip.id] },
		dono
	);
	assert.equal(dup.json.criados.length, 0);
	assert.match(dup.json.avisos[0], /já foi agendada/);
	const p = (await req('GET', `/api/collections/posts/records/${postId}`, null, dono)).json;
	codigo = /\/r\/(\w+)/.exec(p.texto)[1];
	assert.match(p.texto, /https:\/\/ofertas\.exemplo\.com\.br\/r\//);
	const lk = (
		await req(
			'GET',
			`/api/collections/links/records?filter=${encodeURIComponent(`codigo="${codigo}"`)}`,
			null,
			dono
		)
	).json.items[0];
	assert.equal(
		lk.destino,
		`https://s.shopee.com.br/afg${lk.grupo}`,
		'link de afiliado com subId do grupo'
	);
});

await passo(
	'link sem a API da loja: confere os dados, grava à mão e o post usa o link colado',
	async () => {
		const url = 'https://www.amazon.com.br/Fone-Teste/dp/B0MANUAL01?tag=minha-20&ref=x';
		const sem = await req(
			'POST',
			'/api/app/ofertas/importar',
			{ url: 'https://www.amazon.com.br/dp/B0MANUAL01' },
			dono
		);
		assert.equal(sem.json.precisa_dados, true);
		const semTag = await req(
			'POST',
			'/api/app/ofertas/importar',
			{ url: 'https://www.amazon.com.br/dp/B0MANUAL01', manual: { titulo: 'X', preco: 10 } },
			dono
		);
		assert.equal(semTag.status, 400);
		assert.match(semTag.json.message, /etiqueta de afiliado/);

		const s1 = await req(
			'POST',
			'/api/app/ofertas/importar',
			{ url, titulo: 'Fone de teste sem API' },
			dono
		);
		assert.equal(s1.status, 200, s1.txt);
		assert.equal(s1.json.plataforma, 'amazon');
		assert.equal(s1.json.item_id, 'B0MANUAL01');
		assert.equal(s1.json.link_afiliado, true);
		assert.equal(s1.json.aviso, '');
		assert.equal(s1.json.titulo, 'Fone de teste sem API', 'nome do texto compartilhado');
		assert.equal(s1.json.existente, '');

		const faltando = await req(
			'POST',
			'/api/app/ofertas/importar',
			{ url, manual: { titulo: 'Fone', preco: '' } },
			dono
		);
		assert.equal(faltando.status, 400);
		assert.match(faltando.json.message, /preço/);

		const ok = await req(
			'POST',
			'/api/app/ofertas/importar',
			{
				url,
				manual: {
					titulo: 'Fone de teste sem API',
					preco: '89,90',
					preco_de: 129.9,
					parcelas: 10,
					parcela_sem_juros: true,
					cupom: 'FONE10',
					loja: 'Loja X'
				}
			},
			dono
		);
		assert.equal(ok.status, 200, ok.txt);
		assert.equal(ok.json.nova, true);
		const of = (await req('GET', `/api/collections/ofertas/records/${ok.json.id}`, null, dono))
			.json;
		assert.equal(of.manual, true);
		assert.equal(of.item_id, 'B0MANUAL01');
		assert.equal(of.preco, 89.9);
		assert.equal(of.preco_de, 129.9);
		assert.equal(Math.round(of.desconto), 31);
		assert.equal(of.parcelas, 10);
		assert.equal(of.parcela_sem_juros, true);
		assert.equal(of.cupom, 'FONE10');
		assert.equal(of.loja, 'Loja X');
		assert.equal(of.link_oferta, url);

		// colar de novo: traz o que já foi digitado
		const s2 = await req('POST', '/api/app/ofertas/importar', { url }, dono);
		assert.equal(s2.json.existente, ok.json.id);
		assert.equal(s2.json.preco, 89.9);
		assert.equal(s2.json.cupom, 'FONE10');

		// "atualizar na loja" explica que foi digitada à mão
		const at = await req('POST', `/api/app/ofertas/${ok.json.id}/atualizar`, {}, dono);
		assert.equal(at.status, 400);
		assert.match(at.json.message, /sem a API/);

		// agenda: o post leva o link colado e o preço digitado (sem conferir na loja)
		const ag = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ok.json.id, grupos: [grupoCasa.id], quando: 'proximo' },
			dono
		);
		assert.equal(ag.status, 200, ag.txt);
		assert.equal(ag.json.criados.length, 1, ag.txt);
		const p = (
			await req(
				'GET',
				`/api/collections/posts/records/${ag.json.criados[0].id}?expand=link`,
				null,
				dono
			)
		).json;
		assert.equal(p.expand.link.destino, url);
		assert.match(p.texto, /89,90/);
		const c = await req('POST', `/api/app/posts/${p.id}/acao`, { acao: 'cancelar' }, dono);
		assert.equal(c.status, 200, c.txt);

		// modelo alterado: posts agendados com ele ganham o texto novo (editados à mão, não)
		const mod = await req(
			'POST',
			'/api/collections/modelos/records',
			{ nome: 'Teste fila', variacoes: ['Versão A: {titulo}\n{link}'] },
			dono
		);
		assert.equal(mod.status, 200, mod.txt);
		const ag2 = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ok.json.id, grupos: [grupoCasa.id], quando: 'proximo', modelo: mod.json.id },
			dono
		);
		assert.equal(ag2.json.criados.length, 1, ag2.txt);
		const pid = ag2.json.criados[0].id;
		const ler = async () =>
			(await req('GET', `/api/collections/posts/records/${pid}`, null, dono)).json;
		assert.match((await ler()).texto, /^Versão A: Fone/);
		const up = await req(
			'PATCH',
			`/api/collections/modelos/records/${mod.json.id}`,
			{ variacoes: ['Versão B: {produto} por {preço}\n{link}'] },
			dono
		);
		assert.equal(up.status, 200, up.txt);
		const depois = await ler();
		assert.match(depois.texto, /^Versão B: Fone de teste sem API por R\$ 89,90/);
		assert.ok(depois.texto.includes('/r/'), 'link continua');
		await req('POST', `/api/app/posts/${pid}/acao`, { acao: 'editar', texto: 'Texto meu' }, dono);
		await req(
			'PATCH',
			`/api/collections/modelos/records/${mod.json.id}`,
			{ variacoes: ['Versão C\n{link}'] },
			dono
		);
		assert.equal((await ler()).texto, 'Texto meu', 'editado à mão não muda');
		await req('POST', `/api/app/posts/${pid}/acao`, { acao: 'cancelar' }, dono);
		await req('DELETE', `/api/collections/modelos/records/${mod.json.id}`, null, dono);
	}
);

await passo(
	'categoria decide o canal: agendar sem escolher grupo vai para o canal da categoria',
	async () => {
		const of = (await req('GET', `/api/collections/ofertas/records/${ofertaId}`, null, dono)).json;
		const cat = (
			await req('GET', `/api/collections/categorias/records/${of.categoria}`, null, dono)
		).json;
		assert.equal(cat.nome, 'Tech');
		// categoria sem canal → erro claro
		const sem = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, forcar: true },
			dono
		);
		assert.equal(sem.status, 400);
		assert.match(sem.json.message, /não tem canal de destino/);
		const u = await req(
			'PATCH',
			`/api/collections/categorias/records/${cat.id}`,
			{ destinos: [canalId] },
			dono
		);
		assert.equal(u.status, 200, u.txt);
		const r = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, forcar: true, quando: '2099-01-01T12:00:00Z' },
			dono
		);
		assert.equal(r.status, 200, r.txt);
		assert.equal(r.json.criados.length, 1);
		assert.equal(r.json.criados[0].grupo, 'Achadinhos Oficial');
		const canc = await req(
			'POST',
			`/api/app/posts/${r.json.criados[0].id}/acao`,
			{ acao: 'cancelar', motivo: 'preço subiu' },
			dono
		);
		assert.equal(canc.status, 200, canc.txt);
		{
			// cancelamento fica registrado: quem, quando e por quê
			const pc = (
				await req(
					'GET',
					`/api/collections/posts/records/${r.json.criados[0].id}?expand=cancelado_por`,
					null,
					dono
				)
			).json;
			assert.equal(pc.status, 'cancelado');
			assert.equal(pc.motivo_cancelamento, 'preço subiu');
			assert.ok(pc.cancelado_em, 'sem data de cancelamento');
			assert.ok(pc.expand?.cancelado_por?.id, 'sem autor do cancelamento');
			// cancelado fora do app (superusuário direto na API): fica marcado e vai para o histórico
			const su = (
				await req('POST', '/api/collections/_superusers/auth-with-password', {
					identity: 'su@teste.com',
					password: 'senha-super-123'
				})
			).json.token;
			const r2 = await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: ofertaId, forcar: true, quando: '2099-01-02T12:00:00Z' },
				dono
			);
			const ext = await req(
				'PATCH',
				`/api/collections/posts/records/${r2.json.criados[0].id}`,
				{ status: 'cancelado' },
				su
			);
			assert.equal(ext.status, 200, ext.txt);
			assert.match(ext.json.motivo_cancelamento, /fora do app/);
			assert.ok(ext.json.cancelado_em);
			const aud = (
				await req(
					'GET',
					'/api/collections/auditoria/records?filter=' +
						encodeURIComponent(`acao="post.cancelado_externo" && alvo="${ext.json.id}"`),
					null,
					dono
				)
			).json;
			assert.equal(aud.totalItems, 1);
			const sit = await req('GET', '/api/app/fila/situacao', null, dono);
			assert.equal(sit.status, 200, sit.txt);
			assert.equal(typeof sit.json.atrasados, 'number');
		}
		// oferta sem categoria → pede para classificar; lote junta tudo e explica o que não deu
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		await req('PATCH', `/api/collections/ofertas/records/${panela.id}`, { categoria: '' }, dono);
		const lote = await req('POST', '/api/app/posts/agendar-lote', { ofertas: [panela.id] }, dono);
		assert.equal(lote.status, 200, lote.txt);
		assert.equal(lote.json.criados, 0);
		assert.match(lote.json.avisos[0], /sem categoria/);
		// a tela recebe cada oferta que ficou de fora, com o motivo
		assert.equal(lote.json.nao_agendadas.length, 1);
		assert.equal(lote.json.nao_agendadas[0].oferta, panela.id);
		assert.equal(lote.json.nao_agendadas[0].parcial, false);
		assert.match(lote.json.nao_agendadas[0].motivo, /sem categoria/);
		// seleção grande demais é recusada com explicação (antes cortava em 100 sem avisar)
		const grande = await req(
			'POST',
			'/api/app/posts/agendar-lote',
			{ ofertas: Array.from({ length: 301 }, () => panela.id) },
			dono
		);
		assert.equal(grande.status, 400);
		assert.match(grande.json.message, /no máximo 300/);
		// fica no histórico
		const h = (
			await req(
				'GET',
				'/api/collections/auditoria/records?sort=-created&filter=' +
					encodeURIComponent('acao="post.lote"'),
				null,
				dono
			)
		).json;
		assert.ok(h.items[0] && /sem post/.test(h.items[0].descricao), JSON.stringify(h.items[0]));
	}
);

await passo('analista só lê; editor sem permissão no grupo é barrado', async () => {
	for (const [email, role] of [
		['ana@teste.com', 'analista'],
		['edu@teste.com', 'editor']
	]) {
		const c = await req(
			'POST',
			'/api/collections/users/records',
			{
				email,
				emailVisibility: true,
				password: 'senha-123456',
				passwordConfirm: 'senha-123456',
				name: role,
				role,
				ativo: true
			},
			dono
		);
		assert.equal(c.status, 200, c.txt);
	}
	const ana = (
		await req('POST', '/api/collections/users/auth-with-password', {
			identity: 'ana@teste.com',
			password: 'senha-123456'
		})
	).json.token;
	assert.equal(
		(await req('POST', '/api/app/posts/agendar', { oferta: ofertaId, grupos: [grupoVip.id] }, ana))
			.status,
		403
	);
	assert.equal(
		(await req('PATCH', `/api/collections/ofertas/records/${ofertaId}`, { cupom: 'X' }, ana))
			.status,
		404
	);
	const umaCat = (await req('GET', '/api/collections/categorias/records?perPage=1', null, ana)).json
		.items[0];
	assert.equal(
		(await req('PATCH', `/api/collections/categorias/records/${umaCat.id}`, { destinos: [] }, ana))
			.status,
		404,
		'só o dono muda o destino'
	);
	const anaId = (
		await req(
			'GET',
			'/api/collections/users/records?filter=' + encodeURIComponent('email="ana@teste.com"'),
			null,
			dono
		)
	).json.items[0].id;
	assert.equal(
		(await req('PATCH', `/api/collections/users/records/${anaId}`, { role: 'dono' }, ana)).status,
		404,
		'não se promove sozinho'
	);
	const self = await req(
		'PATCH',
		`/api/collections/users/records/${anaId}`,
		{ name: 'Ana Paula' },
		ana
	);
	assert.equal(self.status, 200, 'edita o próprio nome: ' + self.txt);

	const eduRec = (
		await req(
			'GET',
			'/api/collections/users/records?filter=' + encodeURIComponent('email="edu@teste.com"'),
			null,
			dono
		)
	).json.items[0];
	await req(
		'PATCH',
		`/api/collections/grupos/records/${grupoCasa.id}`,
		{ editores: [anaId] },
		dono
	);
	const edu = (
		await req('POST', '/api/collections/users/auth-with-password', {
			identity: 'edu@teste.com',
			password: 'senha-123456'
		})
	).json.token;
	const r = await req(
		'POST',
		'/api/app/posts/agendar',
		{ oferta: ofertaId, grupos: [grupoCasa.id], forcar: true },
		edu
	);
	assert.equal(r.status, 200);
	assert.equal(r.json.criados.length, 0);
	assert.match(r.json.avisos[0], /permissão/);
	assert.ok(eduRec.id);
	// a própria pessoa troca a senha: precisa da atual
	const semAtual = await req(
		'PATCH',
		`/api/collections/users/records/${eduRec.id}`,
		{ password: 'minha-nova-123', passwordConfirm: 'minha-nova-123' },
		edu
	);
	assert.equal(semAtual.status, 400, 'sem a senha atual não troca');
	const errada = await req(
		'PATCH',
		`/api/collections/users/records/${eduRec.id}`,
		{ oldPassword: 'errada-000', password: 'minha-nova-123', passwordConfirm: 'minha-nova-123' },
		edu
	);
	assert.equal(errada.status, 400);
	assert.ok(errada.json.data.oldPassword, 'aponta a senha atual');
	const troca = await req(
		'PATCH',
		`/api/collections/users/records/${eduRec.id}`,
		{ oldPassword: 'senha-123456', password: 'minha-nova-123', passwordConfirm: 'minha-nova-123' },
		edu
	);
	assert.equal(troca.status, 200, troca.txt);
	assert.equal(
		(await req('POST', '/api/collections/users/auth-refresh', null, edu)).status,
		401,
		'o login antigo cai'
	);
	assert.equal(
		(
			await req('POST', '/api/collections/users/auth-with-password', {
				identity: 'edu@teste.com',
				password: 'minha-nova-123'
			})
		).status,
		200,
		'entra com a nova'
	);
	const aud = await req(
		'GET',
		'/api/collections/auditoria/records?filter=' + encodeURIComponent('acao="usuario.senha"'),
		null,
		dono
	);
	assert.equal(aud.json.totalItems, 1, 'fica no histórico');
	const outra = await req(
		'PATCH',
		`/api/collections/users/records/${anaId}`,
		{ oldPassword: 'minha-nova-123', password: 'x-12345678', passwordConfirm: 'x-12345678' },
		edu
	);
	assert.notEqual(outra.status, 200, 'não troca a senha de outra pessoa');
	const nova = await req(
		'PATCH',
		`/api/collections/users/records/${eduRec.id}`,
		{ password: 'outra-senha-123', passwordConfirm: 'outra-senha-123' },
		dono
	);
	assert.equal(nova.status, 200, 'dono redefine a senha sem a antiga: ' + nova.txt);
	// login por nome de usuário (além do e-mail)
	const un = await req(
		'PATCH',
		`/api/collections/users/records/${eduRec.id}`,
		{ username: 'edu.silva' },
		dono
	);
	assert.equal(un.status, 200, un.txt);
	assert.equal(
		(
			await req('POST', '/api/collections/users/auth-with-password', {
				identity: 'edu.silva',
				password: 'outra-senha-123'
			})
		).status,
		200,
		'entra pelo usuário'
	);
	assert.equal(
		(await req('PATCH', `/api/collections/users/records/${anaId}`, { username: 'edu.silva' }, dono))
			.status,
		400,
		'usuário não repete'
	);
	assert.equal(
		(await req('PATCH', `/api/collections/users/records/${anaId}`, { username: 'Ana Souza' }, dono))
			.status,
		400,
		'só minúsculas, sem espaço'
	);
	const desativa = await req(
		'PATCH',
		`/api/collections/users/records/${eduRec.id}`,
		{ ativo: false },
		dono
	);
	assert.equal(desativa.status, 200);
	const login = await req('POST', '/api/collections/users/auth-with-password', {
		identity: 'edu@teste.com',
		password: 'outra-senha-123'
	});
	assert.equal(login.status, 403, 'conta desativada não loga');
});

await passo('o último dono não pode ser rebaixado', async () => {
	const me = (await req('POST', '/api/collections/users/auth-refresh', null, dono)).json.record;
	// o dono gerencia contas, mas a PRÓPRIA senha também pede a atual
	for (const corpo of [{}, { oldPassword: 'errada-000' }]) {
		const t = await req(
			'PATCH',
			`/api/collections/users/records/${me.id}`,
			{ ...corpo, password: 'dono-nova-123', passwordConfirm: 'dono-nova-123' },
			dono
		);
		assert.equal(t.status, 400, 'dono sem a senha atual: ' + t.txt);
		assert.ok(t.json.data.oldPassword);
	}
	const r = await req('PATCH', `/api/collections/users/records/${me.id}`, { role: 'editor' }, dono);
	assert.equal(r.status, 400);
});

await passo(
	'cron de despacho envia no canal e nos grupos pelo WAHA (aguarda até 80 s)',
	async () => {
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ falharEnvio: 0 })
		});
		for (let i = 0; i < 80 && estado.enviados.length < 3; i++)
			await new Promise((r) => setTimeout(r, 1000));
		assert.equal(estado.enviados.length, 3, 'os três posts saíram');
		assert.ok(
			estado.enviados.some((m) => m.chatId === '120363888888888888@newsletter'),
			'postou no canal'
		);
		assert.ok(!estado.digitandoEmCanal, 'canal não recebe "digitando"');
		assert.equal(estado.enviados[0].linkPreview, true);
		assert.ok(estado.enviados.some((m) => m.chatId === '120363000000000001@g.us'));
		const p = (await req('GET', `/api/collections/posts/records/${postId}`, null, dono)).json;
		assert.equal(p.status, 'enviado');
		assert.ok(p.waha_msg_id);
	}
);

await passo(
	'WAHA demora com a foto grande (sai, mas responde erro): não manda de novo como texto (aguarda até 80 s)',
	async () => {
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ envio_formato: 'link_grande' },
			dono
		);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ previaSaiComErro: 1 })
		});
		const antes = estado.enviados.length;
		const r = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, grupos: [grupoVip.id], quando: 'agora', forcar: true },
			dono
		);
		assert.equal(r.status, 200, r.txt);
		assert.equal(r.json.criados.length, 1, r.txt);
		const id = r.json.criados[0].id;
		let p;
		for (let i = 0; i < 80; i++) {
			p = (await req('GET', `/api/collections/posts/records/${id}`, null, dono)).json;
			if (p.status !== 'agendado' && p.status !== 'enviando') break;
			await new Promise((ok) => setTimeout(ok, 1000));
		}
		assert.equal(p.status, 'enviado', JSON.stringify(p));
		assert.equal(estado.enviados.length - antes, 1, 'uma mensagem só (a com a prévia grande)');
		assert.ok(estado.enviados.at(-1).previa, 'a que ficou é a da prévia grande');
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ envio_formato: 'previa' },
			dono
		);
	}
);

await passo('produto sem desconto: "Por {preco} ({desconto} OFF)" mostra o preço', async () => {
	const antes = (await req('GET', `/api/collections/ofertas/records/${ofertaId}`, null, dono)).json;
	const m = await req(
		'POST',
		'/api/collections/modelos/records',
		{
			nome: 'Modelo do cliente',
			variacoes: [
				'🔥 *{titulo}*\n\n~De {preco_de}~\n💰 *Por {preco}* ({desconto} OFF)\n\n🛒 Compre aqui: {link}'
			]
		},
		dono
	);
	assert.equal(m.status, 200, m.txt);
	await req(
		'PATCH',
		`/api/collections/ofertas/records/${ofertaId}`,
		{ preco_de: 0, desconto: 0 },
		dono
	);
	try {
		const r = await req(
			'POST',
			'/api/app/posts/previa',
			{ oferta: ofertaId, modelo: m.json.id },
			dono
		);
		assert.equal(r.status, 200, r.txt);
		assert.match(r.json.texto, /💰 \*Por R\$ [\d.,]+\*\n/, r.json.texto);
		assert.doesNotMatch(r.json.texto, /OFF|~De/);
	} finally {
		await req(
			'PATCH',
			`/api/collections/ofertas/records/${ofertaId}`,
			{ preco_de: antes.preco_de, desconto: antes.desconto },
			dono
		);
		await req('DELETE', `/api/collections/modelos/records/${m.json.id}`, null, dono);
	}
});

await passo(
	'sem repetição: agendamento duplo vira um post, oferta recém-enviada não sai de novo, "Reenviar" sai (aguarda até 3 min)',
	async () => {
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		// oferta sem envio recente no canal (a panela fica livre no VIP para o modo automático)
		const ofs = (await req('GET', '/api/collections/ofertas/records?perPage=200', null, dono)).json
			.items;
		let of, grupo;
		for (const g of [grupoVip, grupoCasa]) {
			const usados = (
				await req(
					'GET',
					`/api/collections/posts/records?perPage=500&filter=grupo='${g.id}'`,
					null,
					dono
				)
			).json.items
				.filter(
					(x) =>
						x.status === 'agendado' ||
						x.status === 'enviando' ||
						(x.status === 'enviado' && Date.now() - Date.parse(x.enviado_em) < 40 * 60000)
				)
				.map((x) => x.oferta);
			of = ofs.find(
				(o) =>
					!usados.includes(o.id) &&
					o.status !== 'descartada' &&
					o.link_produto &&
					(g !== grupoVip || !/panela/i.test(o.titulo))
			);
			if (of) {
				grupo = g;
				break;
			}
		}
		assert.ok(
			of,
			'oferta livre para o teste: ' + JSON.stringify(ofs.map((o) => [o.titulo, o.status]))
		);
		// 1. dois pedidos ao mesmo tempo (toque duplo): um post só
		const pedido = () =>
			req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: of.id, grupos: [grupo.id], quando: '2099-03-01T12:00:00Z' },
				dono
			);
		const [a, b] = await Promise.all([pedido(), pedido()]);
		assert.equal(a.status, 200, a.txt);
		assert.equal(b.status, 200, b.txt);
		const lista = (
			await req(
				'GET',
				`/api/collections/posts/records?filter=oferta='${of.id}'%26%26grupo='${grupo.id}'%26%26status='agendado'`,
				null,
				dono
			)
		).json.items;
		assert.equal(lista.length, 1, 'toque duplo não cria dois posts');
		await req('POST', `/api/app/posts/${lista[0].id}/acao`, { acao: 'cancelar' }, dono);
		// 2. sem a trava de 24 h, dois posts da mesma oferta no mesmo canal: só o primeiro sai
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ duplicata_horas: 0 },
			dono
		);
		try {
			const p1 = await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: of.id, grupos: [grupo.id], quando: 'agora' },
				dono
			);
			const p2 = await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: of.id, grupos: [grupo.id], quando: 'agora' },
				dono
			);
			assert.equal(p1.json.criados.length, 1, p1.txt);
			assert.equal(p2.json.criados.length, 1, p2.txt);
			const ids = [p1.json.criados[0].id, p2.json.criados[0].id];
			const antes = estado.enviados.length;
			let ps = [];
			for (let i = 0; i < 150; i++) {
				ps = await Promise.all(
					ids.map(
						async (id) =>
							(await req('GET', `/api/collections/posts/records/${id}`, null, dono)).json
					)
				);
				if (ps.every((x) => x.status === 'enviado' || x.status === 'erro')) break;
				await new Promise((ok) => setTimeout(ok, 1000));
			}
			assert.deepEqual(
				ps.map((x) => x.status).sort(),
				['enviado', 'erro'],
				JSON.stringify(ps.map((x) => [x.status, x.erro]))
			);
			assert.match(ps.find((x) => x.status === 'erro').erro, /acabou de sair neste canal/);
			assert.equal(estado.enviados.length - antes, 1, 'uma mensagem só');
			// 3. "Reenviar" é pedido de propósito: sai mesmo tendo acabado de sair
			const enviado = ps.find((x) => x.status === 'enviado');
			const re = await req('POST', `/api/app/posts/${enviado.id}/acao`, { acao: 'reenviar' }, dono);
			assert.equal(re.status, 200, re.txt);
			let r3;
			for (let i = 0; i < 90; i++) {
				r3 = (await req('GET', `/api/collections/posts/records/${re.json.id}`, null, dono)).json;
				if (r3.status !== 'agendado' && r3.status !== 'enviando') break;
				await new Promise((ok) => setTimeout(ok, 1000));
			}
			assert.equal(r3.status, 'enviado', JSON.stringify([r3.status, r3.erro]));
			assert.equal(estado.enviados.length - antes, 2);
		} finally {
			await req(
				'PATCH',
				`/api/collections/configuracoes/records/${cfg.id}`,
				{ duplicata_horas: cfg.duplicata_horas },
				dono
			);
		}
	}
);

await passo(
	'{loja_oficial}: "Loja oficial" só quando a loja é oficial; senão a linha some',
	async () => {
		const m = await req(
			'POST',
			'/api/collections/modelos/records',
			{ nome: 'Modelo oficial', variacoes: ['*{titulo}*\n✅ {loja_oficial}\n💰 {preco}\n{link}'] },
			dono
		);
		assert.equal(m.status, 200, m.txt);
		const antes = (await req('GET', `/api/collections/ofertas/records/${ofertaId}`, null, dono))
			.json;
		try {
			const previa = async () =>
				(await req('POST', '/api/app/posts/previa', { oferta: ofertaId, modelo: m.json.id }, dono))
					.json.texto;
			for (const oficial of [true, false]) {
				const u = await req(
					'PATCH',
					`/api/collections/ofertas/records/${ofertaId}`,
					{ loja_oficial: oficial },
					dono
				);
				assert.equal(u.status, 200, u.txt);
				const t = await previa();
				if (oficial) assert.match(t, /✅ Loja oficial\n/, t);
				else assert.doesNotMatch(t, /✅|Loja oficial/, t);
			}
		} finally {
			await req(
				'PATCH',
				`/api/collections/ofertas/records/${ofertaId}`,
				{ loja_oficial: antes.loja_oficial },
				dono
			);
			await req('DELETE', `/api/collections/modelos/records/${m.json.id}`, null, dono);
		}
	}
);

await passo('"{preco} à vista" no modelo não chama o preço do cartão de à vista', async () => {
	const m = await req(
		'POST',
		'/api/collections/modelos/records',
		{
			nome: 'Modelo à vista',
			variacoes: ['✨ *{titulo}*\n💰 *Saindo por apenas {preco} à vista*\n{link}']
		},
		dono
	);
	assert.equal(m.status, 200, m.txt);
	try {
		const r = await req(
			'POST',
			'/api/app/posts/previa',
			{ oferta: ofertaId, modelo: m.json.id },
			dono
		);
		assert.equal(r.status, 200, r.txt);
		assert.doesNotMatch(r.json.texto, /à vista/, r.json.texto);
		assert.match(
			r.json.texto,
			/Saindo por apenas (R\$ [\d.,]+ no Pix|R\$ [\d.,]+)\*/,
			r.json.texto
		);
	} finally {
		await req('DELETE', `/api/collections/modelos/records/${m.json.id}`, null, dono);
	}
});

await passo(
	'robô de prévia recebe título/foto e não conta clique; pessoa é redirecionada e conta',
	async () => {
		const bot = await req('GET', `/r/${codigo}`, null, null, {
			headers: { 'User-Agent': 'WhatsApp/2.23.20.0 A' }
		});
		assert.equal(bot.status, 200);
		assert.match(bot.txt, /og:title" content="Fone Bluetooth TWS com Case"/);
		assert.match(bot.txt, /og:image/);
		const pessoa = await req('GET', `/r/${codigo}`, null, null, {
			headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Mobile' }
		});
		assert.equal(pessoa.status, 302);
		assert.match(pessoa.headers.get('location'), /^https:\/\/s\.shopee\.com\.br\/afg/);
		const resumo = await req('GET', '/api/app/resumo?dias=7', null, dono);
		assert.equal(resumo.status, 200, resumo.txt);
		assert.equal(resumo.json.cliques_periodo, 1);
		assert.equal(resumo.json.top_ofertas[0].total, 1);
		assert.equal((await req('GET', '/r/naoexiste')).status, 404);
	}
);

await passo('post guarda o link de afiliado (para mostrar e copiar na Programação)', async () => {
	const p = (await req('GET', `/api/collections/posts/records/${postId}?expand=link`, null, dono))
		.json;
	assert.match(p.expand.link.destino, /^https:\/\/s\.shopee\.com\.br\/afg/);
	assert.ok(p.texto.includes(`/r/${p.expand.link.codigo}`));
});

await passo('histórico de preço: queda e menor preço em 30 dias', async () => {
	await fetch('http://127.0.0.1:8787/_controle', {
		method: 'POST',
		body: JSON.stringify({ precoFone: '49.9' })
	});
	assert.equal((await req('POST', `/api/app/ofertas/${ofertaId}/atualizar`, {}, dono)).status, 200);
	const o = (await req('GET', `/api/collections/ofertas/records/${ofertaId}`, null, dono)).json;
	assert.equal(o.preco, 49.9);
	assert.equal(o.preco_anterior, 59.9);
	assert.equal(o.queda_pct, 16.7);
	assert.equal(o.menor_preco_30d, 49.9);
	const h = (
		await req(
			'GET',
			`/api/collections/precos/records?filter=${encodeURIComponent(`oferta="${ofertaId}"`)}`,
			null,
			dono
		)
	).json;
	assert.equal(h.totalItems, 2);
	await fetch('http://127.0.0.1:8787/_controle', {
		method: 'POST',
		body: JSON.stringify({ precoFone: '59.9' })
	});
});

await passo(
	'modo automático: oferta classificada entra sozinha na fila do canal da categoria',
	async () => {
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ auto_ativo: true, auto_desconto_min: 5, busca_desconto_min: 0, busca_palavras: '' },
			dono
		);
		const lar = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Lar"'),
				null,
				dono
			)
		).json.items[0];
		await req(
			'PATCH',
			`/api/collections/categorias/records/${lar.id}`,
			{ destinos: [grupoVip.id] },
			dono
		);
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		await req(
			'PATCH',
			`/api/collections/ofertas/records/${panela.id}`,
			{ categoria: lar.id },
			dono
		);
		const r = await req('POST', '/api/app/busca-automatica/rodar', {}, dono);
		assert.equal(r.status, 200, r.txt);
		assert.equal(
			r.json.agendados,
			1,
			'panela vai para o canal da Lar; o fone já saiu no canal da Tech hoje (trava)'
		);
		const auto = (
			await req(
				'GET',
				'/api/collections/posts/records?filter=' +
					encodeURIComponent(`oferta="${panela.id}" && criado_por=""`),
				null,
				dono
			)
		).json.items[0];
		assert.equal(auto.grupo, grupoVip.id);
		assert.equal(auto.criado_por, '');
		await req('POST', `/api/app/posts/${auto.id}/acao`, { acao: 'cancelar' }, dono);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ auto_ativo: false },
			dono
		);
	}
);

await passo(
	'compras fechadas: relatório de conversões por canal (Sub ID) + aviso ntfy',
	async () => {
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ntfy_ativo: true, ntfy_url: 'http://127.0.0.1:8787/ntfy', ntfy_topico: 'ofertas-teste' },
			dono
		);
		await req('POST', '/api/app/segredos', { ntfy_token: 'tk_123' }, dono);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ subIdVenda: 'g' + canalId, ntfy: [] })
		});
		const r = await req('POST', '/api/app/vendas/sincronizar', { dias: 30 }, dono);
		assert.equal(r.status, 200, r.txt);
		assert.equal(r.json.novas, 2);
		const vs = (await req('GET', '/api/collections/vendas/records?sort=pedido_id', null, dono)).json
			.items;
		assert.equal(vs[0].grupo, canalId, 'venda ligada ao canal pelo Sub ID');
		assert.equal(vs[0].oferta, ofertaId, 'e à oferta pelo item');
		assert.equal(vs[0].comissao, 4.79);
		assert.equal(vs[1].cancelada, true);
		const de2 = await req('POST', '/api/app/vendas/sincronizar', { dias: 30 }, dono);
		assert.equal(de2.json.novas, 0, 'sincronizar de novo não duplica');
		const rr = await req('GET', '/api/app/resumo?dias=30', null, dono);
		assert.equal(rr.status, 200, rr.txt);
		const resumo = rr.json;
		assert.equal(resumo.vendas.qtd, 1);
		assert.equal(resumo.vendas.comissao, 4.79);
		assert.equal(resumo.por_grupo.find((g) => g.id === canalId).comissao, 4.79);
		// pendente x confirmada: o pedido só conta como confirmado quando a Shopee conclui
		assert.deepEqual(
			[resumo.vendas.confirmadas, resumo.vendas.pendentes, resumo.vendas.comissao_pendente],
			[0, 1, 4.79]
		);
		assert.deepEqual([resumo.vendas.canceladas, resumo.vendas.comissao_cancelada], [1, 14.95]);
		assert.equal(resumo.lista_vendas.length, 2, 'lista mostra também a cancelada');
		const ped1 = resumo.lista_vendas.find((v) => v.pedido_id === 'PED1');
		assert.equal(ped1.status, 'PENDING');
		assert.equal(
			ped1.canal,
			(await req('GET', `/api/collections/grupos/records/${canalId}`, null, dono)).json.nome
		);
		assert.equal(resumo.lista_vendas.find((v) => v.pedido_id === 'PED2').cancelada, true);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ vendaConcluida: true })
		});
		await req('POST', '/api/app/vendas/sincronizar', { dias: 30 }, dono);
		const v2 = (await req('GET', '/api/app/resumo?dias=30', null, dono)).json.vendas;
		assert.deepEqual(
			[v2.confirmadas, v2.comissao_confirmada, v2.pendentes, v2.comissao_pendente],
			[1, 4.79, 0, 0],
			'ao sincronizar de novo o status é atualizado'
		);
		const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.equal(est.ntfy.length, 1);
		assert.match(est.ntfy[0].title, /venda/);
		assert.equal(est.ntfy[0].topic, 'ofertas-teste');
		assert.equal(est.ntfy[0].auth, 'Bearer tk_123');
		assert.equal((await req('POST', '/api/app/ntfy/testar', {}, dono)).status, 200);
		const est2 = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.match(est2.ntfy[1].title, /Teste de aviso/);
	}
);

await passo('filtros de qualidade: palavras bloqueadas e nota (score) das ofertas', async () => {
	const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
		.items[0];
	assert.match(cfg.bloqueio_palavras, /réplica/);
	await req(
		'PATCH',
		`/api/collections/configuracoes/records/${cfg.id}`,
		{ bloqueio_palavras: 'pressão' },
		dono
	);
	const r = await req('POST', '/api/app/ofertas/buscar', { palavra: 'x', desconto_min: 0 }, dono);
	assert.equal(r.json.ignoradas, 1, 'panela de pressão barrada pela palavra');
	await req(
		'PATCH',
		`/api/collections/configuracoes/records/${cfg.id}`,
		{ bloqueio_palavras: '' },
		dono
	);
	const o = (await req('GET', `/api/collections/ofertas/records/${ofertaId}`, null, dono)).json;
	assert.ok(o.score > 30 && o.score <= 100, 'nota calculada: ' + o.score);
});

await passo(
	'conferência antes de enviar: preço caiu → texto atualizado; subiu demais → não envia',
	async () => {
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		await ctl({ precoFone: '59.9', precoPanela: '299' });
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		for (const id of [ofertaId, panela.id])
			await req('POST', `/api/app/ofertas/${id}/atualizar`, {}, dono);
		const a = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, grupos: [grupoCasa.id], quando: 'agora', forcar: true },
			dono
		);
		const b = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: panela.id, grupos: [grupoCasa.id], quando: 'agora', forcar: true },
			dono
		);
		const ids = [a.json.criados[0].id, b.json.criados[0].id];
		await ctl({ precoFone: '55.9', precoPanela: '349' });
		let posts = [];
		for (let i = 0; i < 100; i++) {
			posts = await Promise.all(
				ids.map(
					async (id) => (await req('GET', `/api/collections/posts/records/${id}`, null, dono)).json
				)
			);
			if (posts.every((p) => p.status === 'enviado' || p.status === 'erro')) break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		assert.equal(posts[0].status, 'enviado', posts[0].erro);
		assert.match(posts[0].texto, /R\$ 55,90/, 'remontado com o preço novo');
		assert.equal(posts[1].status, 'erro');
		assert.match(posts[1].erro, /subiu de R\$ 299,00 para R\$ 349,00/);
		const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.match(est.enviados[est.enviados.length - 1].text, /R\$ 55,90/);
		// "Enviar agora" no barrado: aceita o preço atual, remonta o texto e sai (não é barrado de novo)
		const ag = await req('POST', `/api/app/posts/${ids[1]}/acao`, { acao: 'agora' }, dono);
		assert.equal(ag.status, 200, ag.txt);
		assert.equal(ag.json.preco_aceito, 349);
		assert.equal(ag.json.texto_atualizado, true);
		let pb;
		for (let i = 0; i < 100; i++) {
			pb = (await req('GET', `/api/collections/posts/records/${ids[1]}`, null, dono)).json;
			if (pb.status === 'enviado' || pb.status === 'erro') break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		assert.equal(pb.status, 'enviado', pb.erro);
		assert.match(pb.texto, /R\$ 349,00/, 'texto com o preço atual');
		assert.doesNotMatch(pb.texto, /R\$ 299,00/);
		await ctl({ precoFone: '59.9', precoPanela: '299' });
	}
);

await passo(
	'proteção do número: limite diário remarca para amanhã; número reserva assume se o principal cair',
	async () => {
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		const hoje = new Date();
		hoje.setHours(0, 0, 0, 0);
		const jaHoje = (
			await req(
				'GET',
				'/api/collections/posts/records?perPage=1&filter=' +
					encodeURIComponent(
						`status="enviado" && enviado_em >= "${hoje.toISOString().replace('T', ' ')}"`
					),
				null,
				dono
			)
		).json.totalItems;
		// pausa o envio, agenda os dois e só então baixa o limite: simula a fila já existente
		// estourando na hora do envio (o agendamento novo pergunta antes — testado abaixo)
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ envio_max_dia: 0, aquecimento_ativo: false, envio_pausado: true },
			dono
		);
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		for (const id of [ofertaId, panela.id])
			await req('POST', `/api/app/ofertas/${id}/atualizar`, {}, dono);
		const a = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, grupos: [grupoVip.id], quando: 'agora', forcar: true },
			dono
		);
		const b = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: panela.id, grupos: [canalId], quando: 'agora', forcar: true },
			dono
		);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ envio_max_dia: jaHoje + 1, envio_pausado: false },
			dono
		);
		const ids = [a.json.criados[0].id, b.json.criados[0].id];
		let ps = [];
		for (let i = 0; i < 100; i++) {
			ps = await Promise.all(
				ids.map(
					async (id) => (await req('GET', `/api/collections/posts/records/${id}`, null, dono)).json
				)
			);
			if (ps.some((p) => p.status === 'enviado') && ps.some((p) => /Limite/.test(p.erro || '')))
				break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		const enviado = ps.find((p) => p.status === 'enviado');
		const adiado = ps.find((p) => p.status === 'agendado');
		assert.ok(enviado, 'um saiu');
		assert.ok(
			adiado && /Limite de \d+ posts\/dia/.test(adiado.erro),
			'o outro foi remarcado: ' + JSON.stringify(ps.map((p) => [p.status, p.erro]))
		);
		assert.ok(new Date(adiado.agendado_para.replace(' ', 'T')) > new Date(), 'para amanhã');
		// linha do tempo mostra a remarcação com o motivo
		assert.ok(
			adiado.eventos.some((ev) => ev.horario_antes && /Limite/.test(ev.nota || '')),
			'evento de remarcação: ' + JSON.stringify(adiado.eventos)
		);
		assert.ok(
			enviado.eventos.some((ev) => ev.para === 'enviado'),
			'evento de envio'
		);
		// aviso no ntfy (uma vez por dia) e faixa na Programação
		const estLim = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.ok(
			estLim.ntfy.some((n) => /Limite diário/.test(n.title)),
			'aviso de limite no ntfy: ' + JSON.stringify(estLim.ntfy.map((n) => n.title))
		);
		const sit = (await req('GET', '/api/app/fila/situacao', null, dono)).json;
		assert.equal(sit.causa, 'limite', JSON.stringify(sit));
		assert.ok(sit.remarcados >= 1);
		// número trocado no meio do dia: o que o número anterior enviou não conta para o novo
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{
				aquecimento_ativo: true,
				aquecimento_inicio: new Date().toISOString().replace('T', ' '),
				aquecimento_inicial: 50,
				envio_max_dia: 80
			},
			dono
		);
		const sitNovo = (await req('GET', '/api/app/fila/situacao', null, dono)).json;
		assert.equal(sitNovo.enviados_hoje, 0, JSON.stringify(sitNovo));
		assert.equal(sitNovo.limite, 50);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ aquecimento_ativo: false, envio_max_dia: jaHoje + 1 },
			dono
		);
		await req('POST', `/api/app/posts/${adiado.id}/acao`, { acao: 'cancelar' }, dono);
		// agendar com o dia cheio: nada é gravado e a tela pergunta (próximo vago ou manter)
		const pergunta = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: panela.id, grupos: [grupoCasa.id], quando: 'proximo', forcar: true },
			dono
		);
		assert.equal(pergunta.status, 200, pergunta.txt);
		const amanha0 = new Date();
		amanha0.setHours(24, 0, 0, 0);
		// tarde da noite o próximo horário livre já é amanhã (fora do limite de hoje): grava direto
		const jaAmanha =
			pergunta.json.criados.length === 1 &&
			new Date(pergunta.json.criados[0].agendado_para.replace(' ', 'T')) >= amanha0;
		// post agendado para amanhã (usado mais abaixo)
		let postAmanha = jaAmanha ? pergunta.json.criados[0] : null;
		if (!jaAmanha) {
			assert.equal(pergunta.json.criados.length, 0, 'não grava antes de decidir');
			assert.equal(pergunta.json.confirmar_limite.total, 1, JSON.stringify(pergunta.json));
			assert.ok(
				new Date(pergunta.json.confirmar_limite.itens[0].sugestao.replace(' ', 'T')) >= amanha0,
				'sugere outro dia'
			);
			// "remarcar para o próximo vago"
			const cheio = await req(
				'POST',
				'/api/app/posts/agendar',
				{
					oferta: panela.id,
					grupos: [grupoCasa.id],
					quando: 'proximo',
					forcar: true,
					limite: 'ajustar'
				},
				dono
			);
			assert.equal(cheio.status, 200, cheio.txt);
			assert.ok(
				new Date(cheio.json.criados[0].agendado_para.replace(' ', 'T')) >= amanha0,
				'foi para outro dia: ' + cheio.json.criados[0].agendado_para
			);
			postAmanha = cheio.json.criados[0];
			// lote também pergunta antes
			const loteCheio = await req(
				'POST',
				'/api/app/posts/agendar-lote',
				{ ofertas: [ofertaId], forcar: true },
				dono
			);
			assert.ok(
				loteCheio.json.confirmar_limite && loteCheio.json.criados === 0,
				JSON.stringify(loteCheio.json)
			);
		}
		// "manter o horário": grava com ignorar_limite e o despacho não remarca
		const agoraCheio = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, grupos: [grupoCasa.id], quando: 'agora', forcar: true },
			dono
		);
		assert.ok(agoraCheio.json.confirmar_limite?.fixo, JSON.stringify(agoraCheio.json));
		const furar = await req(
			'POST',
			'/api/app/posts/agendar',
			{
				oferta: ofertaId,
				grupos: [grupoCasa.id],
				quando: 'agora',
				forcar: true,
				limite: 'ignorar'
			},
			dono
		);
		let pFurou = null;
		for (let i = 0; i < 100; i++) {
			pFurou = (
				await req('GET', `/api/collections/posts/records/${furar.json.criados[0].id}`, null, dono)
			).json;
			if (pFurou.status === 'enviado' || pFurou.status === 'erro') break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		assert.equal(
			pFurou.status,
			'enviado',
			'saiu mesmo com o limite cheio: ' + JSON.stringify([pFurou.status, pFurou.erro])
		);
		// "enviar agora" de um post da fila também pergunta
		const agoraAcao = await req(
			'POST',
			`/api/app/posts/${postAmanha.id}/acao`,
			{ acao: 'agora' },
			dono
		);
		assert.ok(agoraAcao.json.confirmar_limite, JSON.stringify(agoraAcao.json));
		// reorganizar: com o dia cheio nada de hoje precisa mudar (já foi pedido o próximo vago)
		const reo = await req('POST', '/api/app/fila/reorganizar', {}, dono);
		assert.equal(reo.status, 200, reo.txt);
		const pAgora = postAmanha;
		await req('POST', `/api/app/posts/${pAgora.id}/acao`, { acao: 'cancelar' }, dono);

		// número reserva
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ envio_max_dia: 0 },
			dono
		);
		assert.equal(
			(await req('POST', '/api/app/whatsapp/reserva', { ligar: true }, dono)).status,
			200
		);
		await ctl({ sessao: 'STOPPED', sessaoReserva: 'WORKING' });
		const st = await req('GET', '/api/app/whatsapp/status?reserva=1', null, dono);
		assert.equal(st.json.status, 'WORKING');
		const c = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, grupos: [grupoCasa.id], quando: 'agora', forcar: true },
			dono
		);
		let p = null;
		for (let i = 0; i < 100; i++) {
			p = (await req('GET', `/api/collections/posts/records/${c.json.criados[0].id}`, null, dono))
				.json;
			if (p.status === 'enviado' || p.status === 'erro') break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		assert.equal(p.status, 'enviado', p.erro);
		assert.equal(p.sessao, 'reserva');
		const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.equal(est.enviados[est.enviados.length - 1].session, 'reserva');
		await ctl({ sessao: 'WORKING', sessaoReserva: 'STOPPED' });
		await req('POST', '/api/app/whatsapp/reserva', { ligar: false }, dono);
	}
);

await passo(
	'horários de pico: um post por horário fixo; desempenho por modelo e por hora',
	async () => {
		await req(
			'PATCH',
			`/api/collections/grupos/records/${grupoVip.id}`,
			{ horarios: '12:00, 08:00' },
			dono
		);
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		const h = [];
		for (const id of [ofertaId, panela.id]) {
			const r = await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: id, grupos: [grupoVip.id], forcar: true },
				dono
			);
			const quando = new Date(r.json.criados[0].agendado_para.replace(' ', 'T'));
			// horário de Brasília (UTC−3)
			h.push(
				`${(quando.getUTCHours() + 21) % 24}:${String(quando.getUTCMinutes()).padStart(2, '0')}`
			);
			await req('POST', `/api/app/posts/${r.json.criados[0].id}/acao`, { acao: 'cancelar' }, dono);
		}
		assert.ok(
			h.every((x) => x === '8:00' || x === '12:00'),
			'só nos horários: ' + h
		);
		await req('PATCH', `/api/collections/grupos/records/${grupoVip.id}`, { horarios: '' }, dono);
		const d = await req('GET', '/api/app/desempenho?dias=30', null, dono);
		assert.equal(d.status, 200, d.txt);
		assert.equal(d.json.por_hora.length, 24);
		assert.ok(d.json.modelos.length > 0 && d.json.modelos.every((m) => m.posts > 0));
		assert.ok(
			d.json.modelos.some((m) => m.cliques > 0),
			'o clique do teste foi atribuído a um modelo'
		);
	}
);

await passo(
	'marca e vitrine pública: dados sem login, ofertas com link curto próprio e convites dos canais',
	async () => {
		const pub = await req('GET', '/api/app/publico');
		assert.equal(pub.status, 200);
		assert.equal(pub.json.vitrine, false);
		assert.equal((await req('GET', '/api/app/vitrine')).status, 404, 'desligada não aparece');
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		assert.equal(
			(
				await req(
					'PATCH',
					`/api/collections/configuracoes/records/${cfg.id}`,
					{ vitrine_ativa: true, cor_marca: '#ff5722', vitrine_titulo: 'Achados' },
					dono
				)
			).status,
			200
		);
		assert.equal(
			(
				await req(
					'PATCH',
					`/api/collections/configuracoes/records/${cfg.id}`,
					{ cor_marca: 'vermelho' },
					dono
				)
			).status,
			400,
			'cor inválida recusada'
		);
		const v = await req('GET', '/api/app/vitrine');
		assert.equal(v.status, 200, v.txt);
		assert.equal(v.json.titulo, 'Achados');
		assert.equal(v.json.cor, '#ff5722');
		assert.ok(v.json.ofertas.length >= 1);
		assert.match(v.json.ofertas[0].url, /^https:\/\/ofertas\.exemplo\.com\.br\/r\//);
		assert.ok(
			v.json.canais.some((c) => c.convite === 'https://whatsapp.com/channel/0029VaPromo123'),
			'convite guardado ao adicionar o canal'
		);
		const cod = /\/r\/(\w+)/.exec(v.json.ofertas[0].url)[1];
		const lk = (
			await req(
				'GET',
				`/api/collections/links/records?filter=${encodeURIComponent(`codigo="${cod}"`)}`,
				null,
				dono
			)
		).json.items[0];
		assert.equal(lk.grupo, '', 'link próprio da vitrine (Sub ID avulso)');
		assert.match(lk.destino, /afavulso/);
		// recarregar a vitrine não cria outro link para a mesma oferta
		const nLinks = async () =>
			(
				await req(
					'GET',
					'/api/collections/links/records?perPage=1&filter=' + encodeURIComponent('grupo=""'),
					null,
					dono
				)
			).json.totalItems;
		const n1 = await nLinks();
		await req('GET', '/api/app/vitrine');
		await req('GET', '/api/app/vitrine');
		assert.equal(await nLinks(), n1, 'reaproveita o link da vitrine');

		// busca pública nas lojas cadastradas
		assert.deepEqual(v.json.lojas, ['shopee']);
		assert.equal((await req('GET', '/api/app/vitrine/buscar?q=a')).status, 400, 'termo curto');
		const b = await req('GET', '/api/app/vitrine/buscar?q=panela');
		assert.equal(b.status, 200, b.txt);
		assert.ok(b.json.itens.length >= 2);
		assert.ok(
			b.json.itens.every((i, k, l) => k === 0 || l[k - 1].preco <= i.preco),
			'menor preço primeiro'
		);
		assert.ok(!JSON.stringify(b.json).includes('comissao'), 'não expõe comissão');
		assert.equal(b.json.melhor, b.json.itens[0].chave);
		const fone = b.json.itens.find((i) => i.item_id === '22334455667');
		assert.equal(fone.selecionada, true, 'oferta do painel vem marcada');
		// detalhe: oferta do painel tem histórico e link rastreado; as outras, o redirecionamento da vitrine
		const d1 = await req(
			'GET',
			`/api/app/vitrine/produto?p=shopee&i=${fone.item_id}&s=${fone.shop_id}`
		);
		assert.equal(d1.status, 200, d1.txt);
		assert.ok(Array.isArray(d1.json.historico) && d1.json.historico.length >= 1);
		assert.match(d1.json.url, /\/r\//);
		assert.equal((await req('GET', '/api/app/vitrine/produto?p=amazon&i=1&s=2')).status, 400);
		// "ir à loja": link de afiliado com Sub ID "vitrine", sem redirecionamento aberto
		const ir = await req('GET', '/api/app/vitrine/ir?p=shopee&i=99887766554&s=333444');
		assert.equal(ir.status, 302, ir.txt);
		assert.match(
			ir.headers.get('location'),
			/^https:\/\/ofertas\.exemplo\.com\.br\/r\//,
			'oferta do painel: link rastreado'
		);
		assert.equal((await req('GET', '/api/app/vitrine/ir?p=shopee&i=../x&s=1')).status, 400);
	}
);

await passo(
	'fontes: lê o canal de outro afiliado, cria a oferta com o link próprio e aproveita o cupom',
	async () => {
		const seg = await req('GET', '/api/app/fontes/seguidos', null, dono);
		assert.equal(seg.status, 200, seg.txt);
		assert.deepEqual(
			seg.json.map((c) => c.chat_id),
			['x@newsletter'],
			'só canais que a conta segue (não os próprios)'
		);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/fontes',
					{ chat_id: canalId ? '120363888888888888@newsletter' : '' },
					dono
				)
			).status,
			400,
			'destino não vira fonte'
		);
		const lar = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Lar"'),
				null,
				dono
			)
		).json.items[0];
		const f = await req(
			'POST',
			'/api/app/fontes',
			{ chat_id: 'x@newsletter', nome: 'Canal de outro', categoria: lar.id },
			dono
		);
		assert.equal(f.status, 200, f.txt);
		// a panela já existe como oferta (dos passos anteriores): apaga para ver a importação nascer da fonte
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		assert.equal(
			(await req('DELETE', `/api/collections/ofertas/records/${panela.id}`, null, dono)).status,
			204
		);
		const r = await req('POST', `/api/app/fontes/${f.json.id}/ler`, {}, dono);
		assert.equal(r.status, 200, r.txt);
		assert.equal(
			r.json.importadas,
			1,
			'a panela (link repetido conta uma vez; mensagem antiga ignorada)'
		);
		assert.equal(r.json.ignoradas, 1, 'link da Amazon fica para depois');
		assert.equal(r.json.outras, 1);
		assert.equal(r.json.mensagens, 3, 'só as mensagens das últimas 24 h');
		assert.equal(r.json.pendentes, false);
		const nova = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		assert.equal(nova.origem, 'fonte');
		assert.equal(nova.fonte, f.json.id);
		assert.equal(nova.cupom, 'ACHEI10', 'cupom citado na mensagem');
		assert.equal(nova.categoria, lar.id, 'categoria fixa da fonte');
		const de2 = await req('POST', `/api/app/fontes/${f.json.id}/ler`, {}, dono);
		assert.equal(de2.json.importadas, 0, 'não relê mensagens já lidas');
		assert.equal(de2.json.mensagens, 0);
		assert.ok(de2.json.lida_antes, 'diz quando foi a última leitura');
		assert.equal(de2.json.repetidas, 0);
		const fonte = (await req('GET', `/api/collections/fontes/records/${f.json.id}`, null, dono))
			.json;
		assert.equal(fonte.importadas, 1);
	}
);

await passo(
	'fontes de grupo: grupos de que o número participa e convite de grupo (entra e lê)',
	async () => {
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		await ctl({ gruposExtras: [{ id: '120363000000000088@g.us', subject: 'Grupo da Turma' }] });
		try {
			const seg = await req('GET', '/api/app/fontes/seguidos', null, dono);
			assert.equal(seg.status, 200, seg.txt);
			assert.deepEqual(
				seg.json.map((c) => [c.chat_id, c.tipo]),
				[['120363000000000088@g.us', 'grupo']],
				'grupo em que participa aparece; os destinos e o canal que já é fonte não'
			);
			// pela lista
			const f1 = await req(
				'POST',
				'/api/app/fontes',
				{ chat_id: '120363000000000088@g.us', nome: 'Grupo da Turma' },
				dono
			);
			assert.equal(f1.status, 200, f1.txt);
			assert.equal(f1.json.tipo, 'grupo');
			// convite inválido
			const ruim = await req(
				'POST',
				'/api/app/fontes',
				{ link: 'https://chat.whatsapp.com/CodigoQueNaoExiste' },
				dono
			);
			assert.equal(ruim.status, 400, ruim.txt);
			assert.match(ruim.json.message, /expirado/);
			// pelo convite: o número entra no grupo
			const f2 = await req(
				'POST',
				'/api/app/fontes',
				{ link: 'Entra aí: https://chat.whatsapp.com/GrupoAchados12345' },
				dono
			);
			assert.equal(f2.status, 200, f2.txt);
			assert.equal(f2.json.nome, 'Achadinhos da Galera');
			assert.equal(f2.json.entrou, true);
			const fonte = (await req('GET', `/api/collections/fontes/records/${f2.json.id}`, null, dono))
				.json;
			assert.equal(fonte.chat_id, '120363000000000077@g.us');
			assert.equal(fonte.tipo, 'grupo');
			// o mesmo convite de novo: já participa, não entra outra vez
			const de2 = await req(
				'POST',
				'/api/app/fontes',
				{ link: 'https://chat.whatsapp.com/GrupoAchados12345' },
				dono
			);
			assert.equal(de2.status, 200, de2.txt);
			assert.equal(de2.json.entrou, false);
			assert.equal(de2.json.id, f2.json.id);
			const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
			assert.equal(est.entrouNoGrupo, 1);
			// lê as mensagens do grupo: o link da panela é reconhecido (já era oferta)
			const r = await req('POST', `/api/app/fontes/${f2.json.id}/ler`, {}, dono);
			assert.equal(r.status, 200, r.txt);
			assert.deepEqual(r.json.erros, []);
			assert.equal(r.json.repetidas, 1, r.txt);
			// grupo destino continua não podendo ser fonte
			assert.equal(
				(await req('POST', '/api/app/fontes', { chat_id: grupoVip.chat_id }, dono)).status,
				400
			);
			// canal com 35 ofertas de uma vez: lê 30, e a próxima leitura continua (nada é pulado)
			const fm = await req(
				'POST',
				'/api/app/fontes',
				{ chat_id: 'muitos@newsletter', nome: 'Canal agitado' },
				dono
			);
			assert.equal(fm.status, 200, fm.txt);
			const l1 = await req('POST', `/api/app/fontes/${fm.json.id}/ler`, {}, dono);
			assert.equal(l1.status, 200, l1.txt);
			assert.equal(l1.json.mensagens, 30, l1.txt);
			assert.equal(l1.json.repetidas, 30);
			assert.equal(l1.json.pendentes, true);
			const l2 = await req('POST', `/api/app/fontes/${fm.json.id}/ler`, {}, dono);
			assert.equal(l2.json.mensagens, 5, l2.txt);
			assert.equal(l2.json.repetidas, 5);
			assert.equal(l2.json.pendentes, false);
			const l3 = await req('POST', `/api/app/fontes/${fm.json.id}/ler`, {}, dono);
			assert.equal(l3.json.mensagens, 0, 'tudo lido');
			for (const id of [f1.json.id, f2.json.id, fm.json.id])
				await req('DELETE', `/api/collections/fontes/records/${id}`, null, dono);
		} finally {
			await ctl({ gruposExtras: [] });
		}
	}
);

await passo(
	'ajustes do cliente: links da loja, mais páginas, motivos, categoria que aprende, só categorias',
	async () => {
		// link de compartilhar do app (loja/SHOP/ITEM)
		const imp = await req(
			'POST',
			'/api/app/ofertas/importar',
			{ url: 'https://shopee.com.br/opaanlp/111222/22334455667?sp_atk=x' },
			dono
		);
		assert.equal(imp.status, 200, imp.txt);
		// busca mostra por que ofertas ficaram de fora
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		const b = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ palavra: 'x', desconto_min: 30 },
			dono
		);
		assert.equal(b.status, 200, b.txt);
		assert.equal(b.json.motivos.desconto, 1);
		assert.match(b.json.motivos_texto, /1 desconto baixo/);
		// classificação manual ensina a categoria da Shopee
		const kids = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Kids"'),
				null,
				dono
			)
		).json.items[0];
		const fone = (await req('GET', `/api/collections/ofertas/records/${ofertaId}`, null, dono))
			.json;
		assert.deepEqual(fone.shopee_cats, ['100636', '100637', '100640']);
		await req(
			'PATCH',
			`/api/collections/ofertas/records/${ofertaId}`,
			{ categoria: kids.id },
			dono
		);
		const kids2 = (await req('GET', `/api/collections/categorias/records/${kids.id}`, null, dono))
			.json;
		assert.deepEqual(kids2.shopee_cats, ['100640'], 'aprendeu a categoria mais específica');
		const tech = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Tech"'),
				null,
				dono
			)
		).json.items[0];
		await req(
			'PATCH',
			`/api/collections/ofertas/records/${ofertaId}`,
			{ categoria: tech.id },
			dono
		);
		const tech2 = (await req('GET', `/api/collections/categorias/records/${tech.id}`, null, dono))
			.json;
		assert.ok(tech2.shopee_cats.includes('100640'));
		assert.deepEqual(
			(await req('GET', `/api/collections/categorias/records/${kids.id}`, null, dono)).json
				.shopee_cats,
			[],
			'tirou da categoria antiga'
		);
		// só categorias específicas: o que não se encaixa em nenhuma categoria não entra
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ busca_so_categorias: true, bloqueio_palavras: '' },
			dono
		);
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		const lar = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Lar"'),
				null,
				dono
			)
		).json.items[0];
		await req(
			'PATCH',
			`/api/collections/categorias/records/${lar.id}`,
			{ palavras: 'xyz', shopee_cats: [] },
			dono
		); // (a Lar já tinha aprendido a categoria da panela)
		const del = await req('DELETE', `/api/collections/ofertas/records/${panela.id}`, null, dono);
		assert.equal(del.status, 204, del.txt);
		const b2 = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ palavra: 'x', desconto_min: 0 },
			dono
		);
		assert.equal(b2.json.motivos.categoria, 1, 'panela sem categoria ficou de fora: ' + b2.txt);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ busca_so_categorias: false },
			dono
		);
		await req(
			'PATCH',
			`/api/collections/categorias/records/${lar.id}`,
			{ palavras: 'panela, cozinha' },
			dono
		);
		await req('POST', '/api/app/ofertas/buscar', { palavra: 'x', desconto_min: 0 }, dono);
	}
);

await passo(
	'categoria automática por palavra inteira; lote só aprende o que se repete; relâmpago e relatórios de hoje/ontem',
	async () => {
		const cat = await req(
			'POST',
			'/api/collections/categorias/records',
			{ nome: 'Católico', palavras: 'cristo, missa, terço', ativa: true },
			dono
		);
		assert.equal(cat.status, 200, cat.txt);
		const manual = async (asin, titulo) => {
			const r = await req(
				'POST',
				'/api/app/ofertas/importar',
				{
					url: `https://www.amazon.com.br/dp/${asin}?tag=minha-20`,
					manual: { titulo, preco: 100 }
				},
				dono
			);
			assert.equal(r.status, 200, r.txt);
			return (await req('GET', `/api/collections/ofertas/records/${r.json.id}`, null, dono)).json;
		};
		const monitor = await manual(
			'B0MONITOR1',
			'Monitor LCD Cristal Líquido 24 com transmissão HDMI'
		);
		assert.notEqual(
			monitor.categoria,
			cat.json.id,
			'"cristo" não acha "cristal", "missa" não acha "transmissão"'
		);
		const terco = await manual('B0TERCO001', 'Kit 3 Terços de Madeira');
		assert.equal(terco.categoria, cat.json.id, 'plural da palavra conta');

		// pontuação: a palavra certa ganha da categoria da Shopee aprendida por engano
		const errada = await req(
			'POST',
			'/api/collections/categorias/records',
			{ nome: 'Eletro Teste', palavras: 'monitor', shopee_cats: ['777'], ativa: true },
			dono
		);
		assert.equal(errada.status, 200, errada.txt);
		const sug = await req(
			'POST',
			'/api/app/categorias/sugerir',
			{ titulo: 'Terço São Bento', shopee_cats: ['1', '777'] },
			dono
		);
		assert.equal(sug.status, 200, sug.txt);
		assert.equal(sug.json.categoria, cat.json.id, sug.txt);
		assert.ok(sug.json.ranking.some((r) => r.id === errada.json.id && r.pontos > 0));
		const so = await req(
			'POST',
			'/api/app/categorias/sugerir',
			{ titulo: 'Coisa qualquer', shopee_cats: ['1', '777'] },
			dono
		);
		assert.equal(so.json.categoria, errada.json.id, 'sem palavra, vale a aprendida');
		await req('DELETE', `/api/collections/categorias/records/${errada.json.id}`, null, dono);

		// lote: categoria da Shopee que aparece uma vez só não é aprendida
		const a = await manual('B0LOTE0001', 'Item A');
		const b = await manual('B0LOTE0002', 'Item B');
		const c = await manual('B0LOTE0003', 'Item C');
		for (const [o, sc] of [
			[a, ['9', '9111']],
			[b, ['9', '9222']],
			[c, ['9', '9111']]
		]) {
			const r = await req(
				'PATCH',
				`/api/collections/ofertas/records/${o.id}`,
				{ shopee_cats: sc },
				dono
			);
			assert.equal(r.status, 200, r.txt);
		}
		const lote = async (ids) =>
			req(
				'POST',
				'/api/app/ofertas/lote',
				{ acao: 'categoria', categoria: cat.json.id, ids },
				dono
			);
		await lote([a.id, b.id]);
		const aprendeu = async () =>
			(await req('GET', `/api/collections/categorias/records/${cat.json.id}`, null, dono)).json
				.shopee_cats || [];
		assert.deepEqual(
			await aprendeu(),
			[],
			'cada categoria da Shopee apareceu uma vez: não aprende'
		);
		await req('PATCH', `/api/collections/ofertas/records/${a.id}`, { categoria: '' }, dono);
		await req('PATCH', `/api/collections/ofertas/records/${c.id}`, { categoria: '' }, dono);
		await lote([a.id, c.id]);
		assert.deepEqual(await aprendeu(), ['9111'], 'repetida: aprende');
		const ap = await req('GET', `/api/app/categorias/${cat.json.id}/aprendidas`, null, dono);
		assert.equal(ap.status, 200, ap.txt);
		assert.equal(ap.json.itens.length, 1);
		assert.equal(ap.json.itens[0].id, '9111');
		assert.match(ap.json.itens[0].exemplo, /Item [AC]/);
		assert.equal(ap.json.itens[0].qtd, 2);

		// relâmpago: condição e {termina}
		const fim = new Date(Date.now() + 2 * 3600000).toISOString().replace('T', ' ');
		const pf = await req(
			'PATCH',
			`/api/collections/ofertas/records/${a.id}`,
			{ oferta_fim: fim },
			dono
		);
		assert.equal(pf.status, 200, pf.txt);
		const texto = '[[se tem relampago: ⚡ RELÂMPAGO — {termina} | senão: Oferta normal]]\n{titulo}';
		const pv = await req('POST', '/api/app/posts/previa', { oferta: a.id, texto }, dono);
		assert.equal(pv.status, 200, pv.txt);
		assert.match(pv.json.texto, /^⚡ RELÂMPAGO — termina (hoje|amanhã) às \d\d:\d\d$/m);
		const pv2 = await req('POST', '/api/app/posts/previa', { oferta: b.id, texto }, dono);
		assert.match(pv2.json.texto, /^Oferta normal$/m);

		// relatórios: hoje e ontem
		for (const per of ['hoje', 'ontem']) {
			const r = await req('GET', `/api/app/resumo?periodo=${per}`, null, dono);
			assert.equal(r.status, 200, r.txt);
			assert.equal(r.json.periodo, per);
			const d = await req('GET', `/api/app/desempenho?periodo=${per}`, null, dono);
			assert.equal(d.status, 200, d.txt);
		}
		const ontem = (await req('GET', '/api/app/resumo?periodo=ontem', null, dono)).json;
		const hoje = (await req('GET', '/api/app/resumo?periodo=hoje', null, dono)).json;
		const sete = (await req('GET', '/api/app/resumo?dias=7', null, dono)).json;
		assert.ok(hoje.enviados_periodo + ontem.enviados_periodo <= sete.enviados_periodo);
		assert.ok(hoje.enviados_periodo > 0, 'posts enviados hoje aparecem em "Hoje"');

		for (const o of [monitor, terco, a, b, c])
			await req('DELETE', `/api/collections/ofertas/records/${o.id}`, null, dono);
		await req('DELETE', `/api/collections/categorias/records/${cat.json.id}`, null, dono);
	}
);

await passo(
	'parcelamento automático, intervalo aleatório, bloco manual com horário e automáticas depois, foto grande',
	async () => {
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{
				parcelas_auto: true,
				parcelas_max: 10,
				parcela_minima: 20,
				parcelas_sem_juros: true,
				parcela_formato: 'completo'
			},
			dono
		);
		const modelos = (await req('GET', '/api/collections/modelos/records?perPage=50', null, dono))
			.json.items;
		const baixou = modelos.find((m) => m.nome.startsWith('Baixou')).id;
		const pv = await req(
			'POST',
			'/api/app/posts/previa',
			{ oferta: ofertaId, modelo: baixou },
			dono
		);
		assert.match(
			pv.json.texto,
			/\(ou \*2x de R\$ 29,95 sem juros\*\)/,
			'R$ 59,90 com parcela mínima de R$ 20 → 2x'
		);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ parcela_formato: 'ate' },
			dono
		);
		const pv2 = await req(
			'POST',
			'/api/app/posts/previa',
			{ oferta: ofertaId, modelo: baixou },
			dono
		);
		assert.match(pv2.json.texto, /\(ou \*em até 2x sem juros\*\)/);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ parcelas_auto: false, parcela_formato: 'completo' },
			dono
		);

		// Pix: a API só traz o preço normal; o "à vista" saiu dos modelos
		const modelosPix = (await req('GET', '/api/collections/modelos/records?perPage=50', null, dono))
			.json.items;
		assert.ok(
			modelosPix.every((m) => !JSON.stringify(m.variacoes).includes('à vista')),
			'modelos não chamam o preço da API de "à vista"'
		);
		const textoPix = '💵 *Por [[{preco_pix} no Pix||{preco}]]*\n{pagamento}';
		const semPix = await req(
			'POST',
			'/api/app/posts/previa',
			{ oferta: ofertaId, texto: textoPix },
			dono
		);
		assert.equal(semPix.json.texto, '💵 *Por R$ 59,90*\nR$ 59,90');
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ shopee_pix_desconto: 5 },
			dono
		);
		const comPix = await req(
			'POST',
			'/api/app/posts/previa',
			{ oferta: ofertaId, texto: textoPix },
			dono
		);
		assert.equal(
			comPix.json.texto,
			'💵 *Por R$ 56,91 no Pix*\nR$ 56,91 no Pix',
			'R$ 59,90 − 5% (arredonda para cima)'
		);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ shopee_pix_desconto: 0 },
			dono
		);

		// intervalo aleatório entre 30 e 50 min
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{
				envio_intervalo_min: 30,
				envio_intervalo_max: 50,
				envio_inicio: '00:00',
				envio_fim: '23:59'
			},
			dono
		);
		await req(
			'PATCH',
			`/api/collections/grupos/records/${grupoCasa.id}`,
			{ horarios: '', intervalo_min: 0 },
			dono
		);
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		const p1 = (
			await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: ofertaId, grupos: [grupoCasa.id], quando: '2099-01-01T12:00:00Z', forcar: true },
				dono
			)
		).json.criados[0];
		const p2 = (
			await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: panela.id, grupos: [grupoCasa.id], forcar: true },
				dono
			)
		).json.criados[0];
		const gap =
			(new Date(p2.agendado_para.replace(' ', 'T')) -
				new Date(p1.agendado_para.replace(' ', 'T'))) /
			60000;
		assert.ok(gap >= 30 && gap <= 50, 'intervalo sorteado: ' + gap);
		for (const p of [p1, p2])
			await req('POST', `/api/app/posts/${p.id}/acao`, { acao: 'cancelar' }, dono);
		// intervalo do próprio canal (15 a 25) passa por cima do geral
		await req(
			'PATCH',
			`/api/collections/grupos/records/${grupoCasa.id}`,
			{ intervalo_min: 15, intervalo_max: 25 },
			dono
		);
		const gaps = [];
		let ant = (
			await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: ofertaId, grupos: [grupoCasa.id], quando: '2099-02-01T12:00:00Z', forcar: true },
				dono
			)
		).json.criados[0];
		const criadosCanal = [ant];
		for (let i = 0; i < 6; i++) {
			const n = (
				await req(
					'POST',
					'/api/app/posts/agendar',
					{ oferta: i % 2 ? ofertaId : panela.id, grupos: [grupoCasa.id], forcar: true },
					dono
				)
			).json.criados[0];
			gaps.push(
				(new Date(n.agendado_para.replace(' ', 'T')) -
					new Date(ant.agendado_para.replace(' ', 'T'))) /
					60000
			);
			criadosCanal.push(n);
			ant = n;
		}
		assert.ok(
			gaps.every((x) => x >= 15 && x <= 25),
			'intervalos do canal: ' + gaps.join(',')
		);
		for (const p of criadosCanal)
			await req('POST', `/api/app/posts/${p.id}/acao`, { acao: 'cancelar' }, dono);
		await req(
			'PATCH',
			`/api/collections/grupos/records/${grupoCasa.id}`,
			{ intervalo_min: 0, intervalo_max: 0 },
			dono
		);

		// bloco manual às 2098-06-01 10:00 BRT: um automático que estava às 10:10 vai para depois das manuais
		const lar = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Lar"'),
				null,
				dono
			)
		).json.items[0];
		await req(
			'PATCH',
			`/api/collections/categorias/records/${lar.id}`,
			{ destinos: [grupoCasa.id] },
			dono
		);
		await req(
			'PATCH',
			`/api/collections/ofertas/records/${panela.id}`,
			{ categoria: lar.id },
			dono
		);
		const tech = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Tech"'),
				null,
				dono
			)
		).json.items[0];
		await req(
			'PATCH',
			`/api/collections/categorias/records/${tech.id}`,
			{ destinos: [grupoCasa.id] },
			dono
		);
		await req(
			'PATCH',
			`/api/collections/ofertas/records/${ofertaId}`,
			{ categoria: tech.id },
			dono
		);
		// "automático" simulado: post sem criado_por às 10:10 (via reagendar um post do sistema não existe na API → usa o modo automático real)
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ auto_ativo: true, auto_desconto_min: 0, auto_score_min: 0, duplicata_horas: 0 },
			dono
		);
		const auto = await req('POST', '/api/app/busca-automatica/rodar', {}, dono);
		assert.ok(auto.json.agendados >= 1, auto.txt);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ auto_ativo: false },
			dono
		);
		const autoPosts = (
			await req(
				'GET',
				'/api/collections/posts/records?filter=' +
					encodeURIComponent(`grupo="${grupoCasa.id}" && status="agendado" && criado_por=""`),
				null,
				dono
			)
		).json.items;
		assert.ok(autoPosts.length >= 1);
		const lote = await req(
			'POST',
			'/api/app/posts/agendar-lote',
			{ ofertas: [ofertaId, panela.id], a_partir_de: new Date(Date.now() - 60000).toISOString() },
			dono
		);
		assert.equal(lote.status, 200, lote.txt);
		assert.equal(lote.json.criados, 2);
		assert.ok(lote.json.empurrados >= 1, 'automáticos empurrados');
		const todos = (
			await req(
				'GET',
				'/api/collections/posts/records?sort=agendado_para&filter=' +
					encodeURIComponent(`grupo="${grupoCasa.id}" && status="agendado"`),
				null,
				dono
			)
		).json.items;
		const ultimoManual = Math.max(
			...todos
				.filter((p) => p.criado_por)
				.map((p) => new Date(p.agendado_para.replace(' ', 'T')).getTime())
		);
		const primeiroAuto = Math.min(
			...todos
				.filter((p) => !p.criado_por)
				.map((p) => new Date(p.agendado_para.replace(' ', 'T')).getTime())
		);
		assert.ok(primeiroAuto > ultimoManual, 'automáticos depois das manuais');
		for (const p of todos)
			await req('POST', `/api/app/posts/${p.id}/acao`, { acao: 'cancelar' }, dono);

		// segundo bloco "a partir de": usa o buraco livre, não vai para depois de um post marcado lá na frente
		const longe = new Date(Date.now() + 3 * 86400000);
		longe.setHours(15, 0, 0, 0);
		const fixo = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: ofertaId, grupos: [grupoCasa.id], quando: longe.toISOString(), forcar: true },
			dono
		);
		assert.equal(fixo.status, 200, fixo.txt);
		const lote2 = await req(
			'POST',
			'/api/app/posts/agendar-lote',
			{ ofertas: [ofertaId, panela.id], a_partir_de: new Date().toISOString() },
			dono
		);
		assert.equal(lote2.json.criados, 2, lote2.txt);
		const doLote = (
			await req(
				'GET',
				'/api/collections/posts/records?sort=agendado_para&filter=' +
					encodeURIComponent(
						`grupo="${grupoCasa.id}" && status="agendado" && id!="${fixo.json.criados[0].id}"`
					),
				null,
				dono
			)
		).json.items;
		assert.equal(doLote.length, 2);
		for (const p of doLote)
			assert.ok(
				new Date(p.agendado_para.replace(' ', 'T')).getTime() < longe.getTime() - 3600000,
				'bloco preencheu o buraco antes do post fixo: ' + p.agendado_para
			);
		const [t1, t2] = doLote.map((p) => new Date(p.agendado_para.replace(' ', 'T')).getTime());
		assert.ok(t2 - t1 >= 19 * 60000, 'respeita o intervalo entre os dois');
		for (const p of [...doLote, fixo.json.criados[0]])
			await req('POST', `/api/app/posts/${p.id}/acao`, { acao: 'cancelar' }, dono);

		// foto grande: imagem com o texto na legenda
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{
				envio_formato: 'imagem',
				envio_intervalo_min: 20,
				envio_intervalo_max: 20,
				duplicata_horas: 24
			},
			dono
		);
		const f = (
			await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: ofertaId, grupos: [grupoVip.id], quando: 'agora', forcar: true },
				dono
			)
		).json.criados[0];
		let p = null;
		for (let i = 0; i < 100; i++) {
			p = (await req('GET', `/api/collections/posts/records/${f.id}`, null, dono)).json;
			if (p.status === 'enviado' || p.status === 'erro') break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		assert.equal(p.status, 'enviado', p.erro);
		const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const ult = est.enviados[est.enviados.length - 1];
		assert.match(ult.imagem, /fone\.jpg/);
		assert.match(ult.caption, /Fone Bluetooth/);

		// link com foto grande: prévia personalizada em alta qualidade com a foto do produto
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ envio_formato: 'link_grande', duplicata_horas: 0 },
			dono
		);
		const g = (
			await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: ofertaId, grupos: [grupoVip.id], quando: 'agora', forcar: true },
				dono
			)
		).json.criados[0];
		for (let i = 0; i < 100; i++) {
			p = (await req('GET', `/api/collections/posts/records/${g.id}`, null, dono)).json;
			if (p.status === 'enviado' || p.status === 'erro') break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		assert.equal(p.status, 'enviado', p.erro);
		const est2 = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const lg = est2.enviados[est2.enviados.length - 1];
		assert.ok(lg.previa, 'usou a prévia personalizada');
		assert.equal(lg.linkPreviewHighQuality, true);
		assert.match(lg.previa.image.url, /fone\.jpg/);
		assert.match(lg.previa.description, /^Por R\$ /);
		assert.ok(lg.text.includes(lg.previa.url), 'o link da prévia está no texto');
		assert.equal(p.erro, '', 'saiu com a foto grande: sem aviso');
		// o WhatsApp devolve a mensagem só com a miniatura pequena: fica registrado no post
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ previaSemHQ: 1 })
		});
		const g2 = (
			await req(
				'POST',
				'/api/app/posts/agendar',
				{ oferta: ofertaId, grupos: [grupoVip.id], quando: 'agora', forcar: true },
				dono
			)
		).json.criados[0];
		for (let i = 0; i < 100; i++) {
			p = (await req('GET', `/api/collections/posts/records/${g2.id}`, null, dono)).json;
			if (p.status === 'enviado' || p.status === 'erro') break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		assert.equal(p.status, 'enviado', p.erro);
		assert.match(p.erro, /foto pequena/);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ envio_formato: 'previa', duplicata_horas: 24 },
			dono
		);
	}
);

await passo(
	'texto com IA (manual): gera com campos, reaproveita, respeita o teto; lote com IA',
	async () => {
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		assert.equal(
			(await req('POST', '/api/app/ia/gerar', { oferta: ofertaId }, dono)).status,
			400,
			'desligada'
		);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_ativa: true, ia_limite_mes: 2, duplicata_horas: 0 },
			dono
		);
		await req('POST', '/api/app/segredos', { ia_key: 'sk-teste' }, dono);
		const g = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId }, dono);
		assert.equal(g.status, 200, g.txt);
		assert.match(g.json.texto, /\{preco\}/, 'a IA escreve com campos');
		assert.match(g.json.previa, /R\$ \d+,\d{2}/, 'o sistema troca pelo preço real');
		assert.doesNotMatch(g.json.previa, /\{/);
		const est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const chamada = est.ia[est.ia.length - 1];
		assert.equal(chamada.body.model, 'claude-opus-5-5');
		assert.equal(chamada.body.fallbacks, 'default');
		assert.equal(chamada.beta, 'server-side-fallback-2026-07-01');
		assert.ok(!('thinking' in chamada.body) && !('temperature' in chamada.body));
		const de2 = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId }, dono);
		assert.equal(de2.json.reaproveitado, true, 'não gasta de novo');
		assert.equal(
			(await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono)).status,
			200
		);
		const teto = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono);
		assert.equal(teto.status, 400);
		assert.match(teto.json.message, /Limite de 2/);
		// lote com IA: oferta sem texto e teto estourado → cai no modelo pronto com aviso
		const panela = (
			await req(
				'GET',
				'/api/collections/ofertas/records?filter=' + encodeURIComponent('titulo~"Panela"'),
				null,
				dono
			)
		).json.items[0];
		const lote = await req(
			'POST',
			'/api/app/posts/agendar-lote',
			{ ofertas: [ofertaId, panela.id], usar_ia: true },
			dono
		);
		assert.equal(lote.status, 200, lote.txt);
		assert.ok(
			lote.json.avisos.some((a) => /IA indisponível/.test(a)),
			'panela: teto → modelo pronto'
		);
		const posts = (
			await req('GET', '/api/collections/posts/records?sort=-created&perPage=5', null, dono)
		).json.items;
		assert.ok(
			posts.some((p) => p.texto.startsWith('🤖')),
			'fone usou o texto da IA (reaproveitado): ' + JSON.stringify(lote.json)
		);
		for (const p of posts)
			if (p.status === 'agendado')
				await req('POST', `/api/app/posts/${p.id}/acao`, { acao: 'cancelar' }, dono);

		// Gemini: troca o provedor, lista os modelos da chave e gera com ele
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_provedor: 'gemini', ia_limite_mes: 0 },
			dono
		);
		const semChave = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono);
		assert.equal(semChave.status, 400);
		assert.match(semChave.json.message, /chave da API do Gemini/);
		await req('POST', '/api/app/segredos', { gemini_key: 'AIza-errada' }, dono);
		const ruim = await req('GET', '/api/app/ia/modelos-gemini', null, dono);
		assert.equal(ruim.status, 400);
		assert.match(ruim.json.message, /inválida/);
		await req('POST', '/api/app/segredos', { gemini_key: 'AIza-teste' }, dono);
		assert.equal((await req('GET', '/api/app/segredos', null, dono)).json.gemini_key, true);
		const mods = await req('GET', '/api/app/ia/modelos-gemini', null, dono);
		assert.deepEqual(
			mods.json.map((m) => m.id),
			['gemini-flash-latest', 'gemini-pro-latest'],
			'só modelos de texto'
		);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_modelo_gemini: 'gemini-pro-latest' },
			dono
		);
		const gg = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono);
		assert.equal(gg.status, 200, gg.txt);
		assert.match(gg.json.texto, /^💎/, 'texto do Gemini, sem a parte de "pensamento"');
		assert.doesNotMatch(gg.json.previa, /\{/);
		const estG = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const cg = estG.gemini[estG.gemini.length - 1];
		assert.equal(cg.modelo, 'gemini-pro-latest');
		assert.match(cg.body.systemInstruction.parts[0].text, /WhatsApp/);
		assert.match(cg.body.contents[0].parts[0].text, /Informações do produto/);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_modelo_gemini: 'gemini-sumiu' },
			dono
		);
		const sumiu = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono);
		assert.match(sumiu.json.message, /Carregar modelos/);
		// ChatGPT (OpenAI): chave, lista de modelos de texto, geração e erros claros
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_provedor: 'openai' },
			dono
		);
		const semChaveOa = await req(
			'POST',
			'/api/app/ia/gerar',
			{ oferta: ofertaId, novo: true },
			dono
		);
		assert.equal(semChaveOa.status, 400);
		assert.match(semChaveOa.json.message, /OpenAI/);
		await req('POST', '/api/app/segredos', { openai_key: 'sk-errada' }, dono);
		const ruimOa = await req('GET', '/api/app/ia/modelos-openai', null, dono);
		assert.equal(ruimOa.status, 400);
		assert.match(ruimOa.json.message, /inválida/);
		await req('POST', '/api/app/segredos', { openai_key: 'sk-openai-teste' }, dono);
		assert.equal((await req('GET', '/api/app/segredos', null, dono)).json.openai_key, true);
		const modsOa = await req('GET', '/api/app/ia/modelos-openai', null, dono);
		assert.equal(modsOa.status, 200, modsOa.txt);
		assert.deepEqual(
			modsOa.json.map((m) => m.id),
			['gpt-5', 'gpt-5-mini', 'o4-mini'],
			'só modelos de texto, mais novos primeiro'
		);
		const go = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono);
		assert.equal(go.status, 200, go.txt);
		assert.match(go.json.texto, /^🟢/, 'texto do ChatGPT (sem o bloco de raciocínio)');
		assert.doesNotMatch(go.json.previa, /\{/);
		const estO = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const co = estO.openai[estO.openai.length - 1];
		assert.equal(co.model, 'gpt-5-mini', 'modelo padrão');
		assert.match(co.instructions, /WhatsApp/);
		assert.match(co.input, /Informações do produto/);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_modelo_openai: 'gpt-sumiu' },
			dono
		);
		assert.match(
			(await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono)).json.message,
			/Carregar modelos/
		);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_modelo_openai: 'gpt-5-mini' },
			dono
		);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ openaiSemCredito: true })
		});
		assert.match(
			(await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono)).json.message,
			/sem crédito/
		);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ openaiSemCredito: false })
		});

		// OpenRouter: uma chave para vários modelos (formato chat/completions)
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_provedor: 'openrouter' },
			dono
		);
		const semChaveOr = await req(
			'POST',
			'/api/app/ia/gerar',
			{ oferta: ofertaId, novo: true },
			dono
		);
		assert.equal(semChaveOr.status, 400);
		assert.match(semChaveOr.json.message, /OpenRouter/);
		const modsOr = await req('GET', '/api/app/ia/modelos-openrouter', null, dono);
		assert.equal(modsOr.status, 200, modsOr.txt);
		assert.deepEqual(
			modsOr.json.map((m) => m.id),
			['openrouter/auto', 'openai/gpt-5-mini', 'meta-llama/llama-3.3-70b-instruct:free'],
			'só modelos que respondem texto (lista pública, nem precisa de chave)'
		);
		assert.match(modsOr.json[2].descricao, /grátis/);
		await req('POST', '/api/app/segredos', { openrouter_key: 'sk-errada' }, dono);
		assert.match(
			(await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono)).json.message,
			/inválida/
		);
		await req('POST', '/api/app/segredos', { openrouter_key: 'sk-or-teste' }, dono);
		assert.equal((await req('GET', '/api/app/segredos', null, dono)).json.openrouter_key, true);
		const gor = await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono);
		assert.equal(gor.status, 200, gor.txt);
		assert.match(gor.json.texto, /^🟣/);
		const estR = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const cr = estR.openrouter[estR.openrouter.length - 1];
		assert.equal(cr.corpo.model, 'openrouter/auto', 'modelo padrão');
		assert.equal(cr.corpo.messages[0].role, 'system');
		assert.match(cr.corpo.messages[1].content, /Informações do produto/);
		assert.equal(cr.headers['x-title'], 'Afiliados Hub');
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_modelo_openrouter: 'x/sumiu' },
			dono
		);
		assert.match(
			(await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono)).json.message,
			/Carregar modelos/
		);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ia_modelo_openrouter: 'openrouter/auto' },
			dono
		);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ openrouterSemCredito: true })
		});
		assert.match(
			(await req('POST', '/api/app/ia/gerar', { oferta: ofertaId, novo: true }, dono)).json.message,
			/sem crédito/
		);
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ openrouterSemCredito: false })
		});

		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{
				ia_ativa: false,
				ia_provedor: 'claude',
				ia_modelo_gemini: 'gemini-flash-latest',
				duplicata_horas: 24
			},
			dono
		);
	}
);

await passo('relâmpago: explora com filtros sem gravar e importa só o escolhido', async () => {
	const antes = (await req('GET', '/api/collections/ofertas/records?perPage=1', null, dono)).json
		.totalItems;
	const x = await req(
		'POST',
		'/api/app/shopee/explorar',
		{ desconto_min: 30, ordem: 'maior_desconto' },
		dono
	);
	assert.equal(x.status, 200, x.txt);
	assert.equal(x.json.ofertas.length, 1, 'só o fone tem 30%+');
	assert.equal(x.json.ofertas[0].ja_existe, 'aprovada');
	const caro = await req(
		'POST',
		'/api/app/shopee/explorar',
		{ desconto_min: 0, preco_min: 100 },
		dono
	);
	assert.deepEqual(
		caro.json.ofertas.map((o) => o.titulo),
		['Panela de Pressão Elétrica 5L'],
		'faixa de preço'
	);
	assert.equal(caro.json.ofertas[0].oferta_fim, 0, '01/01/3000 da Shopee = sem prazo');
	assert.equal(
		(await req('GET', '/api/collections/ofertas/records?perPage=1', null, dono)).json.totalItems,
		antes,
		'explorar não grava'
	);
	const imp = await req(
		'POST',
		'/api/app/shopee/importar-itens',
		{ itens: [{ item_id: x.json.ofertas[0].item_id, shop_id: x.json.ofertas[0].shop_id }] },
		dono
	);
	assert.equal(imp.status, 200, imp.txt);
	assert.equal(imp.json.ids.length, 1);
	// categoria da própria Shopee (productCatId), com a categoria do app só para o canal
	const cats = (await req('GET', '/api/app/shopee/categorias', null, dono)).json;
	const lar = (
		await req(
			'GET',
			'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Lar"'),
			null,
			dono
		)
	).json.items[0];
	const c1 = await req(
		'POST',
		'/api/app/shopee/explorar',
		{ desconto_min: 0, shopee_cat: String(cats[0].id), categoria: lar.id },
		dono
	);
	assert.equal(c1.status, 200, c1.txt);
	assert.equal(c1.json.categoria_shopee, cats[0].nome);
	assert.ok(c1.json.ofertas.length >= 1);
	assert.ok(
		c1.json.ofertas.every((o) => o.categoria === lar.id),
		'entram na categoria do app escolhida'
	);
	await fetch('http://127.0.0.1:8787/_controle', {
		method: 'POST',
		body: JSON.stringify({ catErro: true })
	});
	const c2 = await req(
		'POST',
		'/api/app/shopee/explorar',
		{ desconto_min: 0, shopee_cat: String(cats[0].id) },
		dono
	);
	assert.equal(c2.status, 200, c2.txt);
	assert.equal(c2.json.categoria_por_nome, true);
	await fetch('http://127.0.0.1:8787/_controle', {
		method: 'POST',
		body: JSON.stringify({ catErro: false })
	});
	// não agenda para depois do fim da promoção (o preço volta ao normal e o envio seria bloqueado)
	const pan = await req(
		'POST',
		'/api/app/shopee/importar-itens',
		{ itens: [{ item_id: caro.json.ofertas[0].item_id, shop_id: caro.json.ofertas[0].shop_id }] },
		dono
	);
	const panId = pan.json.ids[0];
	assert.equal(
		(await req('GET', `/api/collections/ofertas/records/${panId}`, null, dono)).json.oferta_fim,
		'',
		'não grava o 3000 como fim'
	);
	const fimPromo = new Date(Date.now() + 30 * 60000).toISOString().replace('T', ' ');
	await req('PATCH', `/api/collections/ofertas/records/${panId}`, { oferta_fim: fimPromo }, dono);
	const tarde = await req(
		'POST',
		'/api/app/posts/agendar',
		{
			oferta: panId,
			grupos: [grupoCasa.id],
			quando: new Date(Date.now() + 3 * 3600000).toISOString(),
			limite: 'ignorar',
			forcar: true
		},
		dono
	);
	assert.equal(tarde.status, 200, tarde.txt);
	assert.equal(tarde.json.criados.length, 0, 'não agenda depois do fim');
	assert.match(tarde.json.avisos.join(' '), /termina às \d\d:\d\d de \d\d\/\d\d/);
	await req('PATCH', `/api/collections/ofertas/records/${panId}`, { oferta_fim: '' }, dono);
});

await passo(
	'Mercado Livre: conecta por OAuth, importa anúncio e catálogo, busca, link com etiqueta e renova o token',
	async () => {
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		assert.equal((await req('GET', '/api/app/ml', null, dono)).json.conectado, false);
		// sem app configurado não conecta
		assert.equal((await req('POST', '/api/app/ml/conectar', {}, dono)).status, 400);
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ ml_client_id: 'app-ml' },
			dono
		);
		await req('POST', '/api/app/segredos', { ml_client_secret: 'segredo-ml' }, dono);
		const st = (await req('GET', '/api/app/ml', null, dono)).json;
		assert.equal(st.tem_secret, true);
		assert.equal(st.redirect, 'https://ofertas.exemplo.com.br/api/app/ml/callback');
		const con = await req('POST', '/api/app/ml/conectar', {}, dono);
		assert.equal(con.status, 200, con.txt);
		const u = new URL(con.json.url);
		assert.equal(u.origin + u.pathname, 'http://127.0.0.1:8787/mlauth/authorization');
		assert.equal(u.searchParams.get('client_id'), 'app-ml');
		assert.equal(
			u.searchParams.get('redirect_uri'),
			'https://ofertas.exemplo.com.br/api/app/ml/callback'
		);
		const state = u.searchParams.get('state');
		assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
		await ctl({ mlDesafio: u.searchParams.get('code_challenge') });
		// state errado é recusado
		let cb = await req('GET', '/api/app/ml/callback?code=code-ok&state=outro');
		assert.match(cb.headers.get('location'), /ml=erro/);
		// o erro fica guardado (Configurações mostra) e na auditoria
		let stErro = (await req('GET', '/api/app/ml', null, dono)).json;
		assert.match(stErro.ultimo_erro.msg, /Conectar de novo/);
		cb = await req('GET', '/api/app/ml/callback?error=access_denied&error_description=negou');
		assert.match(decodeURIComponent(cb.headers.get('location')), /Permitir/);
		stErro = (await req('GET', '/api/app/ml', null, dono)).json;
		assert.match(stErro.ultimo_erro.msg, /access_denied/);
		const audMl = (
			await req(
				'GET',
				`/api/collections/auditoria/records?filter=${encodeURIComponent("acao='ml.erro'")}`,
				null,
				dono
			)
		).json;
		assert.ok(audMl.items.length >= 2, JSON.stringify(audMl));
		cb = await req('GET', `/api/app/ml/callback?code=code-ok&state=${state}`);
		assert.equal(cb.status, 302);
		assert.equal(cb.headers.get('location'), '/configuracoes?ml=ok');
		const st2 = (await req('GET', '/api/app/ml', null, dono)).json;
		assert.equal(st2.conectado, true);
		assert.equal(st2.ultimo_erro, null, 'conectar limpa o último erro');
		assert.equal(st2.usuario, 'AFILIADO_TESTE');
		assert.ok(
			!JSON.stringify(
				(await req('GET', '/api/collections/segredos/records', null, dono)).json
			).includes('rt-1'),
			'tokens não vazam'
		);

		// etiqueta de afiliado a partir de um link do Gerador
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/ml/etiqueta',
					{ link: 'https://www.mercadolivre.com.br/p/MLB1' },
					dono
				)
			).status,
			400
		);
		const et = await req(
			'POST',
			'/api/app/ml/etiqueta',
			{
				link: 'https://www.mercadolivre.com.br/fone/p/MLB19615296?matt_word=minhaetiqueta&matt_tool=12345678&forceInApp=true'
			},
			dono
		);
		assert.equal(et.status, 200, et.txt);
		assert.deepEqual(et.json, { matt_word: 'minhaetiqueta', matt_tool: '12345678' });
		assert.equal(
			(await req('GET', '/api/app/plataformas', null, dono)).json.find(
				(p) => p.id === 'mercadolivre'
			).configurada,
			true
		);

		// anúncio: preço promocional atual (sale_price), loja e frete
		await ctl({ precoMl: 139.9 });
		const imp = await req(
			'POST',
			'/api/app/ofertas/importar',
			{
				url: 'https://produto.mercadolivre.com.br/MLB-3846018133-fone-bluetooth-ml-pro-_JM#position=1'
			},
			dono
		);
		assert.equal(imp.status, 200, imp.txt);
		const ofMl = (await req('GET', `/api/collections/ofertas/records/${imp.json.id}`, null, dono))
			.json;
		assert.equal(ofMl.plataforma, 'mercadolivre');
		assert.equal(ofMl.item_id, 'MLB3846018133');
		assert.equal(ofMl.preco, 139.9);
		assert.equal(ofMl.preco_de, 200);
		assert.equal(ofMl.desconto, 30.1);
		assert.equal(ofMl.loja, 'LOJA_ML');
		assert.equal(ofMl.loja_oficial, true);
		assert.equal(ofMl.frete_gratis, true);
		// produto de catálogo (/p/MLB…)
		const impP = await req(
			'POST',
			'/api/app/ofertas/importar',
			{
				url: 'https://www.mercadolivre.com.br/air-fryer-fritadeira/p/MLB19615296?pdp_filters=category:MLB1'
			},
			dono
		);
		assert.equal(impP.status, 200, impP.txt);
		const ofP = (await req('GET', `/api/collections/ofertas/records/${impP.json.id}`, null, dono))
			.json;
		assert.equal(ofP.shop_id, 'p');
		assert.equal(ofP.preco, 279.9);
		assert.equal(ofP.desconto, 37.8);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/ofertas/importar',
					{ url: 'https://produto.mercadolivre.com.br/MLB-999-sumiu' },
					dono
				)
			).status,
			400
		);

		// busca no catálogo: comissão mínima não barra (o ML não informa comissão)
		const bus = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ plataforma: 'mercadolivre', palavra: 'air fryer', comissao_min: 5, desconto_min: 10 },
			dono
		);
		assert.equal(bus.status, 200, bus.txt);
		assert.equal(bus.json.recebidas, 1);
		assert.equal(bus.json.ignoradas, 0, bus.txt);

		// link de afiliado com a etiqueta (mantém o anúncio escolhido no catálogo)
		const ag = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: imp.json.id, grupos: [grupoVip.id], quando: '2099-03-01T12:00:00Z', forcar: true },
			dono
		);
		assert.equal(ag.status, 200, ag.txt);
		const post = ag.json.criados[0];
		const link = (
			await req(
				'GET',
				'/api/collections/links/records?filter=' + encodeURIComponent(`oferta="${imp.json.id}"`),
				null,
				dono
			)
		).json.items[0];
		assert.equal(
			link.destino,
			'https://produto.mercadolivre.com.br/MLB-3846018133-fone-bluetooth-ml-pro-_JM?matt_word=minhaetiqueta&matt_tool=12345678'
		);
		assert.match(
			(await req('GET', `/api/collections/posts/records/${post.id}`, null, dono)).json.texto,
			/R\$ 139,90/
		);
		await req('POST', `/api/app/posts/${post.id}/acao`, { acao: 'cancelar' }, dono);

		// token vencido: renova sozinho e segue
		await ctl({ mlExpirar: true, precoMl: 129.9 });
		const at = await req('POST', `/api/app/ofertas/${imp.json.id}/atualizar`, {}, dono);
		assert.equal(at.status, 200, at.txt);
		assert.equal(
			(await req('GET', `/api/collections/ofertas/records/${imp.json.id}`, null, dono)).json.preco,
			129.9
		);
		assert.equal((await (await fetch('http://127.0.0.1:8787/_estado')).json()).ml.refreshes, 1);
		await ctl({ mlExpirar: false });
		const tst = (await req('POST', '/api/app/plataformas/mercadolivre/testar', {}, dono)).json;
		assert.equal(tst.ok, true, JSON.stringify(tst));
		assert.deepEqual(
			tst.passos.map((p) => p.nome),
			['Conta', 'Busca no catálogo', 'Preço do produto', 'Etiqueta de afiliado']
		);
		// busca no ML sem palavra: erro claro (antes voltava vazio, sem explicação)
		const semPalavra = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ plataforma: 'mercadolivre', palavra: '' },
			dono
		);
		assert.equal(semPalavra.status, 400);
		assert.match(semPalavra.json.message, /palavra-chave/);
	}
);

let suToken = '';
const su0 = () => suToken;
await passo(
	'alertas da vitrine: cliente do Google confirma o WhatsApp, observa um produto e é avisado quando baixa',
	async () => {
		const ctl = (b) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(b) });
		suToken = (
			await req('POST', '/api/collections/_superusers/auth-with-password', {
				identity: 'su@teste.com',
				password: 'senha-super-123'
			})
		).json.token;
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{
				vitrine_ativa: true,
				alertas_ativo: true,
				alerta_queda_min: 10,
				envio_inicio: '00:00',
				envio_fim: '23:59'
			},
			dono
		);
		// sem Google configurado a vitrine não oferece alertas
		assert.equal((await req('GET', '/api/app/vitrine')).json.alertas, false);
		const g = await req(
			'POST',
			'/api/app/google',
			{ client_id: 'abc.apps.googleusercontent.com', client_secret: 'segredo-google' },
			dono
		);
		assert.equal(g.status, 200, g.txt);
		const gs = (await req('GET', '/api/app/google', null, dono)).json;
		assert.equal(gs.configurado, true);
		assert.equal(gs.redirect, 'https://ofertas.exemplo.com.br/api/oauth2-redirect');
		const metodos = (await req('GET', '/api/collections/clientes/auth-methods')).json;
		assert.ok(
			metodos.oauth2.providers.some((p) => p.name === 'google'),
			'Google aparece para o visitante'
		);
		assert.equal(JSON.stringify(metodos).includes('segredo-google'), false, 'secret não vaza');
		// trocar só o Client ID mantém o secret
		assert.equal(
			(await req('POST', '/api/app/google', { client_id: 'novo.apps.googleusercontent.com' }, dono))
				.status,
			200
		);
		assert.equal((await req('GET', '/api/app/vitrine')).json.alertas, true);

		// cadastro pelo login social de verdade (provedor OIDC falso no lugar do Google)
		const col = (await req('GET', '/api/collections/clientes', null, su0())).json;
		const prov = {
			name: 'oidc',
			clientId: 'cid',
			clientSecret: 'csec',
			authURL: 'http://127.0.0.1:8787/oidc/auth',
			tokenURL: 'http://127.0.0.1:8787/oidc/token',
			userInfoURL: 'http://127.0.0.1:8787/oidc/userinfo',
			displayName: 'Teste',
			pkce: true
		};
		const pc = await req(
			'PATCH',
			'/api/collections/clientes',
			{ oauth2: { ...col.oauth2, providers: [...col.oauth2.providers, prov] } },
			su0()
		);
		assert.equal(pc.status, 200, pc.txt);
		const so = await req('POST', '/api/collections/clientes/auth-with-oauth2', {
			provider: 'oidc',
			code: 'abc',
			codeVerifier: 'v'.repeat(43),
			redirectURL: 'https://ofertas.exemplo.com.br/api/oauth2-redirect'
		});
		assert.equal(so.status, 200, 'cadastro pelo login social: ' + so.txt);
		assert.equal(so.json.record.email, 'cliente.google@gmail.com');
		assert.equal(so.json.record.name, 'Cliente Google');
		assert.equal(
			(await req('GET', '/api/app/vitrine/eu', null, so.json.token)).json.nome,
			'Cliente Google'
		);
		// segundo login da mesma pessoa: entra na mesma conta
		const so2 = await req('POST', '/api/collections/clientes/auth-with-oauth2', {
			provider: 'oidc',
			code: 'abc',
			codeVerifier: 'v'.repeat(43),
			redirectURL: 'https://ofertas.exemplo.com.br/api/oauth2-redirect'
		});
		assert.equal(so2.json.record.id, so.json.record.id);

		// criação direta de cliente é barrada (só Google)
		assert.equal(
			(
				await req('POST', '/api/collections/clientes/records', {
					email: 'x@y.com',
					password: '12345678',
					passwordConfirm: '12345678'
				})
			).status,
			403
		);
		// cliente "do Google" (criado pelo superusuário + token de personificação)
		const su = await req('POST', '/api/collections/_superusers/auth-with-password', {
			identity: 'su@teste.com',
			password: 'senha-super-123'
		});
		assert.equal(su.status, 200, su.txt);
		const mk = async (email, nome) => {
			const c = await req(
				'POST',
				'/api/collections/clientes/records',
				{ email, name: nome, password: 'qualquer-123', passwordConfirm: 'qualquer-123' },
				su.json.token
			);
			assert.equal(c.status, 200, c.txt);
			const t = await req(
				'POST',
				`/api/collections/clientes/impersonate/${c.json.id}`,
				{ duration: 3600 },
				su.json.token
			);
			return { id: c.json.id, token: t.json.token };
		};
		const ana = await mk('ana@gmail.com', 'Ana Souza');
		const beto = await mk('beto@gmail.com', 'Beto');

		// cliente não enxerga nada da equipe
		assert.equal(
			(await req('GET', '/api/collections/ofertas/records', null, ana.token)).json.items.length,
			0
		);
		assert.equal(
			(await req('GET', '/api/collections/configuracoes/records', null, ana.token)).json.items
				.length,
			0
		);
		assert.equal(
			(await req('POST', '/api/app/ofertas/buscar', { palavra: 'fone' }, ana.token)).status,
			401
		);

		// sem WhatsApp confirmado não observa
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/vitrine/alertas',
					{ url: 'https://shopee.com.br/opaanlp/111222/22334455667' },
					ana.token
				)
			).status,
			400
		);
		assert.equal(
			(await req('POST', '/api/app/vitrine/whatsapp', { numero: '(11) 98765-4321' }, ana.token))
				.status,
			400,
			'precisa aceitar'
		);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/vitrine/whatsapp',
					{ numero: '11 9876-0000', aceite: true },
					ana.token
				)
			).status,
			400,
			'número sem WhatsApp'
		);
		const env = await req(
			'POST',
			'/api/app/vitrine/whatsapp',
			{ numero: '(11) 98765-4321', aceite: true },
			ana.token
		);
		assert.equal(env.status, 200, env.txt);
		let est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const msgCodigo = est.enviados[est.enviados.length - 1];
		assert.equal(msgCodigo.chatId, '551187654321@c.us', 'usa o chatId devolvido pelo WhatsApp');
		const codigo = /\*(\d{6})\*/.exec(msgCodigo.text)[1];
		assert.equal(
			(await req('POST', '/api/app/vitrine/whatsapp/confirmar', { codigo: '000000' }, ana.token))
				.status,
			400
		);
		const ok = await req('POST', '/api/app/vitrine/whatsapp/confirmar', { codigo }, ana.token);
		assert.equal(ok.status, 200, ok.txt);
		assert.equal(ok.json.whatsapp_verificado, true);
		assert.ok(
			!JSON.stringify(
				(await req('GET', `/api/collections/clientes/records/${ana.id}`, null, ana.token)).json
			).includes('codigo_hash'),
			'campos internos escondidos'
		);

		// observa o fone (R$ 59,90) pelo link encurtado do app
		await ctl({ precoFone: '59.9' });
		const al = await req(
			'POST',
			'/api/app/vitrine/alertas',
			{ url: 'https://shopee.com.br/opaanlp/111222/22334455667?x=1' },
			ana.token
		);
		assert.equal(al.status, 200, al.txt);
		assert.equal(al.json.preco_inicial, 59.9);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/vitrine/alertas',
					{ url: 'https://shopee.com.br/product/111222/22334455667' },
					ana.token
				)
			).status,
			400,
			'repetido'
		);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/vitrine/alertas',
					{ url: 'https://shopee.com.br/product/333444/99887766554', preco_alvo: 400 },
					ana.token
				)
			).status,
			400,
			'alvo acima do preço'
		);
		// pelo detalhe da vitrine: escolhe o produto (sem colar link)
		const porItem = await req(
			'POST',
			'/api/app/vitrine/alertas',
			{ plataforma: 'shopee', item_id: '99887766554', shop_id: '333444', preco_alvo: 250 },
			ana.token
		);
		assert.equal(porItem.status, 200, porItem.txt);
		assert.equal(porItem.json.titulo, 'Panela de Pressão Elétrica 5L');
		assert.equal(porItem.json.preco_alvo, 250);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/vitrine/alertas',
					{ plataforma: 'shopee', item_id: '99887766554', shop_id: '333444' },
					ana.token
				)
			).status,
			400,
			'repetido pelo item'
		);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/vitrine/alertas',
					{ plataforma: 'shopee', item_id: '1 OR 1', shop_id: 'x' },
					ana.token
				)
			).status,
			400,
			'item inválido'
		);
		assert.equal(
			(await req('DELETE', `/api/collections/alertas/records/${porItem.json.id}`, null, ana.token))
				.status,
			204
		);
		// Beto não vê o alerta da Ana; a equipe vê
		assert.equal(
			(await req('GET', '/api/collections/alertas/records', null, beto.token)).json.items.length,
			0
		);
		assert.equal(
			(await req('GET', '/api/collections/alertas/records', null, ana.token)).json.items.length,
			1
		);
		assert.equal(
			(await req('GET', '/api/collections/alertas/records', null, dono)).json.items.length,
			1
		);
		assert.equal(
			(await req('DELETE', `/api/collections/alertas/records/${al.json.id}`, null, beto.token))
				.status,
			404
		);

		const antes = (await (await fetch('http://127.0.0.1:8787/_estado')).json()).enviados.length;
		// caiu só 5%: não avisa
		await ctl({ precoFone: '56.9' });
		let v = await req('POST', '/api/app/alertas/verificar', {}, dono);
		assert.equal(v.json.avisados, 0, v.txt);
		// caiu 25%: avisa com link de afiliado (Sub ID "alerta")
		await ctl({ precoFone: '44.9' });
		v = await req('POST', '/api/app/alertas/verificar', {}, dono);
		assert.equal(v.json.avisados, 1, v.txt);
		est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.equal(est.enviados.length, antes + 1);
		const aviso = est.enviados[est.enviados.length - 1];
		assert.equal(aviso.chatId, '551187654321@c.us');
		assert.match(aviso.text, /Oi, Ana!/);
		assert.match(aviso.text, /R\$ 44,90/);
		assert.match(aviso.text, /25% a menos/);
		assert.match(aviso.text, /https:\/\/s\.shopee\.com\.br\/afalerta/);
		assert.match(aviso.text, /ofertas\.exemplo\.com\.br\/vitrine/);
		// rodando de novo no mesmo preço: não repete
		v = await req('POST', '/api/app/alertas/verificar', {}, dono);
		assert.equal(v.json.avisados, 0);
		const reg = (
			await req('GET', `/api/collections/alertas/records/${al.json.id}`, null, ana.token)
		).json;
		assert.equal(reg.avisos, 1);
		assert.equal(reg.menor_preco, 44.9);
		// cliente remove o alerta
		assert.equal(
			(await req('DELETE', `/api/collections/alertas/records/${al.json.id}`, null, ana.token))
				.status,
			204
		);
		await ctl({ precoFone: '59.9' });
	}
);

await passo(
	'pesquisa avançada: consulta as lojas sem gravar, importa o marcado; excluir/descartar em lote',
	async () => {
		const contar = async () =>
			(await req('GET', '/api/collections/ofertas/records?perPage=1', null, dono)).json.totalItems;
		const antes = await contar();
		const p = await req(
			'POST',
			'/api/app/pesquisa',
			{ lojas: ['shopee', 'mercadolivre'], palavra: 'air fryer', paginas: 2 },
			dono
		);
		assert.equal(p.status, 200, p.txt);
		assert.ok(p.json.lojas.shopee && p.json.lojas.mercadolivre, p.txt);
		assert.ok(p.json.itens.some((o) => o.plataforma === 'shopee'));
		const ml = p.json.itens.find((o) => o.plataforma === 'mercadolivre');
		assert.ok(ml, 'Mercado Livre na mesma tabela');
		assert.equal(ml.comissao_taxa, null, 'sem dado de comissão no ML');
		assert.equal(await contar(), antes, 'pesquisar não grava');

		// condições
		const caro = await req(
			'POST',
			'/api/app/pesquisa',
			{ lojas: ['shopee'], preco_min: 100 },
			dono
		);
		assert.ok(caro.json.itens.length >= 1);
		assert.ok(
			caro.json.itens.every((o) => o.preco >= 100),
			'preço mínimo'
		);
		const sem = await req(
			'POST',
			'/api/app/pesquisa',
			{ lojas: ['shopee'], excluir: 'panela, FONE' },
			dono
		);
		assert.ok(
			sem.json.itens.every((o) => !/panela|fone/i.test(o.titulo)),
			'palavras excluídas'
		);
		const novos = await req(
			'POST',
			'/api/app/pesquisa',
			{ lojas: ['shopee'], so_novos: true },
			dono
		);
		assert.ok(
			novos.json.itens.every((o) => !o.ja_existe),
			'esconde o que já está na base'
		);
		const comi = await req(
			'POST',
			'/api/app/pesquisa',
			{ lojas: ['shopee', 'mercadolivre'], palavra: 'air fryer', comissao_min: 99 },
			dono
		);
		assert.ok(
			comi.json.itens.every((o) => o.plataforma === 'mercadolivre'),
			'comissão mínima barra a Shopee e não o ML (sem dado)'
		);
		const soMl = await req('POST', '/api/app/pesquisa', { lojas: ['mercadolivre'] }, dono);
		assert.equal(soMl.status, 200);
		assert.match(soMl.json.avisos.join(' '), /palavra-chave/);

		// importa um produto que não está na base, já numa categoria
		// tira da base um produto sem post (excluir) para importar de volta pela pesquisa
		let fora = null;
		for (const o of p.json.itens.filter((x) => x.oferta_id)) {
			const r = await req(
				'POST',
				'/api/app/ofertas/lote',
				{ acao: 'excluir', ids: [o.oferta_id] },
				dono
			);
			if (r.json.feitas === 1) {
				fora = o;
				break;
			}
		}
		fora = fora || p.json.itens.find((o) => !o.ja_existe);
		assert.ok(fora, 'algum produto fora da base');
		const lar = (
			await req(
				'GET',
				'/api/collections/categorias/records?filter=' + encodeURIComponent('nome="Lar"'),
				null,
				dono
			)
		).json.items[0];
		const imp = await req(
			'POST',
			'/api/app/pesquisa/importar',
			{ itens: [fora], categoria: lar.id, palavra: 'air fryer' },
			dono
		);
		assert.equal(imp.status, 200, imp.txt);
		assert.equal(imp.json.ids.length, 1, imp.txt);
		const id = imp.json.ids[0];
		const of = async () => await req('GET', `/api/collections/ofertas/records/${id}`, null, dono);
		let o = (await of()).json;
		assert.equal(o.status, 'nova');
		assert.equal(o.categoria, lar.id);
		// lote: muda a categoria de várias de uma vez ('' = sem categoria)
		const semCat = await req(
			'POST',
			'/api/app/ofertas/lote',
			{ acao: 'categoria', categoria: '', ids: [id] },
			dono
		);
		assert.equal(semCat.status, 200, semCat.txt);
		assert.deepEqual([semCat.json.feitas, semCat.json.categoria], [1, 'Sem categoria']);
		assert.equal((await of()).json.categoria, '');
		const volta = await req(
			'POST',
			'/api/app/ofertas/lote',
			{ acao: 'categoria', categoria: lar.id, ids: [id, 'naoexiste123456'] },
			dono
		);
		assert.deepEqual([volta.json.feitas, volta.json.categoria], [1, 'Lar']);
		assert.equal((await of()).json.categoria, lar.id);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/ofertas/lote',
					{ acao: 'categoria', categoria: 'naoexiste123456', ids: [id] },
					dono
				)
			).status,
			400,
			'categoria inexistente'
		);
		const depois = await req(
			'POST',
			'/api/app/pesquisa',
			{ lojas: [fora.plataforma], palavra: 'air fryer' },
			dono
		);
		assert.equal(
			depois.json.itens.find((x) => x.item_id === fora.item_id)?.ja_existe,
			'nova',
			'a tabela mostra que já está na base'
		);
		assert.equal(
			(
				await req(
					'POST',
					'/api/app/pesquisa/importar',
					{ itens: [{ plataforma: 'x', item_id: '1' }] },
					dono
				)
			).json.avisos.length,
			1,
			'item inválido vira aviso'
		);

		// lote: descartar → importar de novo volta para Novas → excluir apaga
		assert.equal(
			(await req('POST', '/api/app/ofertas/lote', { acao: 'descartar', ids: [id] }, dono)).json
				.feitas,
			1
		);
		assert.equal((await of()).json.status, 'descartada');
		await req('POST', '/api/app/pesquisa/importar', { itens: [fora] }, dono);
		assert.equal((await of()).json.status, 'nova', 'a pessoa escolheu: volta para Novas');
		const ex = await req('POST', '/api/app/ofertas/lote', { acao: 'excluir', ids: [id] }, dono);
		assert.equal(ex.status, 200, ex.txt);
		assert.deepEqual([ex.json.feitas, ex.json.mantidas], [1, 0]);
		assert.equal((await of()).status, 404);

		// oferta com post enviado/agendado não é excluída (programação, histórico e cliques)
		const comPost = (
			await req(
				'GET',
				'/api/collections/posts/records?perPage=1&filter=' +
					encodeURIComponent("status='enviado' || status='agendado'"),
				null,
				dono
			)
		).json.items[0];
		assert.ok(comPost, 'há post enviado/agendado');
		const ex2 = await req(
			'POST',
			'/api/app/ofertas/lote',
			{ acao: 'excluir', ids: [comPost.oferta] },
			dono
		);
		assert.deepEqual([ex2.json.feitas, ex2.json.mantidas], [0, 1]);
		assert.equal(
			(await req('GET', `/api/collections/ofertas/records/${comPost.oferta}`, null, dono)).status,
			200
		);
		assert.equal(
			(await req('POST', '/api/app/ofertas/lote', { acao: 'apagar', ids: [id] }, dono)).status,
			400
		);
		const ana = (
			await req('POST', '/api/collections/users/auth-with-password', {
				identity: 'ana@teste.com',
				password: 'senha-123456'
			})
		).json.token;
		assert.equal(
			(await req('POST', '/api/app/ofertas/lote', { acao: 'excluir', ids: [comPost.oferta] }, ana))
				.status,
			403
		);
		assert.equal((await req('POST', '/api/app/pesquisa', {}, ana)).status, 403);
	}
);

await passo(
	'Amazon: Creators API (token LwA), importa por link, busca, pesquisa, link com tag e conferência',
	async () => {
		const ctl = (x) =>
			fetch('http://127.0.0.1:8787/_controle', { method: 'POST', body: JSON.stringify(x) });
		await ctl({ amazon: [], amazonTokens: 0, amazonInvalido: false, amazonPreco: 89.9 });
		const sem = await req('POST', '/api/app/plataformas/amazon/testar', {}, dono);
		assert.equal(sem.status, 400);
		assert.match(sem.json.message, /Credential ID/);

		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		assert.equal(cfg.amazon_versao, '3.1', 'versão padrão (Américas)');
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ amazon_credential_id: 'amzn-cred', amazon_tag: 'loja-20' },
			dono
		);
		await req('POST', '/api/app/segredos', { amazon_secret: 'errado' }, dono);
		const ruim = await req('POST', '/api/app/plataformas/amazon/testar', {}, dono);
		assert.equal(ruim.status, 400);
		assert.match(ruim.json.message, /recusou a credencial/);
		await req('POST', '/api/app/segredos', { amazon_secret: 'amzn-segredo' }, dono);
		const pl = await req('GET', '/api/app/plataformas', null, dono);
		assert.equal(pl.json.find((x) => x.id === 'amazon').configurada, true);
		const ok = await req('POST', '/api/app/plataformas/amazon/testar', {}, dono);
		assert.equal(ok.status, 200, ok.txt);
		assert.match(ok.json.exemplo, /Fone Bluetooth Amazon Basics/);

		// importa por link: ASIN do /dp/, preço da oferta vencedora (buy box), desconto e fim da oferta relâmpago
		const imp = await req(
			'POST',
			'/api/app/ofertas/importar',
			{
				url: 'https://www.amazon.com.br/Echo-Dot-5a-gera%C3%A7%C3%A3o/dp/B0ECHODOT1/ref=sr_1_1?tag=outro-20'
			},
			dono
		);
		assert.equal(imp.status, 200, imp.txt);
		const of = (await req('GET', `/api/collections/ofertas/records/${imp.json.id}`, null, dono))
			.json;
		assert.equal(of.plataforma, 'amazon');
		assert.equal(of.item_id, 'B0ECHODOT1');
		assert.equal(of.preco, 89.9, 'preço do vendedor da buy box, não do outro');
		assert.equal(of.preco_de, 399);
		assert.equal(Math.round(of.desconto), 77);
		assert.equal(of.avaliacao, 4.6);
		assert.equal(of.loja, 'Amazon.com.br');
		assert.equal(of.loja_oficial, true, 'vendido pela Amazon');
		assert.ok(of.oferta_fim.startsWith('2099'), 'fim da oferta relâmpago');
		let est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const chamada = est.amazon.find((x) => x.url.endsWith('/getItems'));
		assert.equal(chamada.mp, 'www.amazon.com.br');
		assert.deepEqual(chamada.body.itemIds, ['B0ECHODOT1']);
		assert.ok(chamada.body.resources.includes('offersV2.listings.price'));
		assert.equal(est.amazonTokens, 2, 'um token recusado + um aceito; depois reaproveita o token');

		// busca manual (só com palavra; item sem oferta fica de fora)
		const bus = await req(
			'POST',
			'/api/app/ofertas/buscar',
			{ plataforma: 'amazon', palavra: 'fone', desconto_min: 0, comissao_min: 0, minimo: 2 },
			dono
		);
		assert.equal(bus.status, 200, bus.txt);
		assert.equal(bus.json.novas + bus.json.atualizadas + bus.json.ignoradas, 2, bus.txt);
		est = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		const sb = est.amazon.filter((x) => x.url.endsWith('/searchItems')).pop();
		assert.equal(sb.body.keywords, 'fone');
		assert.equal(sb.body.itemCount, 10);
		assert.equal(sb.body.partnerTag, 'loja-20');

		// pesquisa avançada: Amazon na mesma tabela, sem comissão (null)
		const pq = await req(
			'POST',
			'/api/app/pesquisa',
			{ lojas: ['amazon'], palavra: 'cafeteira', comissao_min: 50 },
			dono
		);
		assert.equal(pq.status, 200, pq.txt);
		const caf = pq.json.itens.find((o) => o.item_id === 'B0AMZCAFE2');
		assert.ok(caf, 'comissão mínima não barra quem não informa comissão');
		assert.equal(caf.comissao_taxa, null);
		const semPalavra = await req('POST', '/api/app/pesquisa', { lojas: ['amazon'] }, dono);
		assert.match(semPalavra.json.avisos.join(' '), /palavra-chave/);

		// link de afiliado: /dp/ASIN?tag=… (troca a tag de outra pessoa)
		const ag = await req(
			'POST',
			'/api/app/posts/agendar',
			{ oferta: imp.json.id, grupos: [grupoVip.id], quando: '2098-03-01T12:00:00Z', forcar: true },
			dono
		);
		assert.equal(ag.status, 200, ag.txt);
		const link = (
			await req(
				'GET',
				'/api/collections/links/records?filter=' + encodeURIComponent(`oferta="${imp.json.id}"`),
				null,
				dono
			)
		).json.items[0];
		assert.equal(link.destino, 'https://www.amazon.com.br/dp/B0ECHODOT1?tag=loja-20');
		await req('POST', `/api/app/posts/${ag.json.criados[0].id}/acao`, { acao: 'cancelar' }, dono);

		// atualizar: preço novo; produto que saiu da Amazon → erro claro
		await ctl({ amazonPreco: 79.9 });
		const at = await req('POST', `/api/app/ofertas/${imp.json.id}/atualizar`, {}, dono);
		assert.equal(at.status, 200, at.txt);
		assert.equal(
			(await req('GET', `/api/collections/ofertas/records/${imp.json.id}`, null, dono)).json.preco,
			79.9
		);
		const sumiu = await req(
			'POST',
			'/api/app/ofertas/importar',
			{ url: 'https://www.amazon.com.br/dp/B0SUMIU000' },
			dono
		);
		assert.equal(sumiu.status, 400);
		assert.match(sumiu.json.message, /sem oferta|indisponível/);

		// conta sem acesso à API (sem vendas qualificadas): mensagem explica
		await ctl({ amazonInvalido: true });
		const inv = await req('POST', '/api/app/plataformas/amazon/testar', {}, dono);
		assert.equal(inv.status, 400);
		assert.match(inv.json.message, /vendas qualificadas/);
		await ctl({ amazonInvalido: false });
	}
);

await passo(
	'agente de IA: simula sem gravar (IA falhou → regras), executa e enche a fila sozinho',
	async () => {
		const cfg = (await req('GET', '/api/collections/configuracoes/records', null, dono)).json
			.items[0];
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{
				ia_provedor: 'claude',
				ia_ativa: true,
				ia_limite_mes: 0,
				agente_desconto_min: 0,
				agente_comissao_min: 0,
				agente_horizonte_horas: 12,
				agente_max_posts: 4,
				agente_max_buscas: 1,
				agente_repetir_dias: 0,
				agente_instrucoes: 'Prefira produtos baratos.',
				agente_modelo: 'claude-sonnet-5-5'
			},
			dono
		);
		await req('POST', '/api/app/segredos', { ia_key: 'sk-teste' }, dono);
		// fila vazia em todos os canais
		const listarAgendados = async () =>
			(
				await req(
					'GET',
					'/api/collections/posts/records?perPage=500&filter=' +
						encodeURIComponent('status="agendado"'),
					null,
					dono
				)
			).json.items;
		for (const post of await listarAgendados())
			await req('POST', `/api/app/posts/${post.id}/acao`, { acao: 'cancelar' }, dono);
		const contarPosts = async () =>
			(await req('GET', '/api/collections/posts/records?perPage=1', null, dono)).json.totalItems;
		const execucoes = async () =>
			(
				await req(
					'GET',
					'/api/collections/agente_execucoes/records?sort=-created&perPage=5',
					null,
					dono
				)
			).json;
		const esperarExecucao = async (antes) => {
			for (let i = 0; i < 90; i++) {
				const r = await execucoes();
				if (r.totalItems > antes) return r.items[0];
				await new Promise((ok) => setTimeout(ok, 1000));
			}
			throw new Error('o agente não rodou em 90 s');
		};

		const sit = await req('GET', '/api/app/agente', null, dono);
		assert.equal(sit.status, 200, sit.txt);
		assert.ok(sit.json.canais.length >= 1, 'canais com categoria de destino');
		assert.ok(
			sit.json.canais.every((c) => c.horas === 0),
			'fila vazia'
		);
		assert.equal(sit.json.com_ia, true);

		// 1. simulação, com a IA respondendo lixo → segue pelas regras e não grava nada
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ agenteIaQuebrada: true, agenteIa: [] })
		});
		const postsAntes = await contarPosts();
		const n0 = (await execucoes()).totalItems;
		const pedido = await req('POST', '/api/app/agente/rodar', { modo: 'simular' }, dono);
		assert.equal(pedido.status, 200, pedido.txt);
		const sim = await esperarExecucao(n0);
		assert.equal(sim.modo, 'simular');
		assert.equal(sim.gatilho, 'manual');
		assert.ok(['ok', 'parcial'].includes(sim.status), JSON.stringify(sim));
		assert.ok(sim.agendados >= 1, 'simulação mostra o que agendaria: ' + sim.resumo);
		assert.ok(
			sim.passos.some((x) => x.etapa === 'ia' && /regras/.test(x.texto)),
			'IA fora do formato → regras'
		);
		assert.equal(await contarPosts(), postsAntes, 'simulação não grava posts');

		// 2. execução de verdade, com a IA escolhendo
		await fetch('http://127.0.0.1:8787/_controle', {
			method: 'POST',
			body: JSON.stringify({ agenteIaQuebrada: false, agenteIa: [] })
		});
		const n1 = (await execucoes()).totalItems;
		await req('POST', '/api/app/agente/rodar', { modo: 'executar' }, dono);
		const ex = await esperarExecucao(n1);
		assert.equal(ex.modo, 'executar');
		assert.ok(['ok', 'parcial'].includes(ex.status), JSON.stringify(ex));
		assert.ok(ex.agendados >= 1 && ex.agendados <= 4, 'respeita o máximo de posts: ' + ex.resumo);
		assert.ok(ex.chamadas_ia >= 1);
		const estado = await (await fetch('http://127.0.0.1:8787/_estado')).json();
		assert.ok(estado.agenteIa.includes('escolher'), 'IA ordenou as candidatas');
		const ia = estado.ia.filter((x) => JSON.stringify(x.body).includes('[tarefa:'));
		assert.match(JSON.stringify(ia[0].body.system || ''), /Prefira produtos baratos/);
		assert.ok(
			ia.every((x) => x.body.model === 'claude-sonnet-5-5'),
			'agente usa o modelo próprio'
		);
		assert.equal(
			(await req('GET', '/api/app/agente', null, dono)).json.modelo_agente,
			'claude-sonnet-5-5'
		);
		const agendados = await listarAgendados();
		assert.equal(agendados.length, ex.agendados);
		assert.ok(
			agendados.every((x) => x.criado_por === ''),
			'posts automáticos'
		);
		const depois = await req('GET', '/api/app/agente', null, dono);
		assert.ok(
			depois.json.canais.some((c) => c.horas > 0),
			'fila coberta'
		);

		// diário só para a equipe; pedir execução exige poder editar
		assert.equal(
			(await req('GET', '/api/collections/agente_execucoes/records')).json.totalItems,
			0,
			'sem login não vê o diário'
		);
		// cancelar o único post de uma oferta → ela volta para "Novas"
		const unico = agendados.find(
			(x) => agendados.filter((y) => y.oferta === x.oferta).length === 1
		);
		const outrosDaOferta = unico
			? (
					await req(
						'GET',
						'/api/collections/posts/records?perPage=1&filter=' +
							encodeURIComponent(
								`oferta="${unico.oferta}" && id!="${unico.id}" && (status="agendado" || status="enviando" || status="enviado")`
							),
						null,
						dono
					)
				).json.totalItems
			: 1;
		if (unico && !outrosDaOferta) {
			const rc = await req('POST', `/api/app/posts/${unico.id}/acao`, { acao: 'cancelar' }, dono);
			assert.equal(rc.json.voltou_para_novas, true, rc.txt);
			const of = await req('GET', `/api/collections/ofertas/records/${unico.oferta}`, null, dono);
			assert.equal(of.json.status, 'nova');
		}
		for (const post of agendados)
			if (post !== unico)
				await req('POST', `/api/app/posts/${post.id}/acao`, { acao: 'cancelar' }, dono);
		await req(
			'PATCH',
			`/api/collections/configuracoes/records/${cfg.id}`,
			{ agente_modelo: '' },
			dono
		);
	}
);

await passo('IA pessoal: token, MCP (Claude/ChatGPT/Gemini) e REST', async () => {
	// cria o token (aparece uma vez só; no banco fica só o hash)
	const c = await req('POST', '/api/app/api-tokens', { nome: 'Meu Claude' }, dono);
	assert.equal(c.status, 200, c.txt);
	const tk = c.json.token;
	assert.match(tk, /^afh_[A-Za-z0-9]{40}$/);
	const lista = await req('GET', '/api/collections/api_tokens/records', null, dono);
	assert.equal(lista.json.items.length, 1);
	assert.equal(lista.json.items[0].hash, undefined, 'hash não sai na API');
	assert.equal(lista.json.items[0].prefixo, tk.slice(0, 10));

	const mcp = async (corpo, caminho = `/mcp/${tk}`, auth) => {
		const r = await fetch(API + caminho, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				...(auth ? { Authorization: auth } : {})
			},
			body: JSON.stringify(corpo)
		});
		const txt = await r.text();
		return { status: r.status, json: txt ? JSON.parse(txt) : null };
	};
	let id = 0;
	const chamar = async (name, args = {}, caminho, auth) => {
		const r = await mcp(
			{ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } },
			caminho,
			auth
		);
		assert.equal(r.status, 200, JSON.stringify(r.json));
		return r.json.result;
	};

	// sem token / token errado
	assert.equal((await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, '/mcp')).status, 401);
	assert.equal(
		(await mcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, '/mcp/afh_' + 'x'.repeat(40))).status,
		401
	);

	// aperto de mão
	const ini = await mcp({
		jsonrpc: '2.0',
		id: 0,
		method: 'initialize',
		params: {
			protocolVersion: '2025-06-18',
			capabilities: {},
			clientInfo: { name: 't', version: '1' }
		}
	});
	assert.equal(ini.status, 200);
	assert.equal(ini.json.result.protocolVersion, '2025-06-18');
	assert.ok(ini.json.result.capabilities.tools);
	assert.equal(
		(await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' })).status,
		202,
		'notificação: sem corpo'
	);
	// token no cabeçalho também vale (Gemini CLI, Claude Code)
	const lst = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, '/mcp', `Bearer ${tk}`);
	const nomes = lst.json.result.tools.map((t) => t.name);
	for (const n of ['resumo', 'listar_ofertas', 'categorizar', 'agendar', 'ver_fila', 'acao_post'])
		assert.ok(nomes.includes(n), n);
	assert.ok(lst.json.result.tools.every((t) => t.inputSchema?.type === 'object'));

	const res = await chamar('resumo');
	assert.equal(res.isError, false);
	assert.ok(JSON.parse(res.content[0].text));

	// categorizar + agendar + ver na fila + cancelar
	const cats = (await chamar('listar_categorias')).structuredContent.categorias;
	assert.ok(cats.length);
	const postsVip = (
		await req(
			'GET',
			'/api/collections/posts/records?perPage=500&fields=oferta&filter=' +
				encodeURIComponent(`grupo="${grupoVip.id}"`),
			null,
			dono
		)
	).json.items.map((p) => p.oferta);
	const ofs = (await chamar('listar_ofertas', { status: 'todas', limite: 50 })).structuredContent;
	assert.ok(ofs.total >= ofs.mostrando && ofs.mostrando > 0, JSON.stringify(ofs).slice(0, 300));
	const livre = ofs.ofertas.find((o) => !postsVip.includes(o.id) && o.status !== 'descartada');
	assert.ok(livre, 'alguma oferta sem post no VIP');
	const cat = await chamar('categorizar', { oferta_ids: [livre.id], categoria_id: cats[0].id });
	assert.equal(cat.isError, false, cat.content[0].text);
	assert.equal(
		(await req('GET', `/api/collections/ofertas/records/${livre.id}`, null, dono)).json.categoria,
		cats[0].id
	);
	const prev = await chamar('previa_post', { oferta_id: livre.id });
	assert.equal(prev.isError, false, prev.content[0].text);
	const ag = await chamar('agendar', { oferta_id: livre.id, canal_ids: [grupoVip.id] });
	assert.equal(ag.isError, false, ag.content[0].text);
	const postIa = ag.structuredContent.criados[0];
	assert.ok(postIa?.post_id, ag.content[0].text);
	const p = (await req('GET', `/api/collections/posts/records/${postIa.post_id}`, null, dono)).json;
	assert.equal(p.status, 'agendado');
	assert.equal(
		p.criado_por,
		(await req('POST', '/api/collections/users/auth-refresh', null, dono)).json.record.id
	);
	const fila = (await chamar('ver_fila', { canal_id: grupoVip.id, limite: 50 })).structuredContent;
	assert.ok(
		fila.posts.some((x) => x.id === postIa.post_id),
		'post aparece na fila'
	);
	const canc = await chamar('acao_post', { post_id: postIa.post_id, acao: 'cancelar' });
	assert.equal(canc.isError, false, canc.content[0].text);
	assert.equal(
		(await req('GET', `/api/collections/posts/records/${postIa.post_id}`, null, dono)).json.status,
		'cancelado'
	);
	// cancelado volta para a fila (pela IA e pela tela), no horário original se ainda der
	const antes = (await req('GET', `/api/collections/posts/records/${postIa.post_id}`, null, dono))
		.json;
	const volta = await chamar('acao_post', { post_id: postIa.post_id, acao: 'voltar_para_fila' });
	assert.equal(volta.isError, false, volta.content[0].text);
	const pVolta = (await req('GET', `/api/collections/posts/records/${postIa.post_id}`, null, dono))
		.json;
	assert.equal(pVolta.status, 'agendado');
	assert.equal(pVolta.cancelado_em, '');
	if (new Date(antes.agendado_para.replace(' ', 'T')) > new Date(Date.now() + 120000)) {
		// volta no horário original (no máximo uns minutos depois, pelo arredondamento do intervalo)
		const dif =
			new Date(pVolta.agendado_para.replace(' ', 'T')) -
			new Date(antes.agendado_para.replace(' ', 'T'));
		assert.ok(dif >= 0 && dif <= 5 * 60000, `${antes.agendado_para} → ${pVolta.agendado_para}`);
	}
	const deNovo = await req(
		'POST',
		`/api/app/posts/${postIa.post_id}/acao`,
		{ acao: 'restaurar' },
		dono
	);
	assert.equal(deNovo.status, 400, 'só cancelado volta para a fila');
	await req('POST', `/api/app/posts/${postIa.post_id}/acao`, { acao: 'cancelar' }, dono);
	const pelaTela = await req(
		'POST',
		`/api/app/posts/${postIa.post_id}/acao`,
		{ acao: 'restaurar' },
		dono
	);
	assert.equal(pelaTela.status, 200, pelaTela.txt);
	assert.ok(pelaTela.json.agendado_para);
	// seleção na Programação: reagendar vários a partir de um horário e cancelar vários
	await req('POST', `/api/app/posts/${postIa.post_id}/acao`, { acao: 'restaurar' }, dono);
	const dep = new Date();
	dep.setDate(dep.getDate() + 2);
	dep.setHours(10, 0, 0, 0);
	const reag = await req(
		'POST',
		'/api/app/posts/lote-acao',
		{ ids: [postIa.post_id], acao: 'reagendar', a_partir: dep.toISOString() },
		dono
	);
	assert.equal(reag.status, 200, reag.txt);
	assert.equal(reag.json.feitos, 1, reag.txt);
	const pReag = (await req('GET', `/api/collections/posts/records/${postIa.post_id}`, null, dono))
		.json;
	assert.ok(
		new Date(pReag.agendado_para.replace(' ', 'T')) >= dep,
		'reagendado para depois do horário pedido: ' + pReag.agendado_para
	);
	const canc2 = await req(
		'POST',
		'/api/app/posts/lote-acao',
		{ ids: [postIa.post_id, 'naoexiste12345'], acao: 'cancelar', motivo: 'dia errado' },
		dono
	);
	assert.equal(canc2.status, 200, canc2.txt);
	assert.equal(canc2.json.feitos, 1);
	assert.equal(
		(await req('GET', `/api/collections/posts/records/${postIa.post_id}`, null, dono)).json.status,
		'cancelado'
	);
	assert.equal(
		(
			await req(
				'POST',
				'/api/app/posts/lote-acao',
				{ ids: [postIa.post_id], acao: 'cancelar' },
				dono
			)
		).status,
		400,
		'nada na fila entre os selecionados'
	);
	// erro de ferramenta volta como resultado legível (a IA corrige sozinha)
	const errado = await chamar('ver_oferta', { oferta_id: 'naoexiste12345' });
	assert.equal(errado.isError, true);

	// REST + OpenAPI (GPT personalizado, n8n…)
	const oa = await req('GET', '/api/ia/openapi.json');
	assert.equal(oa.status, 200);
	assert.ok(oa.json.paths['/api/ia/agendar'].post.operationId === 'agendar');
	assert.equal(oa.json.components.securitySchemes.token.scheme, 'bearer');
	const rest = await req('POST', '/api/ia/listar_categorias', {}, `Bearer ${tk}`);
	assert.equal(rest.status, 200, rest.txt);
	assert.ok(rest.json.categorias.length);
	assert.equal(
		(await req('POST', '/api/ia/listar_categorias', {}, 'Bearer afh_errado')).status,
		401
	);
	assert.equal((await req('POST', '/api/ia/nao_existe', {}, `Bearer ${tk}`)).status, 404);

	// analista: só ferramentas de consulta
	const ana = (
		await req('POST', '/api/collections/users/auth-with-password', {
			identity: 'ana@teste.com',
			password: 'senha-123456'
		})
	).json.token;
	const tkAna = (await req('POST', '/api/app/api-tokens', {}, ana)).json.token;
	const lstAna = await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, `/mcp/${tkAna}`);
	const nomesAna = lstAna.json.result.tools.map((t) => t.name);
	assert.ok(nomesAna.includes('listar_ofertas'));
	assert.ok(!nomesAna.includes('agendar') && !nomesAna.includes('categorizar'));
	assert.equal((await chamar('agendar', { oferta_id: livre.id }, `/mcp/${tkAna}`)).isError, true);
	assert.equal(
		(await req('POST', '/api/ia/agendar', { oferta_id: livre.id }, `Bearer ${tkAna}`)).status,
		403
	);
	// cada um só vê os próprios tokens
	assert.equal(
		(await req('GET', '/api/collections/api_tokens/records', null, ana)).json.items.length,
		1
	);

	// revogar corta na hora
	assert.equal(
		(await req('DELETE', `/api/collections/api_tokens/records/${c.json.id}`, null, dono)).status,
		204
	);
	assert.equal((await mcp({ jsonrpc: '2.0', id: 9, method: 'ping' })).status, 401);
});

await passo('histórico registra quem fez o quê (só o dono vê)', async () => {
	for (const a of [
		'post.agendar',
		'usuario.criar',
		'oferta.importar',
		'whatsapp.sincronizar',
		'config.segredo',
		'api_token'
	]) {
		const r = await req(
			'GET',
			'/api/collections/auditoria/records?perPage=1&filter=' + encodeURIComponent(`acao="${a}"`),
			null,
			dono
		);
		assert.ok(r.json.totalItems > 0, a);
	}
});

console.log('\nTudo certo.');
fim(0);
