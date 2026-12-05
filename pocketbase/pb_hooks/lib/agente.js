/// <reference path="../../pb_data/types.d.ts" />

/**
 * Agente de IA (operador da fila).
 *
 * A cada execução:
 *   1. Diagnóstico — até quando a fila de cada canal está coberta. Se todos
 *      os canais têm post para as próximas `agente_horizonte_horas`, para aqui
 *      (sem gastar IA nem API das lojas).
 *   2. Estoque — ofertas da base que servem para cada canal com falta
 *      (categoria do canal, filtros mínimos, sem repetir no canal dentro de
 *      `agente_repetir_dias`). Novas (nunca enviadas) têm preferência.
 *   3. Busca — se o estoque não basta, a IA escolhe palavras-chave para as
 *      categorias com falta e o agente busca nas lojas (até `agente_max_buscas`).
 *   4. Categorização — ofertas novas sem categoria: a IA classifica.
 *   5. Seleção e agenda — a IA ordena as candidatas de cada canal (seguindo as
 *      instruções do afiliado) e o agente agenda no próximo horário livre até
 *      cobrir o horizonte, respeitando o limite diário e a trava de repetição.
 *
 * Sem chave de IA (ou se a IA falhar) o agente segue com regras: palavras da
 * categoria, categoria automática e nota (score). Modo "simular": faz o
 * diagnóstico e mostra o que faria, sem gravar nada.
 * Tudo fica registrado em `agente_execucoes` (diário).
 */

const u = () => require(`${__hooks}/lib/util.js`);
const TRAVA_MIN = 30;

function n(v) {
	const x = Number(v);
	return isFinite(x) ? x : 0;
}

function parametros(cfg) {
	return {
		intervalo: Math.min(24, Math.max(1, cfg.getInt('agente_intervalo_horas') || 3)),
		horizonte: Math.min(72, Math.max(2, cfg.getInt('agente_horizonte_horas') || 12)),
		maxPosts: Math.min(200, Math.max(1, cfg.getInt('agente_max_posts') || 30)),
		maxBuscas: Math.min(20, Math.max(0, cfg.getInt('agente_max_buscas'))),
		descontoMin: cfg.getFloat('agente_desconto_min'),
		comissaoMin: cfg.getFloat('agente_comissao_min'),
		repetirDias: Math.max(0, cfg.getInt('agente_repetir_dias')),
		textoIa: cfg.getBool('agente_texto_ia'),
		instrucoes: cfg.getString('agente_instrucoes').trim().slice(0, 2000),
		// modelo só do agente (vazio = o mesmo das legendas)
		modelo: cfg.getString('agente_modelo').trim()
	};
}

/** Canais ativos que recebem de alguma categoria ativa: { id, nome, rec, cats: [{id,nome,palavras}] }. */
function canais(app) {
	const mapa = {};
	for (const c of app.findRecordsByFilter('categorias', 'ativa = true', 'nome', 200, 0)) {
		const destinos = c.get('destinos') || [];
		for (const gid of Array.isArray(destinos) ? destinos : []) {
			if (!gid) continue;
			if (!mapa[gid]) {
				let g;
				try {
					g = app.findRecordById('grupos', gid);
				} catch (_) {
					continue;
				}
				if (!g.getBool('ativo')) continue;
				mapa[gid] = { id: gid, nome: g.getString('nome') || g.getString('chat_id'), rec: g, cats: [] };
			}
			mapa[gid].cats.push({ id: c.id, nome: c.getString('nome'), palavras: c.getString('busca_palavras') });
		}
	}
	return Object.keys(mapa).map((k) => mapa[k]);
}

/** Até quando a fila do canal está coberta (último post agendado no futuro; sem nada = agora). */
function coberturaAte(app, gid) {
	const agora = new Date();
	const r = app.findRecordsByFilter("posts", "grupo = {:g} && (status = 'agendado' || status = 'enviando') && agendado_para >= {:d}", '-agendado_para', 1, 0, {
		g: gid,
		d: u().dataPB(agora)
	});
	return r.length ? u().lerData(r[0], 'agendado_para').getTime() : agora.getTime();
}

