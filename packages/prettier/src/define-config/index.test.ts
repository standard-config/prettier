import type { Config as PrettierConfig } from 'prettier';
import type { StandardConfig } from '../index.ts';
import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { format, getFileInfo } from 'prettier';
import * as pluginShell from 'prettier-plugin-shell';
import * as pluginTypeScript from 'prettier-plugin-typescript';
import { parsers } from 'prettier/plugins/babel';
import { expect, expectTypeOf, test } from 'vite-plus/test';
import defineConfig from './index.ts';

test('accepts `StandardConfig` and returns a Prettier config', () => {
	type Override = NonNullable<StandardConfig['overrides']>[number];

	expectTypeOf(defineConfig).parameters.toEqualTypeOf<
		[config?: StandardConfig]
	>();
	expectTypeOf(defineConfig).returns.toEqualTypeOf<PrettierConfig>();

	expectTypeOf<StandardConfig['printWidth']>().toEqualTypeOf<
		number | undefined
	>();
	expectTypeOf<Override['options']['printWidth']>().toEqualTypeOf<
		number | undefined
	>();
});

test('removes top-level defaults set to `undefined`', () => {
	const config = defineConfig({
		customPluginOption: undefined,
		overrides: undefined,
		plugins: undefined,
		printWidth: undefined,
	});

	expect(config).not.toHaveProperty('customPluginOption');
	expect(config).not.toHaveProperty('overrides');
	expect(config).not.toHaveProperty('printWidth');
	expect(config.plugins).toHaveLength(1);
	expect(config.plugins?.[0]).toHaveProperty('options.tsCommentWrap');
});

test('throws a `TypeError` when a top-level option is `null`', () => {
	expectTypeOf<null>().not.toExtend<
		StandardConfig['overrides' | 'plugins']
	>();

	expect(() =>
		/* @ts-expect-error */
		defineConfig({ printWidth: null })
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [standard-config] Use \`undefined\` instead of \`null\` to unset \`printWidth\`]`
	);

	expect(() =>
		/* @ts-expect-error */
		defineConfig({ customPluginOption: null })
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [standard-config] Use \`undefined\` instead of \`null\` to unset \`customPluginOption\`]`
	);
});

test('merges custom config with the base config', () => {
	const config = {
		customPluginOption: true,
		singleQuote: false,
		useTabs: false,
		overrides: [
			{
				files: ['*.html'],
				options: {
					customPluginOption: null,
					printWidth: 160,
				},
			},
		],
	} as const satisfies PrettierConfig;

	const result = defineConfig(config);

	expect(result).toHaveProperty('customPluginOption', true);
	expect(result).toHaveProperty('singleQuote', false);
	expect(result).toHaveProperty('useTabs', false);

	expect(result).toHaveProperty('overrides', expect.any(Array));
	expect(result.overrides).toContainEqual(config.overrides[0]);

	expect(result).toHaveProperty('plugins', expect.any(Array));
	expect(result.plugins).toContain(pluginShell);
	expect(result.plugins).toContain(pluginTypeScript);
});

test('resolves every plugin name in the base config', () => {
	const { overrides = [], plugins = [] } = defineConfig();

	const names = [
		...plugins,
		...overrides.flatMap((override) => override.options?.plugins ?? []),
	].filter((plugin) => typeof plugin === 'string' && !isAbsolute(plugin));

	expect(names).toStrictEqual([]);
});

test('preserves parser hooks defined on a plugin’s prototype', async () => {
	class BabelPlugin {
		get parsers() {
			return {
				babel: {
					...parsers.babel,
					preprocess: (text: string) => text.replace('bar', 'baz'),
				},
			};
		}
	}

	const options = defineConfig({
		parser: 'babel',
		plugins: [new BabelPlugin()],
	});
	const output = await format('foo(  bar  )\n', options);

	expect(output).toBe('foo(baz);\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{ filepath: '.hooks/.gitignore', parser: null },
	{ filepath: '.hooks/pre-commit', parser: 'sh' },
	{ filepath: '.husky/pre-commit', parser: 'sh' },
	{ filepath: '.vite-hooks/pre-commit', parser: 'sh' },
	{ filepath: 'foo.cjs', parser: 'oxc' },
	{ filepath: 'foo.cts', parser: 'oxc-ts' },
	{ filepath: 'foo.d.ts', parser: 'oxc-ts' },
	{ filepath: 'foo.js', parser: 'oxc' },
	{ filepath: 'foo.js.flow', parser: 'flow' },
	{ filepath: 'foo.json', parser: 'json' },
	{ filepath: 'foo.jsx', parser: 'oxc' },
	{ filepath: 'foo.mjs', parser: 'oxc' },
	{ filepath: 'foo.mts', parser: 'oxc-ts' },
	{ filepath: 'foo.ts', parser: 'oxc-ts' },
	{ filepath: 'foo.tsx', parser: 'oxc-ts' },
	{ filepath: 'Jakefile', parser: 'oxc' },
])(
	'infers `$parser` for `$filepath` using only the plugins',
	async ({ filepath, parser }) => {
		const { plugins } = defineConfig();

		const { inferredParser } = await getFileInfo(filepath, {
			plugins,
			resolveConfig: false,
		});

		expect(inferredParser).toBe(parser);
	}
);

test.each([
	{ interpreter: 'node', parser: 'oxc' },
	{ interpreter: 'ts-node', parser: 'oxc-ts' },
])(
	'infers `$parser` from a `$interpreter` shebang using only the plugins',
	async ({ interpreter, parser }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		const filepath = join(directory.path, 'foo');
		writeFileSync(filepath, `#!/usr/bin/env ${interpreter}\nfoo();\n`);
		const { plugins } = defineConfig();

		const { inferredParser } = await getFileInfo(filepath, {
			plugins,
			resolveConfig: false,
		});

		expect(inferredParser).toBe(parser);
	}
);

test('supports custom config options', () => {
	const config = {
		shCommentWrap: 'none',
		shTabWidth: 4,
		shUseTabs: true,
		tsCommentWrap: 'none',
	} as const satisfies PrettierConfig;

	const result = defineConfig(config);

	expect(result).toHaveProperty('shCommentWrap', 'none');
	expect(result).toHaveProperty('shTabWidth', 4);
	expect(result).toHaveProperty('shUseTabs', true);
	expect(result).toHaveProperty('tsCommentWrap', 'none');
});
