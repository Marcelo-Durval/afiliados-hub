/// <reference path="../../pb_data/types.d.ts" />

/**
 * Histórico de preço das ofertas. A cada atualização vinda da plataforma:
 * - grava o preço em `precos` quando ele mudou (ou na primeira vez);
 * - mantém na oferta: preco_anterior (último preço diferente), queda_pct
 *   (quanto caiu em relação a ele) e menor_preco_30d.
 * É o que dá base de verdade ao "📉 menor preço" e ao filtro "só quedas".
 */
function registrar(app, oferta, precoNovo, precoVelho, nova) {
	const u = require(`${__hooks}/lib/util.js`);
	const preco = Number(precoNovo || 0);
	if (!(preco > 0)) return;
	const mudou = nova || Math.abs(preco - Number(precoVelho || 0)) >= 0.01;
	if (mudou) {
		const r = new Record(app.findCollectionByNameOrId('precos'));
		r.set('oferta', oferta.id);
		r.set('preco', preco);
		app.save(r);
		if (!nova && Number(precoVelho) > 0) oferta.set('preco_anterior', Number(precoVelho));
	}
	const anterior = oferta.getFloat('preco_anterior');
	oferta.set('queda_pct', anterior > preco ? Math.round((1 - preco / anterior) * 1000) / 10 : 0);
	const hist = app.findRecordsByFilter('precos', 'oferta = {:o} && created >= {:d}', '', 500, 0, {
		o: oferta.id,
		d: u.dataPB(Date.now() - 30 * 86400000)
	});
	let menor = preco;
	for (const h of hist) if (h.getFloat('preco') > 0 && h.getFloat('preco') < menor) menor = h.getFloat('preco');
	oferta.set('menor_preco_30d', menor);
	app.save(oferta);
}

module.exports = { registrar };