/** Quantos posts, mais ou menos, cobrem `horas` neste canal (para pedir candidatas suficientes). */
function postsParaHoras(app, canal, cfg, horas) {
	const fila = require(`${__hooks}/lib/fila.js`);
	const horarios = fila.lerHorarios(canal.rec.getString('horarios') || cfg.getString('envio_horarios'));
	if (horarios.length) return Math.max(1, Math.ceil((horarios.length * horas) / 24));
	const doCanal = canal.rec.getInt('intervalo_min') > 0;
	const min = doCanal ? canal.rec.getInt('intervalo_min') : cfg.getInt('envio_intervalo_min') || 20;
	const max = Math.max(min, (doCanal ? canal.rec.getInt('intervalo_max') : cfg.getInt('envio_intervalo_max')) || min);
	const ini = u().minutosDe(cfg.getString('envio_inicio'), 8 * 60);
	const fim = u().minutosDe(cfg.getString('envio_fim'), 22 * 60);
	const janela = (fim > ini ? fim - ini : 1440 - ini + fim) / 1440; // parte do dia em que envia
	return Math.max(1, Math.ceil((horas * 60 * janela) / ((min + max) / 2)));
}

/** Ofertas da base que servem para o canal (melhores primeiro; nunca enviadas antes). */
function estoque(app, canal, p, jaUsadas) {
	const U = u();
	const agora = Date.now();
	const params = { dm: p.descontoMin, rec: U.dataPB(agora - 21 * 86400000) };
	const fc = canal.cats.map((c, i) => {
		params['c' + i] = c.id;
		return `categoria = {:c${i}}`;
	});
	if (!fc.length) return [];
	const lista = app.findRecordsByFilter('ofertas', `status != 'descartada' && (${fc.join(' || ')}) && desconto >= {:dm} && updated >= {:rec}`, '-score', 400, 0, params);
	// já no canal (agendada ou enviada dentro da janela de repetição) não volta
	const noCanal = {};
	const desde = U.dataPB(agora - Math.max(p.repetirDias, 0) * 86400000 - 3600000);
	for (const post of app.findRecordsByFilter("posts", "grupo = {:g} && status != 'cancelado' && status != 'erro' && (agendado_para >= {:d} || status = 'agendado')", '', 5000, 0, { g: canal.id, d: desde })) {
		noCanal[post.getString('oferta')] = true;
	}
	const out = [];
	for (const o of lista) {
		if (noCanal[o.id] || jaUsadas[o.id + ':' + canal.id]) continue;
		if (o.getString('plataforma') === 'shopee' && o.getFloat('comissao_taxa') < p.comissaoMin) continue;
		const fim = U.lerData(o, 'oferta_fim');
		if (fim && fim.getTime() < agora + 3600000) continue; // promoção acabando/acabada
		out.push(o);
	}
	// novas (nunca agendadas em canal nenhum) primeiro
	const enviadas = {};
	if (out.length) {
		const ids = out.slice(0, 200).map((o) => o.id);
		const pr = {};
		const f = ids.map((id, i) => {
			pr['o' + i] = id;
			return `oferta = {:o${i}}`;
		});
		for (const post of app.findRecordsByFilter('posts', `status != 'cancelado' && (${f.join(' || ')})`, '', 5000, 0, pr)) enviadas[post.getString('oferta')] = true;
	}
	out.sort((a, b) => (enviadas[a.id] ? 1 : 0) - (enviadas[b.id] ? 1 : 0) || b.getFloat('score') - a.getFloat('score'));
	return out.map((o) => ({ rec: o, nova: !enviadas[o.id] }));
}

