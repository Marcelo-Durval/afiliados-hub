import { defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';

// Em desenvolvimento, a API e o encurtador vêm do PocketBase local (npm run pb).
const PB = process.env.PB_DEV_URL || 'http://127.0.0.1:8090';

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	server: { proxy: { '/api': PB, '/r/': PB, '/_/': PB } }
});
