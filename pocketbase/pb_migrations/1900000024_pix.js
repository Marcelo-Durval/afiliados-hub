/// <reference path="../pb_data/types.d.ts" />

/**
 * Preço no Pix. A API da Shopee devolve o preço normal (o do cartão/parcelado);
 * o desconto extra do Pix não vem. Os modelos diziam "{preco} à vista", o que
 * mostrava o preço do cartão como se fosse à vista.
 *  - novo campo de configuração `shopee_pix_desconto` (%), que gera {preco_pix};
 *  - modelos (e textos de IA guardados) trocam "{preco} à vista" por
 *    "[[{preco_pix} no Pix||{preco}]]": com o % configurado mostra o preço do Pix,
 *    sem ele mostra só o preço (sem afirmar que é à vista).
 */
const VISTA = /\{preco\}(\*?)\s*à vista/g;

/** Uma alternativa com "{preco} à vista" vira duas: "{preco_pix} no Pix" e "{preco}". */
function alternativas(alt) {
	if (!/\{preco\}\*?\s*à vista/.test(alt)) return alt;
	return alt.replace(VISTA, '{preco_pix} no Pix$1') + '||' + alt.replace(VISTA, '{preco}$1');
}

function corrigir(t) {
	const partes = String(t || '').split(/(\[\[[\s\S]*?\]\])/);
	return partes
		.map((p) => {
			if (p.startsWith('[[') && p.endsWith(']]')) {
				return '[[' + p.slice(2, -2).split('||').map(alternativas).join('||') + ']]';
			}
			// fora de [[ ]]: "Por {preco} à vista" → "Por [[{preco_pix} no Pix||{preco}]]"
			return p.replace(VISTA, '[[{preco_pix} no Pix||{preco}]]$1');
		})
		.join('');
}

migrate(
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.add(new NumberField({ name: 'shopee_pix_desconto', min: 0, max: 30 }));
		app.save(cfg);

		for (const m of app.findAllRecords('modelos')) {
			let v;
			try {
				v = JSON.parse(m.getString('variacoes') || '[]');
			} catch (_) {
				continue;
			}
			if (!Array.isArray(v)) continue;
			const nova = v.map((x) => corrigir(x));
			if (JSON.stringify(nova) !== JSON.stringify(v)) {
				m.set('variacoes', nova);
				app.save(m);
			}
		}
		for (const o of app.findRecordsByFilter('ofertas', "texto_ia ~ 'à vista'", '', 0, 0)) {
			const t = corrigir(o.getString('texto_ia'));
			if (t !== o.getString('texto_ia')) {
				o.set('texto_ia', t);
				app.saveNoValidate(o);
			}
		}
		// posts já agendados (texto pronto): tira o "à vista" que vinha depois do preço
		for (const p of app.findRecordsByFilter('posts', "status = 'agendado' && texto ~ 'à vista'", '', 0, 0)) {
			const t = p.getString('texto').replace(/(R\$ ?[\d.]+,\d{2})(\*?)\s*à vista/g, '$1$2');
			if (t !== p.getString('texto')) {
				p.set('texto', t);
				app.saveNoValidate(p);
			}
		}
	},
	(app) => {
		const cfg = app.findCollectionByNameOrId('configuracoes');
		cfg.fields.removeByName('shopee_pix_desconto');
		app.save(cfg);
	}
);