function resumoOferta(o) {
	const ml = o.getString('plataforma') !== 'shopee'; // ML e Amazon não informam comissão/vendas
	return {
		id: o.id,
		titulo: o.getString('titulo').slice(0, 90),
		preco: o.getFloat('preco'),
		desconto: Math.round(o.getFloat('desconto')),
		comissao_rs: ml ? null : o.getFloat('comissao_valor'),
		vendas: ml ? null : o.getInt('vendas'),
		nota: ml ? null : o.getFloat('avaliacao'),
		queda_pct: o.getFloat('queda_pct') || 0,
		loja: o.getString('plataforma')
	};
}

const SISTEMA = [
	'Você é o operador de um canal de ofertas de afiliados (Shopee e Mercado Livre) no WhatsApp, no Brasil.',
	'Seu trabalho: manter a fila de posts de cada canal sempre com boas promoções, escolhendo produtos que vendem',
	'(bom desconto, boa comissão, muitas vendas, boa nota, preço que caiu) e variados (não repita o mesmo tipo de produto em sequência).',
	'Siga as instruções do afiliado quando houver.'
].join(' ');

function sistema(p) {
	return SISTEMA + (p.instrucoes ? `\nInstruções do afiliado: ${p.instrucoes}` : '');
}

/** Executa um ciclo do agente. gatilho: agenda | urgente | manual. */
function executar(app, gatilho, modoForcado) {
	const U = u();
	const cfg = U.config(app);
	const p = parametros(cfg);
	const modo = modoForcado === 'simular' || modoForcado === 'executar' ? modoForcado : cfg.getString('agente_modo') === 'simular' ? 'simular' : 'executar';
	const simular = modo === 'simular';
	const ia = require(`${__hooks}/lib/ia.js`);
	const comIa = ia.temChave(app) && require(`${__hooks}/lib/plano.js`).atual().ia;
	const t0 = Date.now();
	const passos = [];
	const log = (etapa, texto, extra) => passos.push(Object.assign({ etapa, texto: String(texto).slice(0, 600), em: new Date().toISOString() }, extra || {}));
	const tot = { buscas: 0, novas: 0, categorizadas: 0, agendados: 0, chamadas_ia: 0 };
	const iaJson = (rotulo, prompt) => {
		if (!comIa) return null;
		tot.chamadas_ia++;
		try {
			return ia.perguntarJson(app, sistema(p), prompt, p.modelo);
		} catch (err) {
			log('ia', `IA indisponível em "${rotulo}" (${String((err && err.message) || err).slice(0, 200)}) — segui pelas regras.`);
			return null;
		}
	};
	let erro = '';
	const faltas = [];
	try {
		if (!comIa) log('inicio', 'Sem IA configurada (ou fora do plano): sigo pelas regras — palavras das categorias, categoria automática e nota das ofertas.');
		if (simular) log('inicio', 'Modo simulação: vou mostrar o que faria, sem gravar ofertas nem posts.');

		// 1. diagnóstico
		const lista = canais(app);
		if (!lista.length) {
			log('diagnostico', 'Nenhum canal ativo recebe de categoria ativa. Ligue um canal em WhatsApp e escolha o destino das categorias.');
			return fechar(app, gatilho, modo, 'nada', 'Sem canais configurados.', passos, tot, t0, '');
		}
		const agora = Date.now();
		const alvo = agora + p.horizonte * 3600000;
		for (const c of lista) {
			c.ate = coberturaAte(app, c.id);
			c.horas = Math.max(0, (c.ate - agora) / 3600000);
			c.precisa = c.ate < alvo ? postsParaHoras(app, c, cfg, (alvo - c.ate) / 3600000) : 0;
		}
		log(
			'diagnostico',
			lista.map((c) => `${c.nome}: fila coberta por ${c.horas.toFixed(1)}h${c.precisa ? ` (faltam ~${c.precisa} post(s) para ${p.horizonte}h)` : ' ✓'}`).join(' · ')
		);
		const comFalta = lista.filter((c) => c.precisa > 0);
		if (!comFalta.length) {
			return fechar(app, gatilho, modo, 'nada', `Fila coberta em todos os ${lista.length} canal(is) para as próximas ${p.horizonte}h.`, passos, tot, t0, '');
		}

		// 2. estoque
		const usadas = {};
		const faltaEstoque = [];
		for (const c of comFalta) {
			c.estoque = estoque(app, c, p, usadas);
			if (c.estoque.length < Math.ceil(c.precisa * 1.5)) faltaEstoque.push(c);
		}
		log('estoque', comFalta.map((c) => `${c.nome}: ${c.estoque.length} oferta(s) disponíveis na base`).join(' · '));

		// 3. busca nas lojas para as categorias com pouco estoque
		const novasIds = [];
		if (faltaEstoque.length && p.maxBuscas > 0) {
			const cats = {};
			for (const c of faltaEstoque) for (const k of c.cats) cats[k.id] = k;
			const catLista = Object.keys(cats).map((k) => cats[k]);
			let buscas = [];
			const resp = iaJson(
				'palavras de busca',
				'[tarefa:palavras]\nEscolha palavras-chave curtas (1 a 4 palavras, como uma pessoa digitaria na busca da Shopee) para achar boas promoções ' +
					`para estas categorias. No máximo ${p.maxBuscas} buscas no total, distribuídas entre as categorias. Varie em relação às palavras já cadastradas.\n` +
					JSON.stringify(
						catLista.map((k) => ({ categoria: k.id, nome: k.nome, palavras_cadastradas: k.palavras.split(/[\n,]/).map((x) => x.trim()).filter(Boolean).slice(0, 10), mais_vendidos: maisVendidos(app, k.id) }))
					) +
					'\nFormato: {"buscas":[{"categoria":"<id>","palavra":"..."}]}'
			);
			if (resp && Array.isArray(resp.buscas)) {
				buscas = resp.buscas
					.filter((b) => b && cats[b.categoria] && typeof b.palavra === 'string' && b.palavra.trim())
					.map((b) => ({ categoria: b.categoria, palavra: b.palavra.trim().slice(0, 60) }));
			}
			if (!buscas.length) buscas = palavrasPorRegra(app, catLista, p.maxBuscas);
			buscas = buscas.slice(0, p.maxBuscas);
			const r = buscarNasLojas(app, cfg, buscas, simular, log);
			tot.buscas = buscas.length;
			tot.novas = r.novas;
			for (const id of r.ids) novasIds.push(id);
			log('busca', `${buscas.length} busca(s): ${buscas.map((b) => `"${b.palavra}" (${cats[b.categoria].nome})`).join(', ')} → ${simular ? `${r.achadas} passariam nos filtros (na simulação elas não entram no estoque, então a agenda abaixo fica menor que a real)` : `${r.novas} nova(s), ${r.atualizadas} atualizada(s)`}${r.erros.length ? ` · erros: ${r.erros.join('; ')}` : ''}`);
		} else if (faltaEstoque.length) {
			log('busca', 'Estoque baixo, mas a busca nas lojas está desligada (máximo de buscas = 0).');
		}

		// 4. categorização das novas sem categoria (da busca de agora + recentes)
		const semCat = app.findRecordsByFilter('ofertas', "categoria = '' && status = 'nova' && created >= {:d}", '-score', 60, 0, { d: U.dataPB(agora - 3 * 86400000) });
		const categorias = {};
		if (semCat.length) {
			const todasCats = app.findRecordsByFilter('categorias', 'ativa = true', 'nome', 200, 0);
			const validas = {};
			for (const c of todasCats) validas[c.id] = c.getString('nome');
			const resp = iaJson(
				'categorizar',
				'[tarefa:categorizar]\nClassifique cada produto em UMA das categorias abaixo (use o id), ou "" se não combinar com nenhuma.\nCategorias: ' +
					JSON.stringify(todasCats.map((c) => ({ id: c.id, nome: c.getString('nome'), exemplos: c.getString('busca_palavras').slice(0, 150) }))) +
					'\nProdutos: ' +
					JSON.stringify(semCat.map((o) => ({ id: o.id, titulo: o.getString('titulo').slice(0, 100) }))) +
					'\nFormato: {"itens":[{"id":"<id do produto>","categoria":"<id da categoria ou vazio>"}]}'
			);
			const porIa = {};
			if (resp && Array.isArray(resp.itens)) for (const it of resp.itens) if (it && validas[it.categoria]) porIa[it.id] = it.categoria;
			const ofertas = require(`${__hooks}/lib/ofertas.js`);
			for (const o of semCat) {
				const cat = porIa[o.id] || ofertas.categoriaAutomatica(app, o.getString('titulo'), []) || '';
				if (!cat) continue;
				categorias[o.id] = cat;
				if (!simular) {
					o.set('categoria', cat);
					app.save(o);
				}
			}
			tot.categorizadas = Object.keys(categorias).length;
			log('categorizacao', `${semCat.length} oferta(s) sem categoria → ${tot.categorizadas} classificada(s)${comIa && Object.keys(porIa).length ? ' pela IA' : ' pelas regras'}${simular ? ' (simulação: não gravado)' : ''}.`);
		}

		// recalcula o estoque com o que entrou
		if (novasIds.length || tot.categorizadas) for (const c of comFalta) c.estoque = estoque(app, c, p, usadas);

		// 5. seleção (IA ordena) e agenda
		const fila = require(`${__hooks}/lib/fila.js`);
		const plano = [];
		let restantes = p.maxPosts;
		for (const c of comFalta.sort((a, b) => a.horas - b.horas)) {
			if (restantes <= 0) break;
			let ordem = c.estoque.map((x) => x.rec.id);
			if (c.estoque.length > 1) {
				const cand = c.estoque.slice(0, 40);
				const resp = iaJson(
					`escolher para ${c.nome}`,
					`[tarefa:escolher]\nCanal "${c.nome}" (categorias: ${c.cats.map((k) => k.nome).join(', ')}). Preciso de cerca de ${c.precisa} post(s).\n` +
						'Ordene as candidatas da melhor para a pior para postar agora (pode deixar de fora as fracas ou repetitivas). "nova": nunca foi postada.\n' +
						JSON.stringify(cand.map((x) => Object.assign(resumoOferta(x.rec), { nova: x.nova }))) +
						'\nFormato: {"ordem":["<id>", "..."],"observacao":"uma frase sobre a escolha"}'
				);
				if (resp && Array.isArray(resp.ordem)) {
					const ok = {};
					for (const x of cand) ok[x.rec.id] = true;
					const escolhidas = resp.ordem.filter((id) => ok[id]);
					if (escolhidas.length) {
						const resto = ordem.filter((id) => escolhidas.indexOf(id) < 0 && !ok[id]);
						ordem = escolhidas.concat(resto);
						if (resp.observacao) log('selecao', `${c.nome}: ${String(resp.observacao).slice(0, 300)}`);
					}
				}
			}
			plano.push({ canal: c, ordem });
			restantes -= c.precisa;
		}

		const agendar = (tx) => {
			let feitos = 0;
			const detalhes = [];
			let orcamento = p.maxPosts;
			for (const item of plano) {
				const c = item.canal;
				let ate = coberturaAte(tx, c.id);
				let n = 0;
				const titulos = [];
				for (const id of item.ordem) {
					if (orcamento <= 0 || ate >= alvo) break;
					if (usadas[id + ':' + c.id]) continue;
					try {
						const o = tx.findRecordById('ofertas', id);
						if (simular && categorias[id] && !o.getString('categoria')) {
							o.set('categoria', categorias[id]);
							tx.save(o);
						}
						const opcoes = { grupos: [c.id], quando: 'proximo', limite: 'ajustar', simulacao: simular };
						if (!simular && p.textoIa && comIa) {
							try {
								opcoes.texto = ia.textoPara(tx, o).texto;
								tot.chamadas_ia++;
							} catch (err) {
								log('texto', `Texto com IA falhou para "${o.getString('titulo').slice(0, 40)}" — usado o modelo pronto.`);
							}
						}
						const r = fila.agendar(tx, null, id, opcoes);
						usadas[id + ':' + c.id] = true;
						if (r.criados.length) {
							n++;
							feitos++;
							orcamento--;
							titulos.push(o.getString('titulo').slice(0, 50));
							ate = coberturaAte(tx, c.id);
						}
					} catch (err) {
						usadas[id + ':' + c.id] = true;
					}
				}
				const horas = Math.max(0, (ate - agora) / 3600000);
				detalhes.push({ canal: c.nome, agendados: n, horas, titulos });
				if (ate < alvo) faltas.push(`${c.nome} (coberto ${horas.toFixed(1)}h de ${p.horizonte}h)`);
			}
			return { feitos, detalhes };
		};
		const res = simular ? fila.simular(app, agendar) : agendar(app);
		tot.agendados = res.feitos;
		for (const d of res.detalhes) {
			log('agenda', `${d.canal}: ${simular ? 'agendaria' : 'agendei'} ${d.agendados} post(s); fila coberta por ${d.horas.toFixed(1)}h${d.titulos.length ? ` — ${d.titulos.slice(0, 5).join(' · ')}${d.titulos.length > 5 ? '…' : ''}` : ''}`);
		}
		if (faltas.length) {
			log('alerta', `Não deu para cobrir ${p.horizonte}h em: ${faltas.join(', ')}. Falta oferta boa nessas categorias — afrouxe os filtros mínimos do agente, aumente as buscas ou cadastre palavras na categoria.`);
			if (!simular) {
				require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', 'Agente: fila com falta de ofertas', `Não consegui cobrir ${p.horizonte}h em: ${faltas.join(', ')}.`, {
					prioridade: 3,
					tags: ['robot'],
					caminho: '/agente'
				});
			}
		}
		const resumo =
			`${simular ? 'Simulação: agendaria' : 'Agendei'} ${tot.agendados} post(s) em ${comFalta.length} canal(is)` +
			(tot.buscas ? `, ${tot.buscas} busca(s) (${tot.novas} oferta(s) nova(s))` : '') +
			(tot.categorizadas ? `, ${tot.categorizadas} categorizada(s)` : '') +
			(faltas.length ? `. Ainda falta em ${faltas.length} canal(is).` : '.');
		return fechar(app, gatilho, modo, faltas.length ? 'parcial' : 'ok', resumo, passos, tot, t0, '');
	} catch (err) {
		erro = String((err && err.message) || err).slice(0, 900);
		log('erro', erro);
		return fechar(app, gatilho, modo, 'erro', `Erro: ${erro.slice(0, 200)}`, passos, tot, t0, erro);
	}
}

