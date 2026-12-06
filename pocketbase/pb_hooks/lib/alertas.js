/// <reference path="../../pb_data/types.d.ts" />

/**
 * Alertas de preço da vitrine.
 *
 * 1. O visitante entra com o Google (coleção `clientes`).
 * 2. Informa o WhatsApp e confirma com um código enviado pelo próprio WhatsApp
 *    (ninguém cadastra o número de outra pessoa).
 * 3. Cola o link de um produto: vira um `alerta` com o preço daquele momento.
 * 4. O cron confere os preços (uma consulta por produto, mesmo com vários
 *    clientes observando) e, quando cair o mínimo configurado (ou chegar no
 *    preço que o cliente pediu), gera o link de afiliado (Sub ID "alerta") e
 *    avisa pelo WhatsApp. Depois do aviso, só avisa de novo se cair mais.
 */

const MENSAGEM_PADRAO =
	'🔔 Oi, {nome}! O produto que você está de olho baixou de preço:\n\n*{titulo}*\n\nDe ~{preco_antes}~ por *{preco}* ({queda}% a menos)\n\n👉 {link}\n\n_Preço e estoque podem mudar a qualquer momento._\nPara parar de receber: {vitrine}';

const HORAS_ENTRE_AVISOS = 12;
const CODIGO_MINUTOS = 15;
const CODIGOS_POR_HORA = 3;

function util() {
	return require(`${__hooks}/lib/util.js`);
}

/** Liga/desliga: config + plano + Google configurado. */
function disponivel(app) {
	const cfg = util().config(app);
	if (!cfg.getBool('alertas_ativo')) return false;
	if (!require(`${__hooks}/lib/plano.js`).atual().alertas) return false;
	return googleConfigurado(app);
}

function googleConfigurado(app) {
	try {
		const col = app.findCollectionByNameOrId('clientes');
		const o = col.oauth2;
		if (!o || !o.enabled) return false;
		const lista = o.providers || [];
		for (let i = 0; i < lista.length; i++) if (lista[i].name === 'google' && lista[i].clientId) return true;
	} catch (_) {}
	return false;
}

/** Liga o login com Google na coleção `clientes`. Sem secret novo, mantém o atual. */
function configurarGoogle(app, clientId, clientSecret) {
	const col = app.findCollectionByNameOrId('clientes');
	clientId = String(clientId || '').trim();
	clientSecret = String(clientSecret || '').trim();
	let secretAtual = '';
	try {
		const lista = col.oauth2.providers || [];
		for (let i = 0; i < lista.length; i++) if (lista[i].name === 'google') secretAtual = lista[i].clientSecret || '';
	} catch (_) {}
	const secret = clientSecret || secretAtual;
	if (clientId && !secret) throw new BadRequestError('Informe o Client Secret do Google.');
	unmarshal(
		{
			oauth2: {
				enabled: !!clientId,
				mappedFields: { name: 'name', avatarURL: 'avatar' },
				providers: clientId ? [{ name: 'google', clientId: clientId, clientSecret: secret }] : []
			}
		},
		col
	);
	app.save(col);
	const cfg = util().config(app);
	cfg.set('google_client_id', clientId);
	app.save(cfg);
}

/** "(11) 98765-4321" → "5511987654321". Só números do Brasil (com DDD). */
function normalizarNumero(entrada) {
	let d = String(entrada || '').replace(/\D/g, '');
	if (d.length === 10 || d.length === 11) d = '55' + d;
	if (!/^55\d{10,11}$/.test(d)) throw new BadRequestError('Informe o WhatsApp com DDD, ex.: (11) 98765-4321.');
	return d;
}

function hashCodigo(cliente, codigo) {
	return $security.sha256(cliente.id + ':' + codigo);
}

