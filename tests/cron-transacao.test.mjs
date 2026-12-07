/**
 * Crons com `$app` de transação encerrada (falha intermitente do agente).
 *
 *   npm run test:cron
 *
 * O PocketBase reaproveita as VMs dos hooks e, ao rodar um hook de registro, faz
 * `$app = e.app`. Quando esse hook roda dentro de uma transação (ex.: onRecordCreate
 * de posts na simulação do agente), a VM fica com `$app` = transação já encerrada, e o
 * cronAdd não troca o `$app`: o próximo cron nessa VM falhava com "sql: transaction has
 * already been committed or rolled back" (o agente não rodava).
 *
 * Aqui o pool tem 1 VM e uma rota só do teste deixa essa VM no mesmo estado. Os crons
 * de todo minuto (despacho, agente, demo) disputam a VM; o teste espera o agente rodar
 * um pedido e mais uma virada de minuto, e exige que nenhum cron tenha dado esse erro.
 * Leva uns 2 minutos.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { iniciar as iniciarMock } from './mock-servicos.mjs';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORTA = 8193;
const API = `http://127.0.0.1:${PORTA}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afiliados-cron-'));
const hooks = path.join(dir, 'pb_hooks');
fs.cpSync(`${RAIZ}/pocketbase/pb_hooks`, hooks, { recursive: true });
fs.writeFileSync(
	path.join(hooks, 'zz_teste.pb.js'),
	`// só no teste: deixa a VM com $app de uma transação já encerrada
routerAdd('POST', '/api/teste/vazar-transacao', (e) => {
	$app.runInTransaction((tx) => {
		$app = tx;
	});
	return e.json(200, { ok: true, transacao: $app.isTransactional() });
});
`
);

const mock = await iniciarMock();
const pb = spawn(
	process.env.PB_BIN || 'pocketbase',
	[
		'serve',
		'--hooksPool=1',
		`--http=127.0.0.1:${PORTA}`,
		`--dir=${dir}/pb_data`,
		`--migrationsDir=${RAIZ}/pocketbase/pb_migrations`,
		`--hooksDir=${hooks}`
	],
	{
		env: {
			...process.env,
			TZ: 'America/Sao_Paulo',
			SHOPEE_API_URL: 'http://127.0.0.1:8787/graphql',
			WAHA_URL: 'http://127.0.0.1:8787',
			WAHA_API_KEY: 'chave-waha'
		},
		stdio: ['ignore', 'pipe', 'pipe']
	}
);
let log = '';
pb.stdout.on('data', (d) => (log += d));
pb.stderr.on('data', (d) => (log += d));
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
const ERRO_TX = 'transaction has already been committed or rolled back';
try {
	const t = (
		await req('POST', '/api/collections/users/auth-with-password', {
			identity: 'dono@afiliados.local',
			password: 'teste1234'
		})
	).json.token;
	const execucoes = async () =>
		(await req('GET', '/api/collections/agente_execucoes/records?sort=-created&perPage=1', null, t))
			.json;
	const antes = (await execucoes()).totalItems;
	const pedido = await req('POST', '/api/app/agente/rodar', { modo: 'simular' }, t);
	assert.equal(pedido.status, 200, pedido.txt);
	// depois do pedido (rotas JS trocam o $app ao começar): a única VM fica com a transação morta
	const vaz = await req('POST', '/api/teste/vazar-transacao', null, t);
	assert.equal(vaz.status, 200, vaz.txt);
	assert.equal(vaz.json.transacao, true);

	let exec = null;
	for (let i = 0; i < 150 && !exec; i++) {
		const r = await execucoes();
		if (r.totalItems > antes) exec = r.items[0];
		else await new Promise((ok) => setTimeout(ok, 1000));
	}
	assert.ok(exec, 'o agente não rodou o pedido em 150 s');
	assert.equal(exec.gatilho, 'manual');
	// mais uma virada de minuto: a VM continua disputada pelos crons
	await new Promise((ok) => setTimeout(ok, (61 - new Date().getSeconds()) * 1000 + 3000));
	assert.ok(!log.includes(ERRO_TX), 'cron usou $app de transação encerrada:\n' + log);
	console.log('✓ crons recuperam o $app depois de uma transação encerrada');
	fim(0);
} catch (err) {
	console.error(err);
	console.error('--- log do PocketBase ---\n' + log);
	fim(1);
}