/** Os produtos que mais venderam na categoria (30 dias) — referência para a IA escolher palavras. */
function maisVendidos(app, catId) {
	try {
		const U = u();
		const vs = app.findRecordsByFilter('vendas', 'cancelada = false && data_compra >= {:d} && oferta.categoria = {:c}', '-data_compra', 30, 0, { d: U.dataPB(Date.now() - 30 * 86400000), c: catId });
		const vistos = {};
		const out = [];
		for (const v of vs) {
			const t = v.getString('item_nome').slice(0, 60);
			if (t && !vistos[t]) {
				vistos[t] = true;
				out.push(t);
			}
			if (out.length >= 5) break;
		}
		return out;
	} catch (_) {
		return [];
	}
}

/** Sem IA: alterna as palavras cadastradas na categoria (ou o nome dela). */
function palavrasPorRegra(app, cats, max) {
	const out = [];
	const giro = Math.floor(Date.now() / 3600000); // muda a cada hora: não repete sempre as mesmas
	for (let rodada = 0; out.length < max && rodada < 5; rodada++) {
		for (const k of cats) {
			const ps = k.palavras.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
			const lista = ps.length ? ps : [k.nome];
			if (rodada >= lista.length) continue;
			out.push({ categoria: k.id, palavra: lista[(giro + rodada) % lista.length] });
			if (out.length >= max) break;
		}
	}
	return out;
}

