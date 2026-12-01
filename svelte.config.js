import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/**
 * SPA estática: o build vai para dentro do PocketBase (pb_public), que serve
 * o painel, a API e o encurtador /r/<código> na mesma origem e porta.
 */
/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: adapter({ pages: 'build', assets: 'build', fallback: 'index.html' }),
		version: { pollInterval: 60_000 }
	}
};

export default config;
