import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import BASE_CONFIG from '../../prettier/src/base-config/index.ts';
import { defineConfig } from '../../prettier/src/index.ts';
import transformConfig from '../../prettier/src/transform-config/index.ts';
import { resolveOptions, runPrettier, writeConfig } from './cli.ts';

const TEST_TYPESCRIPT = 'const foo: number = 1;\n';

const TEST_YAML = '{ foo: bar }\n';

test.each([
	{
		filepath: 'foo.json',
		input: '{"bar":1,"baz":1,"$schema":"foo"}',
		output: '{\n\t"$schema": "foo",\n\t"bar": 1,\n\t"baz": 1\n}\n',
	},
	{ filepath: 'foo.sh', input: 'echo    foo\n', output: 'echo foo\n' },
	{
		filepath: 'package.json',
		input: '{"version":"1.0.0","name":"foo"}',
		output: '{\n\t"name": "foo",\n\t"version": "1.0.0"\n}\n',
	},
	{
		filepath: 'tsconfig.json',
		input: '{"include":["foo"],"compilerOptions":{}}',
		output: '{\n\t"compilerOptions": {},\n\t"include": [\n\t\t"foo"\n\t]\n}\n',
	},
])(
	'recognizes options from custom `plugins` when formatting `$filepath`',
	{ timeout: 30_000 },
	async ({ filepath, input, output: expectedOutput }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, {
			fooOption: true,
			plugins: [
				{
					options: {
						fooOption: { category: 'Foo', type: 'boolean' },
					},
				},
			],
		});
		const path = join(directory.path, filepath);

		const { stderr, stdout } = await runPrettier(path, input);

		expect(stderr).toBe('');
		expect(stdout).toBe(expectedOutput);
		await expect(runPrettier(path, stdout)).resolves.toStrictEqual({
			stderr: '',
			stdout,
		});
	}
);

test(
	'places custom `plugins` last in each built-in plugin list',
	{ timeout: 30_000 },
	async () => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		using referenceDirectory = mkdtempDisposableSync(
			join(tmpdir(), 'foo-')
		);
		writeConfig(directory.path, {
			plugins: [{ name: 'foo', options: {} }, './bar.mjs'],
		});
		writeFileSync(join(directory.path, 'bar.mjs'), 'export {};\n');
		writeConfig(referenceDirectory.path);
		const filepaths = [
			'foo.json',
			'foo.ts',
			'package.json',
			'tsconfig.json',
		];

		const referenceResults = await resolveOptions(
			referenceDirectory.path,
			...filepaths
		);
		const results = await resolveOptions(directory.path, ...filepaths);

		expect(referenceResults[0]?.plugins).not.toStrictEqual(
			referenceResults[1]?.plugins
		);
		expect(referenceResults[2]?.plugins).not.toStrictEqual(
			referenceResults[1]?.plugins
		);
		expect(results.map(({ plugins }) => plugins)).toStrictEqual(
			referenceResults.map(({ plugins }) => [
				...(plugins as string[]),
				'foo',
				join(directory.path, 'bar.mjs'),
			])
		);
	}
);

test.each(['foo.json', 'package.json'])(
	'uses the custom plugin’s parser for `%s`',
	{ timeout: 30_000 },
	async (filepath) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, { plugins: ['./foo.mjs'] });
		writeFileSync(
			join(directory.path, 'foo.mjs'),
			`
const parser = {
	astFormat: 'foo',
	locEnd: () => 0,
	locStart: () => 0,
	parse: () => ({}),
};
export const parsers = { json: parser, 'json-stringify': parser };
export const printers = { foo: { print: () => 'foo' } };
`
		);
		const path = join(directory.path, filepath);

		const { stderr, stdout } = await runPrettier(path, '{"name":"foo"}');

		expect(stderr).toBe('');
		expect(stdout).toBe('foo');
	}
);

test('keeps the built-in overrides without custom `plugins`', () => {
	const expectedOverrides = transformConfig(BASE_CONFIG).overrides;

	expect(defineConfig({}).overrides).toStrictEqual(expectedOverrides);
	expect(defineConfig({ plugins: undefined }).overrides).toStrictEqual(
		expectedOverrides
	);
	expect(defineConfig({ plugins: [] }).overrides).toStrictEqual(
		expectedOverrides
	);
});

test(
	'appends custom `overrides` to the built-in overrides',
	{ timeout: 30_000 },
	async () => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, {
			overrides: [{ files: ['foo.css'], options: { printWidth: 60 } }],
		});

		const [cssOptions, htmlOptions] = await resolveOptions(
			directory.path,
			'foo.css',
			'foo.html'
		);

		expect(cssOptions).toHaveProperty('printWidth', 60);
		expect(htmlOptions).toHaveProperty('printWidth', 100);
	}
);

