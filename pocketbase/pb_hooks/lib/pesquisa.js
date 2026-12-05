/// <reference path="../../pb_data/types.d.ts" />

/**
 * Pesquisa avançada (tela "Pesquisa"): consulta as lojas como um banco de
 * produtos, com várias condições ao mesmo tempo, sem gravar nada. A equipe
 * marca o que quer e importa (e agenda) só isso.
 */

const MAX_RESULTADOS = 500;
const MAX_IMPORTAR = 100;

function n(v) {
	const x = Number(v);
	return isFinite(x) ? x : 0;
}

/** Lojas configuradas nesta conta (mesma regra de /api/app/plataformas). */
function lojasProntas(app) {
	const u = require(`${__hooks}/lib/util.js`);
	const cfg = u.config(app);
	const lojas = [];
	if (cfg.getString('shopee_app_id') && u.segredo(app, 'shopee_secret')) lojas.push('shopee');
	if (require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(app) && cfg.getString('ml_matt_word')) lojas.push('mercadolivre');
	if (require(`${__hooks}/lib/plataformas/amazon.js`).configurada(app)) lojas.push('amazon');
	return lojas;
}

/** A oferta passa nas condições? Dado que a loja não informa (null) não barra. */
function passa(o, c, agora, fimDoDia) {
	if (n(c.desconto_min) && n(o.desconto) < n(c.desconto_min)) return false;
	if (n(c.preco_min) && n(o.preco) < n(c.preco_min)) return false;
	if (n(c.preco_max) && n(o.preco) > n(c.preco_max)) return false;
	if (n(c.comissao_min) && o.comissao_taxa !== null && o.comissao_taxa !== undefined && n(o.comissao_taxa) < n(c.comissao_min)) return false;
	if (n(c.comissao_valor_min) && o.comissao_valor !== null && o.comissao_valor !== undefined && n(o.comissao_valor) < n(c.comissao_valor_min)) return false;
	if (n(c.vendas_min) && o.vendas !== null && o.vendas !== undefined && n(o.vendas) < n(c.vendas_min)) return false;
	if (n(c.nota_min) && o.avaliacao !== null && o.avaliacao !== undefined && n(o.avaliacao) < n(c.nota_min)) return false;
	if (c.so_oficiais && !o.loja_oficial) return false;
	if (c.frete_gratis && o.plataforma === 'mercadolivre' && !o.frete_gratis) return false;
	if (c.termina_hoje && !(o.oferta_fim && o.oferta_fim > agora && o.oferta_fim <= fimDoDia)) return false;
	if (c.excluir_palavras) {
		const t = semAcento(o.titulo);
		for (const p of c.excluir_palavras) if (p && t.indexOf(p) >= 0) return false;
	}
	return true;
}

function semAcento(s) {
	return require(`${__hooks}/lib/ofertas.js`).semAcento(String(s || '').toLowerCase());
}

/**
 * Condições (todas opcionais, menos palavra para o Mercado Livre):
 *   lojas[], palavra, shopee_cat, ordem, paginas (1–10), preco_min, preco_max,
 *   desconto_min, comissao_min (%), comissao_valor_min (R$), vendas_min, nota_min,
 *   so_oficiais, frete_gratis, termina_hoje, excluir (palavras separadas por vírgula),
 *   so_novos (esconde o que já está na base).
 */