/** Passo 1: guarda o número pendente e manda o código pelo WhatsApp. */
function enviarCodigo(app, cliente, numero, aceite) {
	const u = util();
	if (!aceite) throw new BadRequestError('Marque que aceita receber os avisos no WhatsApp.');
	const digitos = normalizarNumero(numero);
	const agora = Date.now();
	const janela = u.lerData(cliente, 'codigos_janela');
	let enviados = cliente.getInt('codigos_enviados');
	if (!janela || agora - janela.getTime() > 3600000) {
		enviados = 0;
		cliente.set('codigos_janela', u.dataPB(agora));
	}
	if (enviados >= CODIGOS_POR_HORA) throw new BadRequestError('Muitos códigos pedidos. Tente de novo daqui a uma hora.');

	const waha = require(`${__hooks}/lib/waha.js`);
	const chat = waha.chatDoNumero(app, digitos);
	if (!chat) throw new BadRequestError('Esse número não tem WhatsApp. Confira o DDD e os dígitos.');

	const codigo = $security.randomStringWithAlphabet(6, '0123456789');
	const nome = u.config(app).getString('nome_empresa') || 'Ofertas';
	try {
		waha.enviarTexto(app, chat, `Seu código de confirmação do *${nome}* é: *${codigo}*\n\nVale por ${CODIGO_MINUTOS} minutos. Se não foi você, ignore esta mensagem.`);
	} catch (err) {
		throw new BadRequestError(String((err && err.message) || 'Não consegui enviar o código pelo WhatsApp.'));
	}

	cliente.set('whatsapp_pendente', digitos);
	cliente.set('whatsapp_chat_pendente', chat);
	cliente.set('codigo_hash', hashCodigo(cliente, codigo));
	cliente.set('codigo_expira', u.dataPB(agora + CODIGO_MINUTOS * 60000));
	cliente.set('codigo_tentativas', 0);
	cliente.set('codigos_enviados', enviados + 1);
	app.save(cliente);
	return { enviado: true, numero: mascarar(digitos) };
}

/** Passo 2: confere o código e confirma o número. */
function confirmarCodigo(app, cliente, codigo) {
	const u = util();
	codigo = String(codigo || '').replace(/\D/g, '');
	if (!cliente.getString('codigo_hash')) throw new BadRequestError('Peça um código primeiro.');
	const expira = u.lerData(cliente, 'codigo_expira');
	if (!expira || expira.getTime() < Date.now()) throw new BadRequestError('Código vencido. Peça outro.');
	if (cliente.getInt('codigo_tentativas') >= 5) throw new BadRequestError('Muitas tentativas. Peça outro código.');
	if (hashCodigo(cliente, codigo) !== cliente.getString('codigo_hash')) {
		cliente.set('codigo_tentativas', cliente.getInt('codigo_tentativas') + 1);
		app.save(cliente);
		throw new BadRequestError('Código incorreto.');
	}
	cliente.set('whatsapp', cliente.getString('whatsapp_pendente'));
	cliente.set('whatsapp_chat', cliente.getString('whatsapp_chat_pendente'));
	cliente.set('whatsapp_verificado', true);
	cliente.set('aceite_em', u.dataPB(Date.now()));
	cliente.set('whatsapp_pendente', '');
	cliente.set('whatsapp_chat_pendente', '');
	cliente.set('codigo_hash', '');
	app.save(cliente);
	return perfil(cliente);
}

function mascarar(d) {
	d = String(d || '');
	if (d.length < 8) return d;
	return `(${d.slice(2, 4)}) ${'•'.repeat(Math.max(0, d.length - 8))}${d.slice(-4)}`;
}

function perfil(cliente) {
	return {
		id: cliente.id,
		nome: cliente.getString('name'),
		email: cliente.getString('email'),
		avatar: cliente.getString('avatar'),
		whatsapp: mascarar(cliente.getString('whatsapp')),
		whatsapp_verificado: cliente.getBool('whatsapp_verificado')
	};
}