/** Busca nas lojas configuradas; grava (ou, simulando, só conta) as que passam nos filtros. */
function buscarNasLojas(app, cfg, buscas, simular, log) {
	const U = u();
	const reg = require(`${__hooks}/lib/plataformas/index.js`);
	const ofertas = require(`${__hooks}/lib/ofertas.js`);
	const lojas = [];
	if (cfg.getString('shopee_app_id') && U.segredo(app, 'shopee_secret')) lojas.push('shopee');
	if (cfg.getBool('busca_ml') && require(`${__hooks}/lib/plataformas/mercadolivre.js`).conectado(app)) lojas.push('mercadolivre');
	if (cfg.getBool('busca_amazon') && require(`${__hooks}/lib/plataformas/amazon.js`).configurada(app)) lojas.push('amazon');
	if (!lojas.length && require(`${__hooks}/lib/demo.js`).ativo()) lojas.push('shopee');
	const p = parametros(cfg);
	const filtros = ofertas.filtrosDaConfig(cfg, { descontoMin: Math.max(p.descontoMin, cfg.getFloat('busca_desconto_min')), comissaoMin: Math.max(p.comissaoMin, cfg.getFloat('busca_comissao_min')) });
	const r = { novas: 0, atualizadas: 0, achadas: 0, ids: [], erros: [] };
	if (!lojas.length) {
		r.erros.push('nenhuma loja configurada');
		return r;
	}
	for (const b of buscas) {
		for (const loja of lojas) {
			try {
				const res = reg.obter(loja).buscarOfertas(app, { palavra: b.palavra, ordem: 'mais_vendidos', pagina: 1, limite: 50 });
				if (simular) {
					r.achadas += res.ofertas.filter((o) => !ofertas.barrada(o, filtros)).length;
				} else {
					const g = ofertas.gravarBusca(app, res.ofertas, filtros, { origem: 'busca', palavra: b.palavra, categoria: b.categoria });
					r.novas += g.novas;
					r.atualizadas += g.atualizadas;
					for (const id of g.ids) r.ids.push(id);
				}
				sleep(400);
			} catch (err) {
				r.erros.push(`${loja === 'mercadolivre' ? 'ML ' : loja === 'amazon' ? 'Amazon ' : ''}"${b.palavra}": ${String((err && err.message) || err).slice(0, 120)}`);
			}
		}
	}
	return r;
}

