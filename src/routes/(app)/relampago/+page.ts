import { redirect } from '@sveltejs/kit';

// a tela virou uma aba de Ofertas
export const load = () => {
	redirect(308, '/ofertas?aba=relampago');
};
