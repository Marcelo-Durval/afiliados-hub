/** Formatação do WhatsApp para a prévia: *negrito*, _itálico_, ~riscado~ (HTML escapado antes). */
export function formatarWhatsApp(texto: string): string {
	const esc = String(texto || '').replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
	);
	return esc
		.replace(/(^|[\s(])\*(?!\s)([^*\n]+?)\*(?=[\s).,!?:;]|$)/gm, '$1<b>$2</b>')
		.replace(/(^|[\s(])_(?!\s)([^_\n]+?)_(?=[\s).,!?:;]|$)/gm, '$1<i>$2</i>')
		.replace(/(^|[\s(])~(?!\s)([^~\n]+?)~(?=[\s).,!?:;]|$)/gm, '$1<s>$2</s>');
}