function fechar(app, gatilho, modo, status, resumo, passos, tot, t0, erro) {
	const U = u();
	const rec = new Record(app.findCollectionByNameOrId('agente_execucoes'));
	rec.set('gatilho', gatilho);
	rec.set('modo', modo);
	rec.set('status', status);
	rec.set('resumo', resumo.slice(0, 1000));
	rec.set('passos', passos);
	rec.set('buscas', tot.buscas);
	rec.set('novas', tot.novas);
	rec.set('categorizadas', tot.categorizadas);
	rec.set('agendados', tot.agendados);
	rec.set('chamadas_ia', tot.chamadas_ia);
	rec.set('duracao_seg', Math.round((Date.now() - t0) / 1000));
	rec.set('erro', erro || '');
	app.save(rec);
	if (status === 'erro' && modo === 'executar') {
		require(`${__hooks}/lib/ntfy.js`).enviar(app, 'erros', 'Agente de IA com erro', resumo, { prioridade: 3, tags: ['robot'], caminho: '/agente' });
	}
	return { id: rec.id, status, resumo, agendados: tot.agendados, buscas: tot.buscas, novas: tot.novas, categorizadas: tot.categorizadas, chamadas_ia: tot.chamadas_ia, passos };
}

/** Algum canal está quase sem fila? (gatilho "urgente": não espera o intervalo) */
function urgente(app, p) {
	const limiteH = Math.min(3, p.horizonte / 4);
	const agora = Date.now();
	return canais(app).some((c) => (coberturaAte(app, c.id) - agora) / 3600000 < limiteH);
}