/** Passo 3: começa a observar um produto pelo link (ou pelo produto escolhido na vitrine). */
function criar(app, cliente, url, precoAlvo, item) {
	const u = util();
	if (!cliente.getBool('whatsapp_verificado')) throw new BadRequestError('Confirme seu WhatsApp antes.');
	const cfg = u.config(app);
	const max = cfg.getInt('alerta_max_cliente') || 10;
	const ja = app.findRecordsByFilter('alertas', 'cliente = {:c}', '', 200, 0, { c: cliente.id });
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const plat = item ? item.plataforma : reg.detectar(url);
	if (plat !== 'shopee' && plat !== 'mercadolivre') throw new BadRequestError('Por enquanto: links da Shopee ou do Mercado Livre.');
	if (plat === 'mercadolivre' && !require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(app)) throw new BadRequestError('Por enquanto só links da Shopee.');
	let dados;
	if (item) {
		const v = require(`${__hooks}/lib/vitrine.js`);
		v.validar(plat, item.item_id, item.shop_id);
		dados = v.aoVivo(app, plat, item.item_id, item.shop_id);
		if (!dados) throw new BadRequestError('Este produto não está mais disponível na loja.');
	} else dados = reg.obter(plat).importarPorLink(app, url);
	for (const a of ja) {
		if (a.getString('item_id') === String(dados.item_id) && a.getString('plataforma') === dados.plataforma) {
			throw new BadRequestError('Você já está de olho neste produto.');
		}
	}
	if (ja.length >= max) throw new BadRequestError(`Você pode observar até ${max} produtos. Remova algum para adicionar outro.`);
	const alvo = Number(precoAlvo || 0);
	if (alvo < 0 || (alvo > 0 && alvo >= Number(dados.preco || 0))) {
		throw new BadRequestError('O preço desejado precisa ser menor que o preço de agora.');
	}
	const a = new Record(app.findCollectionByNameOrId('alertas'));
	a.set('cliente', cliente.id);
	a.set('plataforma', dados.plataforma);
	a.set('item_id', String(dados.item_id));
	a.set('shop_id', String(dados.shop_id || ''));
	a.set('link_produto', dados.link_produto || '');
	a.set('titulo', dados.titulo || '');
	a.set('imagem_url', dados.imagem_url || '');
	a.set('preco_inicial', dados.preco);
	a.set('preco_atual', dados.preco);
	a.set('menor_preco', dados.preco);
	a.set('preco_referencia', dados.preco);
	a.set('preco_alvo', alvo);
	a.set('avisos', 0);
	a.set('status', 'ativo');
	a.set('verificado_em', u.dataPB(Date.now()));
	app.save(a);
	return a;
}

/** Decide se o preço novo merece aviso. */
function deveAvisar(alerta, preco, quedaMin) {
	if (!(preco > 0)) return false;
	const ref = alerta.getFloat('preco_referencia') || alerta.getFloat('preco_inicial');
	const caiu = preco <= ref * (1 - quedaMin / 100);
	const alvo = alerta.getFloat('preco_alvo');
	if (alvo > 0) return preco <= alvo && (alerta.getInt('avisos') === 0 || caiu);
	return caiu;
}

function montarMensagem(app, cfg, cliente, alerta, preco, link) {
	const u = util();
	const antes = alerta.getFloat('preco_inicial');
	const queda = antes > 0 ? Math.max(0, Math.round((1 - preco / antes) * 100)) : 0;
	const base = u.linkBase(app);
	const campos = {
		nome: (cliente.getString('name') || '').split(' ')[0] || 'tudo bem',
		titulo: alerta.getString('titulo'),
		preco: u.brl(preco),
		preco_antes: u.brl(antes),
		queda: String(queda),
		link: link,
		vitrine: base ? base + '/vitrine' : ''
	};
	const modelo = cfg.getString('alerta_mensagem').trim() || MENSAGEM_PADRAO;
	return modelo.replace(/\{(\w+)\}/g, (m, k) => (campos[k] !== undefined ? campos[k] : m));
}

function dentroDaJanela(cfg) {
	const u = util();
	const agora = new Date();
	const m = agora.getHours() * 60 + agora.getMinutes();
	const ini = u.minutosDe(cfg.getString('envio_inicio'), 8 * 60);
	const fim = u.minutosDe(cfg.getString('envio_fim'), 22 * 60);
	return ini <= fim ? m >= ini && m <= fim : m >= ini || m <= fim;
}