test(
	'removes `printWidth` when set to `undefined` and keeps the CSS override',
	{ timeout: 30_000 },
	async () => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, { printWidth: undefined });

		const [options, cssOptions] = await resolveOptions(
			directory.path,
			'foo.ts',
			'foo.css'
		);

		expect(options).not.toHaveProperty('printWidth');
		expect(cssOptions).toHaveProperty('printWidth', 100);
	}
);

test(
	'removes the CSS and Markdown overrides when `overrides` is `undefined`',
	{ timeout: 30_000 },
	async () => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, { overrides: undefined });

		const [cssOptions, markdownOptions] = await resolveOptions(
			directory.path,
			'foo.css',
			'foo.md'
		);

		expect(cssOptions).toHaveProperty('printWidth', 80);
		expect(markdownOptions).not.toHaveProperty('proseWrap');
	}
);

test(
	'keeps the option declarations when `plugins` is `undefined`',
	{ timeout: 30_000 },
	async () => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, { plugins: undefined });
		const path = join(directory.path, 'foo.ts');

		const { stderr, stdout } = await runPrettier(
			path,
			'const foo:number=1'
		);

		expect(stderr).toBe('');
		expect(stdout).toBe(TEST_TYPESCRIPT);
		await expect(runPrettier(path, stdout)).resolves.toStrictEqual({
			stderr: '',
			stdout,
		});
	}
);

test.each([
	{
		filepath: 'foo.json',
		input: '{"name":"foo"}',
		output: '{\n\t"name": "foo"\n}\n',
	},
	{
		filepath: 'foo.ts',
		input: 'const foo:number=1',
		output: TEST_TYPESCRIPT,
	},
	{
		filepath: 'package.json',
		input: '{"name":"foo"}',
		output: '{\n\t"name": "foo"\n}\n',
	},
])(
	'recognizes options from inactive shipped plugins when formatting `$filepath`',
	async ({ filepath, input, output: expectedOutput }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, {
			htmlFragmentPrintWidth: 40,
			jsonSortArrays: true,
			jsonSortOrder: ['name'],
			packageIgnoreSort: ['foo'],
			shUseTabs: false,
			tsCommentWrap: 'none',
			yamlCollectionStyle: 'block',
		});
		const path = join(directory.path, filepath);

		const { stderr, stdout } = await runPrettier(path, input);

		expect(stderr).toBe('');
		expect(stdout).toBe(expectedOutput);
		await expect(runPrettier(path, stdout)).resolves.toStrictEqual({
			stderr: '',
			stdout,
		});
	}
);

test('warns only about unknown options when an override empties `plugins`', async () => {
	using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
	writeConfig(directory.path, {
		overrides: [
			{
				files: ['foo.yaml'],
				options: { plugins: [], unknownPluginOption: true },
			},
		],
	});
	const path = join(directory.path, 'foo.yaml');

	const { stderr, stdout } = await runPrettier(path, TEST_YAML);

	expect(stderr).toBe(
		'[warn] Ignored unknown option { unknownPluginOption: true }.\n'
	);
	expect(stdout).toBe(TEST_YAML);
});

test.each([
	{
		filepath: 'foo.json',
		input: '{\n\t"name": "foo"\n}\n',
		options: { plugins: ['./foo.mjs'], yamlCollectionStyle: 'foo' },
	},
	{
		filepath: 'foo.ts',
		input: TEST_TYPESCRIPT,
		options: { plugins: ['./foo.mjs'], yamlCollectionStyle: 'foo' },
	},
	{
		filepath: 'foo.yaml',
		input: TEST_YAML,
		options: {
			overrides: [
				{
					files: ['foo.yaml'],
					options: {
						plugins: ['./foo.mjs'],
						yamlCollectionStyle: 'foo',
					},
				},
			],
		},
	},
	{
		filepath: 'package.json',
		input: '{\n\t"name": "foo"\n}\n',
		options: { plugins: ['./foo.mjs'], yamlCollectionStyle: 'foo' },
	},
])(
	'uses the option declaration from a consumer plugin for `$filepath`',
	async ({ filepath, input, options }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeFileSync(
			join(directory.path, 'foo.mjs'),
			`
export const options = {
	yamlCollectionStyle: { category: 'YAML', type: 'choice', choices: [{ value: 'foo' }] },
};
`
		);
		writeConfig(directory.path, options);
		const path = join(directory.path, filepath);

		const { stderr, stdout } = await runPrettier(path, input);

		expect(stderr).toBe('');
		expect(stdout).toBe(input);
	}
);