/**
 * Chamado a cada minuto pelo cron: roda o pedido manual, a execução agendada
 * (a cada `agente_intervalo_horas`) ou a urgente (fila quase vazia, conferida a cada 15 min).
 */
function tick(app) {
	const U = u();
	const cfg = U.config(app);
	const plano = require(`${__hooks}/lib/plano.js`).atual();
	const rodando = U.lerData(cfg, 'agente_rodando');
	if (rodando && Date.now() - rodando.getTime() < TRAVA_MIN * 60000) return null;
	const pedido = U.lerData(cfg, 'agente_pedido');
	let gatilho = '';
	let modo = '';
	if (pedido) {
		gatilho = 'manual';
		modo = cfg.getString('agente_pedido_modo');
	} else {
		if (!cfg.getBool('agente_ativo') || !plano.agente) return null;
		const p = parametros(cfg);
		const ultima = U.lerData(cfg, 'agente_ultima');
		if (!ultima || Date.now() - ultima.getTime() >= p.intervalo * 3600000 - 2 * 60000) gatilho = 'agenda';
		else if (new Date().getMinutes() % 15 === 3 && Date.now() - ultima.getTime() > 45 * 60000 && urgente(app, p)) gatilho = 'urgente';
		if (!gatilho) return null;
	}
	cfg.set('agente_rodando', U.dataPB(new Date()));
	cfg.set('agente_pedido', '');
	cfg.set('agente_pedido_modo', '');
	app.save(cfg);
	try {
		return executar(app, gatilho, modo);
	} finally {
		const c = U.config(app);
		c.set('agente_rodando', '');
		if (gatilho !== 'manual' || modo !== 'simular') c.set('agente_ultima', U.dataPB(new Date()));
		app.save(c);
	}
}