function pesquisar(app, c) {
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const prontas = lojasProntas(app);
	const pedidas = (Array.isArray(c.lojas) && c.lojas.length ? c.lojas : prontas).filter((l) => prontas.indexOf(l) >= 0);
	if (!pedidas.length) throw new BadRequestError('Nenhuma loja configurada para pesquisar. Ligue a Shopee, o Mercado Livre ou a Amazon em Configurações.');
	const palavra = String(c.palavra || '').trim().slice(0, 80);
	const catShopee = /^\d+$/.test(String(c.shopee_cat || '')) ? String(c.shopee_cat) : '';
	const ordem = ['relevancia', 'mais_vendidos', 'maior_comissao', 'menor_preco'].indexOf(c.ordem) >= 0 ? c.ordem : 'relevancia';
	const paginas = Math.min(10, Math.max(1, Math.round(n(c.paginas) || 3)));
	const cond = Object.assign({}, c, {
		excluir_palavras: String(c.excluir || '')
			.split(/[,\n]/)
			.map((x) => semAcento(x.trim()))
			.filter(Boolean)
	});
	const agora = Date.now();
	const fim = new Date();
	fim.setHours(23, 59, 59, 999);

	const avisos = [];
	const lojas = {};
	const lista = [];
	const vistos = {};
	let analisadas = 0;
	let porNome = false;
	for (const loja of pedidas) {
		const plat = reg.obter(loja);
		const info = { analisadas: 0, encontradas: 0, erro: '' };
		lojas[loja] = info;
		if (loja !== 'shopee' && !palavra) {
			info.erro = `${loja === 'amazon' ? 'A Amazon' : 'O Mercado Livre'} só pesquisa com palavra-chave.`;
			avisos.push(info.erro);
			continue;
		}
		// o Mercado Livre consulta o preço de cada produto: menos páginas para não demorar demais
		const maxPg = loja === 'mercadolivre' ? Math.min(paginas, 3) : paginas;
		const infoCat = loja === 'shopee' && catShopee ? plat.infoCategoria(catShopee) : null;
		for (let pg = 1; pg <= maxPg; pg++) {
			let r;
			try {
				r = plat.buscarOfertas(app, {
					palavra,
					ordem,
					pagina: pg,
					limite: loja === 'shopee' ? 50 : 20,
					categoria: loja === 'shopee' ? catShopee : '',
					nomeCategoria: infoCat ? infoCat.nome : ''
				});
			} catch (err) {
				const msg = String((err && err.message) || err).slice(0, 200);
				if (pg === 1) {
					info.erro = msg;
					avisos.push(`${loja === 'shopee' ? 'Shopee' : 'Mercado Livre'}: ${msg}`);
				} else console.log('[pesquisa]', loja, 'parou na página', pg, msg);
				break;
			}
			if (r.filtroPorNome) porNome = true;
			for (const o of r.ofertas || []) {
				const k = `${o.plataforma}:${o.item_id}`;
				if (vistos[k]) continue;
				vistos[k] = true;
				info.analisadas++;
				analisadas++;
				if (passa(o, cond, agora, fim.getTime())) {
					info.encontradas++;
					lista.push(o);
				}
			}
			if (!r.temMais) break;
		}
	}

	// o que já está na base (status) e a categoria sugerida do app
	const cats = {};
	const saida = [];
	for (const o of lista) {
		let existe = null;
		try {
			existe = app.findFirstRecordByFilter('ofertas', 'plataforma = {:p} && item_id = {:i}', { p: o.plataforma, i: o.item_id });
		} catch (_) {}
		if (existe && c.so_novos) continue;
		const cat = existe && existe.getString('categoria') ? existe.getString('categoria') : ofertas.categoriaAutomatica(app, o.titulo, o.shopee_cats) || '';
		if (cat && cats[cat] === undefined) {
			try {
				cats[cat] = app.findRecordById('categorias', cat).getString('nome');
			} catch (_) {
				cats[cat] = '';
			}
		}
		const x = Object.assign({}, o, {
			categoria: cat,
			categoria_nome: cats[cat] || '',
			ja_existe: existe ? existe.getString('status') : '',
			oferta_id: existe ? existe.id : ''
		});
		delete x.shopee_cats;
		delete x.link_oferta;
		saida.push(x);
		if (saida.length >= MAX_RESULTADOS) break;
	}
	return { total: saida.length, analisadas, lojas, avisos, categoria_por_nome: porNome, limite: MAX_RESULTADOS, itens: saida };
}

/**
 * Grava os itens escolhidos (consulta cada um de novo na loja, para o preço
 * estar certo). Itens já descartados voltam para "Novas": a pessoa escolheu.
 * `categoria` (opcional) vale para todos; senão a de cada item.
 */
function importar(app, user, itens, opcoes) {
	opcoes = opcoes || {};
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const lista = Array.isArray(itens) ? itens : [];
	if (!lista.length) throw new BadRequestError('Marque ao menos um produto.');
	if (lista.length > MAX_IMPORTAR) throw new BadRequestError(`Importe no máximo ${MAX_IMPORTAR} produtos por vez (você marcou ${lista.length}).`);
	const ID = /^[A-Za-z0-9_-]{1,40}$/;
	let catGeral = '';
	if (opcoes.categoria) {
		try {
			catGeral = app.findRecordById('categorias', String(opcoes.categoria)).id;
		} catch (_) {
			throw new BadRequestError('Categoria não encontrada.');
		}
	}
	const ids = [];
	const avisos = [];
	let novas = 0;
	for (const it of lista) {
		const p = String((it && it.plataforma) || '');
		const item = String((it && it.item_id) || '');
		const shop = String((it && it.shop_id) || '');
		if ((p !== 'shopee' && p !== 'mercadolivre' && p !== 'amazon') || !ID.test(item) || (shop && !ID.test(shop))) {
			avisos.push(`Item inválido: ${item.slice(0, 40)}`);
			continue;
		}
		try {
			const dados = reg.obter(p).produtoOuNulo(app, item, shop);
			if (!dados) {
				avisos.push(`${String(it.titulo || item).slice(0, 60)}: a loja não confirmou o produto agora.`);
				continue;
			}
			let cat = catGeral;
			if (!cat && it.categoria) {
				try {
					cat = app.findRecordById('categorias', String(it.categoria)).id;
				} catch (_) {}
			}
			const r = ofertas.gravar(app, dados, { origem: 'busca', palavra: String(opcoes.palavra || 'pesquisa avançada').slice(0, 80), usuario: user.id, categoria: cat, status: 'nova' });
			let mudou = false;
			if (!r.nova && r.rec.getString('status') === 'descartada') {
				r.rec.set('status', 'nova');
				mudou = true;
			}
			if (!r.nova && cat && (catGeral || !r.rec.getString('categoria'))) {
				r.rec.set('categoria', cat);
				mudou = true;
			}
			if (mudou) app.save(r.rec);
			if (r.nova) novas++;
			ids.push(r.rec.id);
		} catch (err) {
			avisos.push(`${String(it.titulo || item).slice(0, 60)}: ${String((err && err.message) || err).slice(0, 150)}`);
		}
	}
	return { ids, novas, atualizadas: ids.length - novas, avisos };
}

module.exports = { pesquisar, importar, lojasProntas, MAX_IMPORTAR };
