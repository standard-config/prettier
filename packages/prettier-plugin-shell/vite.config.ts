import { defineConfig } from 'vite-plus';

export default defineConfig({
	test: {
		taskTitleValueFormatTruncate: 0,
		typecheck: {
			enabled: true,
		},
	},
});
