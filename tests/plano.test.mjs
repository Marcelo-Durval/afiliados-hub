/**
 * Limites do plano (variáveis PLANO_* que o SaaS Hub põe no .env).
 *   npm run test:plano
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { iniciar as iniciarMock } from './mock-servicos.mjs';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORTA = 8192;
const API = `http://127.0.0.1:${PORTA}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afiliados-plano-'));
const mock = await iniciarMock();
const pb = spawn(
	process.env.PB_BIN || 'pocketbase',
	[
		'serve',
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
			PLANO_NOME: 'Básico',
			PLANO_MAX_CANAIS: '1',
			PLANO_MAX_USUARIOS: '2',
			PLANO_MAX_POSTS_DIA: '30',
			PLANO_AUTOMATICO: '0',
			PLANO_VENDAS: '0',
			PLANO_RESERVA: '0'
		},
		stdio: 'ignore'
	}
);
const fim = (c) => {
	pb.kill();
	mock.close();
	fs.rmSync(dir, { recursive: true, force: true });
	process.exit(c);
};
for (let i = 0; i < 50; i++) {
	try {
		if ((await fetch(API + '/api/health')).ok) break;
	} catch {}
	await new Promise((r) => setTimeout(r, 200));
}
const req = async (m, p, b, t) => {
	const r = await fetch(API + p, {
		method: m,
		headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: t } : {}) },
		body: b ? JSON.stringify(b) : undefined
	});
	const txt = await r.text();
	let json = null;
	try {
		json = JSON.parse(txt);
	} catch {}
	return { status: r.status, json, txt };
};
try {
	const t = (
		await req('POST', '/api/collections/users/auth-with-password', {
			identity: 'dono@afiliados.local',
			password: 'teste1234'
		})
	).json.token;
	const info = (await req('GET', '/api/app/info', null, t)).json;
	assert.equal(info.plano.nome, 'Básico');
	assert.equal(info.plano.max_canais, 1);
	assert.equal(info.plano.automatico, false);

	// canais: o 1º entra ativo, o 2º entra desativado e não dá para ativar
	await req('POST', '/api/app/whatsapp/sincronizar', null, t);
	const gs = (await req('GET', '/api/collections/grupos/records?sort=nome', null, t)).json.items;
	assert.equal(
		(await req('PATCH', `/api/collections/grupos/records/${gs[0].id}`, { ativo: true }, t)).status,
		200
	);
	const seg = await req('PATCH', `/api/collections/grupos/records/${gs[1].id}`, { ativo: true }, t);
	assert.equal(seg.status, 400);
	assert.match(seg.json.message, /permite 1 canal/);
	const canal = await req(
		'POST',
		'/api/app/whatsapp/canal',
		{ link: 'https://whatsapp.com/channel/0029VaPromo123' },
		t
	);
	assert.equal(canal.json.ativo, false, 'canal novo entra desativado quando estoura o plano');

	// usuários: dono + 1
	const novo = (email) =>
		req(
			'POST',
			'/api/collections/users/records',
			{
				email,
				password: 'senha-123456',
				passwordConfirm: 'senha-123456',
				role: 'editor',
				ativo: true
			},
			t
		);
	assert.equal((await novo('a@x.com')).status, 200);
	const extra = await novo('b@x.com');
	assert.equal(extra.status, 400);
	assert.match(extra.json.message, /permite 2 usuário/);

	// recursos fora do plano
	assert.equal((await req('POST', '/api/app/vendas/sincronizar', {}, t)).status, 403);
	assert.equal((await req('POST', '/api/app/whatsapp/reserva', { ligar: true }, t)).status, 403);
	console.log('✓ limites do plano respeitados');
	fim(0);
} catch (err) {
	console.error(err);
	fim(1);
}
