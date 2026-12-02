/// <reference path="../pb_data/types.d.ts" />

/** Intervalo aleatório também por canal: mínimo (intervalo_min) e máximo (intervalo_max). */
migrate(
	(app) => {
		const g = app.findCollectionByNameOrId('grupos');
		g.fields.add(new NumberField({ name: 'intervalo_max', min: 0, max: 1440 }));
		app.save(g);
		for (const r of app.findAllRecords(g)) {
			r.set('intervalo_max', r.getInt('intervalo_min'));
			app.save(r);
		}
	},
	(app) => {
		const g = app.findCollectionByNameOrId('grupos');
		g.fields.removeByName('intervalo_max');
		app.save(g);
	}
);
