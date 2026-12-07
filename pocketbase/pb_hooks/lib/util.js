/// <reference path="../../pb_data/types.d.ts" />

/**
 * Utilidades compartilhadas pelos hooks (configuração, segredos, auditoria,
 * permissões, datas e formatação).
 */

function config(app) {
	const recs = app.findRecordsByFilter('configuracoes', '', '', 1, 0);
	if (!recs.length) throw new BadRequestError('Configuração não encontrada.');
	return recs[0];
}

/**
 * Grava só alguns campos da configuração (UPDATE direto), sem regravar o registro inteiro.
 * Evita perder o que outra requisição gravou no meio do caminho (ex.: pedido do agente
 * feito enquanto a execução anterior termina). Só para campos texto/data/bool simples.
 */
function gravarConfig(app, campos) {
	const id = config(app).id;
	const nomes = Object.keys(campos);
	const params = { id: id };
	const sets = nomes.map((n, i) => {
		params['v' + i] = campos[n];
		return '[[' + n + ']] = {:v' + i + '}';
	});
	app.db().newQuery('UPDATE configuracoes SET ' + sets.join(', ') + ' WHERE id = {:id}').bind(params).execute();
}

function segredo(app, chave) {
	try {
		return app.findFirstRecordByFilter('segredos', 'chave = {:c}', { c: chave }).getString('valor');
	} catch (_) {
		return '';
	}
}

function salvarSegredo(app, chave, valor) {
	let rec;
	try {
		rec = app.findFirstRecordByFilter('segredos', 'chave = {:c}', { c: chave });
	} catch (_) {
		rec = new Record(app.findCollectionByNameOrId('segredos'));
		rec.set('chave', chave);
	}
	rec.set('valor', valor || '');
	app.save(rec);
}

function auditar(app, usuarioId, acao, descricao, alvo) {
	try {
		const r = new Record(app.findCollectionByNameOrId('auditoria'));
		r.set('usuario', usuarioId || '');
		r.set('acao', acao);
		r.set('descricao', String(descricao || '').slice(0, 1000));
		r.set('alvo', alvo || '');
		app.save(r);
	} catch (err) {
		console.log('[auditoria] falhou:', err);
	}
}

/** Exige usuário logado, ativo e com um dos papéis. Devolve o registro do usuário. */
function exigir(e, papeis) {
	const u = e.auth;
	if (!u || u.collection().name !== 'users') throw new UnauthorizedError('Faça login.');
	if (!u.getBool('ativo')) throw new ForbiddenError('Conta desativada.');
	if (papeis && papeis.length && papeis.indexOf(u.getString('role')) < 0) {
		throw new ForbiddenError('Seu perfil não permite esta ação.');
	}
	return u;
}

function corpo(e) {
	try {
		return e.requestInfo().body || {};
	} catch (_) {
		return {};
	}
}

/** Data → formato aceito pelos campos date do PocketBase. */
function dataPB(d) {
	return new Date(d).toISOString().replace('T', ' ');
}

/** Lê um campo date do PocketBase como Date (ou null). */
function lerData(rec, campo) {
	const s = rec.getString(campo);
	if (!s) return null;
	const d = new Date(s.replace(' ', 'T'));
	return isNaN(d.getTime()) ? null : d;
}

function brl(n) {
	const v = Number(n || 0);
	const [int, dec] = v.toFixed(2).split('.');
	return 'R$ ' + int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + dec;
}

const ALFABETO = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function codigo(n) {
	return $security.randomStringWithAlphabet(n || 7, ALFABETO);
}

function aleatorioEntre(min, max) {
	min = Math.max(0, Number(min || 0));
	max = Math.max(min, Number(max || 0));
	return min + Math.floor(Math.random() * (max - min + 1));
}

/** Converte "HH:MM" em minutos do dia. */
function minutosDe(hhmm, padrao) {
	const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ''));
	if (!m) return padrao;
	return Number(m[1]) * 60 + Number(m[2]);
}

function linkBase(app) {
	const cfg = config(app);
	const base = cfg.getString('link_base') || $os.getenv('APP_ORIGIN') || '';
	return base.replace(/\/+$/, '');
}

/** ?reserva=1 (ou corpo {reserva:true}) → sessão do número reserva; senão a principal. */
function sessaoPedida(e) {
	let reserva = false;
	try {
		reserva = e.request.url.query().get('reserva') === '1' || !!(corpo(e).reserva);
	} catch (_) {}
	if (!reserva) return '';
	const nome = config(e.app).getString('waha_sessao_reserva').trim();
	if (!nome) throw new BadRequestError('Número reserva não está ligado.');
	return nome;
}

/**
 * `$app` confiável para os crons.
 *
 * O PocketBase reaproveita as VMs dos hooks (pool) e, ao rodar um hook de registro,
 * faz `$app = e.app` na VM. Se o hook rodou dentro de uma transação (ex.: onRecordCreate
 * de posts durante a simulação do agente, que roda numa transação sempre desfeita),
 * a VM fica com `$app` = transação já encerrada. Rotas e hooks trocam o `$app` ao
 * começar, mas o cronAdd não: o próximo cron que pegar essa VM falha com
 * "sql: transaction has already been committed or rolled back".
 *
 * guardarAppBase() roda no carregamento dos hooks (crons.pb.js), quando `$app` é o
 * app de verdade; appDoCron() vai no início de cada cron e devolve o `$app` ao normal.
 */
const CHAVE_APP_BASE = 'app_base';

function guardarAppBase(app) {
	app.store().set(CHAVE_APP_BASE, app);
}

function appDoCron() {
	if ($app.isTransactional()) {
		const base = $app.store().get(CHAVE_APP_BASE);
		if (base) $app = base;
	}
	return $app;
}

module.exports = {
	guardarAppBase,
	appDoCron,
	sessaoPedida,
	config,
	gravarConfig,
	segredo,
	salvarSegredo,
	auditar,
	exigir,
	corpo,
	dataPB,
	lerData,
	brl,
	codigo,
	aleatorioEntre,
	minutosDe,
	linkBase
};
