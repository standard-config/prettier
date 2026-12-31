import { defineConfig } from 'vite-plus/test/config';

export default defineConfig({
	test: {
		reporters: ['verbose'],
		server: {
			// Load both builds through Node, including the workspace package.
			deps: {
				external: [/\.mjs$/u],
			},
		},
		taskTitleValueFormatTruncate: 0,
		watch: false,
	},
});
