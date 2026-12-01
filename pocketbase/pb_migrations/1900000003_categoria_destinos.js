/// <reference path="../pb_data/types.d.ts" />

/**
 * Categoria passa a decidir para onde a oferta vai:
 * - categorias.destinos: canal(is)/grupo(s) que recebem as ofertas da categoria
 *   (normalmente um canal por categoria);
 * - categorias.modelo: modelo de post da categoria (opcional);
 * - categorias.ativa: categoria desligada não aparece para classificar.
 * O antigo grupos.categorias (o inverso) é migrado para destinos e removido,
 * para existir uma regra só.
 */
const EQUIPE = "@request.auth.id != '' && @request.auth.ativo = true";
const DONO = `${EQUIPE} && @request.auth.role = 'dono'`;
const EDITA = `${EQUIPE} && (@request.auth.role = 'dono' || @request.auth.role = 'editor')`;

migrate(
	(app) => {
		const cats = app.findCollectionByNameOrId('categorias');
		const grupos = app.findCollectionByNameOrId('grupos');
		const modelos = app.findCollectionByNameOrId('modelos');
		cats.fields.add(new RelationField({ name: 'destinos', collectionId: grupos.id, maxSelect: 20, cascadeDelete: false }));
		cats.fields.add(new RelationField({ name: 'modelo', collectionId: modelos.id, maxSelect: 1, cascadeDelete: false }));
		cats.fields.add(new BoolField({ name: 'ativa' }));
		cats.fields.add(new TextField({ name: 'cor', max: 20 }));
		// para onde vai cada categoria é decisão do dono; o editor só classifica as ofertas
		cats.createRule = DONO;
		cats.updateRule = DONO;
		cats.deleteRule = DONO;
		app.save(cats);

		const CORES = ['#1f6feb', '#15803d', '#b45309', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#4b5563'];
		let i = 0;
		for (const c of app.findAllRecords(cats)) {
			if (!c.getString('cor')) c.set('cor', CORES[i++ % CORES.length]);
			const destinos = [];
			for (const g of app.findAllRecords(grupos)) {
				const lista = g.get('categorias') || [];
				if (Array.isArray(lista) && lista.indexOf(c.id) >= 0) destinos.push(g.id);
			}
			c.set('destinos', destinos);
			c.set('ativa', true);
			app.save(c);
		}

		grupos.fields.removeByName('categorias');
		app.save(grupos);
	},
	(app) => {
		const cats = app.findCollectionByNameOrId('categorias');
		const grupos = app.findCollectionByNameOrId('grupos');
		grupos.fields.add(new RelationField({ name: 'categorias', collectionId: cats.id, maxSelect: 50, cascadeDelete: false }));
		app.save(grupos);
		for (const n of ['destinos', 'modelo', 'ativa', 'cor']) cats.fields.removeByName(n);
		cats.createRule = EDITA;
		cats.updateRule = EDITA;
		cats.deleteRule = EDITA;
		app.save(cats);
	}
);
