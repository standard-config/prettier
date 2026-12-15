import { defineConfig } from 'vite-plus';

export default defineConfig({
	test: {
		typecheck: {
			enabled: true,
		},
	},
	pack: {
		deps: {
			alwaysBundle: [
				/^@standard-config\/utilities\//,
				/^prettier-plugin-shell(?:\/types)?$/,
				/^prettier-plugin-typescript$/,
			],
			neverBundle: true,
		},
		dts: {
			tsc: {
				eager: true,
			},
		},
		entry: 'src/index.ts',
		failOnWarn: true,
		outputOptions: {
			comments: {
				annotation: true,
				jsdoc: false,
				legal: true,
			},
		},
		publint: true,
	},
});
