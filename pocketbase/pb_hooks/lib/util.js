/// <reference path="../../pb_data/types.d.ts" />

/**
 * Utilidades compartilhadas pelos hooks (configuração, segredos, auditoria,
 * permissões, datas e formatação).
 */

/**
 * O PocketBase troca o `$app` global pelo `e.app` de cada evento. Evento disparado dentro de
 * uma transação (ex.: simulação do agente) deixa o `$app` daquela VM apontando para a
 * transação — que depois fecha. Um cron que cair nessa VM falharia com "transaction has
 * already been committed or rolled back". Chamado no começo de cada cron: volta para o app principal.
 */
function curarApp() {
	try {
		if (!$app.isTransactional()) return true;
		const principal = $app.store().get('app_principal');
		if (principal && !principal.isTransactional()) {
			$app = principal; // eslint-disable-line no-global-assign
			console.log('[app] cron pegou uma VM presa numa transação encerrada — voltou para o app principal');
			return true;
		}
	} catch (_) {}
	return false;
}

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

/**
 * Período dos relatórios: ?periodo=hoje|ontem (dia do calendário, horário do
 * servidor) ou ?dias=N (últimos N dias até agora). Devolve { dias, periodo, desde, ate } em formato PB.
 */
function periodo(e, padrao) {
	const q = e.request.url.query();
	const nome = String(q.get('periodo') || '');
	if (nome === 'hoje' || nome === 'ontem') {
		const ini = new Date();
		ini.setHours(0, 0, 0, 0);
		if (nome === 'ontem') ini.setDate(ini.getDate() - 1);
		const fim = new Date(ini);
		fim.setDate(fim.getDate() + 1);
		return { dias: 1, periodo: nome, desde: dataPB(ini), ate: dataPB(fim) };
	}
	const dias = Math.min(90, Math.max(1, Number(q.get('dias') || padrao || 30)));
	return { dias: dias, periodo: '', desde: dataPB(Date.now() - dias * 86400000), ate: '9999-12-31 00:00:00.000Z' };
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

module.exports = { periodo, curarApp,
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