/** Situação para a tela: cobertura de cada canal agora e quando roda de novo. */
function situacao(app) {
	const U = u();
	const cfg = U.config(app);
	const p = parametros(cfg);
	const agora = Date.now();
	const ultima = U.lerData(cfg, 'agente_ultima');
	const rodando = U.lerData(cfg, 'agente_rodando');
	return {
		ativo: cfg.getBool('agente_ativo'),
		no_plano: require(`${__hooks}/lib/plano.js`).atual().agente,
		com_ia: require(`${__hooks}/lib/ia.js`).temChave(app),
		provedor: require(`${__hooks}/lib/ia.js`).provedor(cfg),
		modelo_agente: p.modelo,
		modelo_legendas: (() => {
			const prov = require(`${__hooks}/lib/ia.js`).provedor(cfg);
			if (prov === 'gemini') return cfg.getString('ia_modelo_gemini') || 'gemini-flash-latest';
			if (prov === 'openai') return cfg.getString('ia_modelo_openai') || 'automático (mini mais recente)';
			if (prov === 'openrouter') return cfg.getString('ia_modelo_openrouter') || 'openrouter/auto';
			return cfg.getString('ia_modelo') || 'claude-opus-5-5';
		})(),
		rodando: !!(rodando && agora - rodando.getTime() < TRAVA_MIN * 60000),
		pedido: !!U.lerData(cfg, 'agente_pedido'),
		ultima: ultima ? ultima.toISOString() : '',
		proxima: cfg.getBool('agente_ativo') ? new Date(ultima ? Math.max(ultima.getTime() + p.intervalo * 3600000, agora) : agora).toISOString() : '',
		horizonte: p.horizonte,
		canais: canais(app).map((c) => {
			const ate = coberturaAte(app, c.id);
			return {
				id: c.id,
				nome: c.nome,
				horas: Math.round(Math.max(0, (ate - agora) / 3600000) * 10) / 10,
				ate: new Date(ate).toISOString(),
				agendados: app.countRecords('posts', $dbx.exp("grupo = {:g} AND status = 'agendado'", { g: c.id })),
				categorias: c.cats.map((k) => k.nome)
			};
		})
	};
}

module.exports = { executar, tick, situacao, parametros };