/**
 * Confere os preços dos alertas ativos. Uma consulta por produto; avisos só
 * dentro do horário de envio. Devolve { conferidos, avisados, erros }.
 */
function verificar(app, opcoes) {
	opcoes = opcoes || {};
	const u = util();
	const cfg = u.config(app);
	const out = { conferidos: 0, avisados: 0, erros: 0 };
	if (!cfg.getBool('alertas_ativo') || !require(`${__hooks}/lib/plano.js`).atual().alertas) return out;
	const quedaMin = cfg.getInt('alerta_queda_min') || 10;
	const podeAvisar = dentroDaJanela(cfg);
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const waha = require(`${__hooks}/lib/waha.js`);

	const lista = app.findRecordsByFilter('alertas', "status = 'ativo' || status = 'indisponivel'", 'verificado_em', opcoes.limite || 300, 0);
	const precos = {}; // item → dados (ou null)
	const links = {};
	let enviados = 0;
	for (const a of lista) {
		const chave = a.getString('plataforma') + ':' + a.getString('item_id');
		if (!(chave in precos)) {
			try {
				precos[chave] = reg.obter(a.getString('plataforma')).produtoOuNulo(app, a.getString('item_id'), a.getString('shop_id'));
				out.conferidos++;
			} catch (err) {
				precos[chave] = undefined; // falha da API: tenta na próxima rodada
				out.erros++;
			}
		}
		const dados = precos[chave];
		if (dados === undefined) continue;
		a.set('verificado_em', u.dataPB(Date.now()));
		if (!dados) {
			a.set('status', 'indisponivel');
			a.set('erro', 'Saiu do programa de afiliados ou da loja.');
			app.save(a);
			continue;
		}
		const preco = Number(dados.preco || 0);
		a.set('status', 'ativo');
		a.set('erro', '');
		a.set('preco_atual', preco);
		if (dados.imagem_url) a.set('imagem_url', dados.imagem_url);
		if (preco > 0 && (!a.getFloat('menor_preco') || preco < a.getFloat('menor_preco'))) a.set('menor_preco', preco);
		// voltou a subir: a referência acompanha (sem passar do preço inicial), para avisar numa nova queda
		if (preco > a.getFloat('preco_referencia')) a.set('preco_referencia', Math.min(preco, a.getFloat('preco_inicial')));

		const ultimo = u.lerData(a, 'ultimo_aviso');
		const descansou = !ultimo || Date.now() - ultimo.getTime() >= HORAS_ENTRE_AVISOS * 3600000;
		if (podeAvisar && descansou && deveAvisar(a, preco, quedaMin)) {
			let cliente = null;
			try {
				cliente = app.findRecordById('clientes', a.getString('cliente'));
			} catch (_) {}
			if (cliente && cliente.getBool('whatsapp_verificado') && !cliente.getBool('bloqueado') && cliente.getString('whatsapp_chat')) {
				try {
					if (!links[chave]) links[chave] = reg.obter(a.getString('plataforma')).gerarLinkAfiliado(app, a.getString('link_produto') || dados.link_produto, ['alerta']);
					if (enviados > 0) sleep(u.aleatorioEntre(2000, 5000)); // não dispara tudo de uma vez
					waha.enviarTexto(app, cliente.getString('whatsapp_chat'), montarMensagem(app, cfg, cliente, a, preco, links[chave]));
					enviados++;
					a.set('avisos', a.getInt('avisos') + 1);
					a.set('ultimo_aviso', u.dataPB(Date.now()));
					a.set('ultimo_preco_avisado', preco);
					a.set('preco_referencia', preco);
					out.avisados++;
				} catch (err) {
					a.set('erro', String(err && err.message ? err.message : err).slice(0, 400));
					out.erros++;
				}
			}
		}
		app.save(a);
	}
	return out;
}

module.exports = { disponivel, googleConfigurado, configurarGoogle, normalizarNumero, enviarCodigo, confirmarCodigo, perfil, criar, deveAvisar, verificar, MENSAGEM_PADRAO };
