import { execFile } from 'node:child_process';
import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { format, formatWithCursor } from 'prettier';
import { describe, expect, test } from 'vite-plus/test';
import BASE_CONFIG from '../../prettier/src/base-config/index.ts';
import { defineConfig } from '../../prettier/src/index.ts';
import transformConfig from '../../prettier/src/transform-config/index.ts';

const BASH_ARITHMETIC = {
	behavior: 'arithmetic expansions',
	input: [
		"n='1 + 2'",
		'  printf \'%s\\n\' "$(( $n * 2 ))"',
		"n='1 || 2'",
		'  printf \'%s\\n\' "$(( $n + 1 ))" "$(( 2 + 3 ))"',
		'',
	].join('\n'),
	output: [
		"n='1 + 2'",
		'printf \'%s\\n\' "$(($n * 2))"',
		"n='1 || 2'",
		'printf \'%s\\n\' "$(($n + 1))" "$((2 + 3))"',
		'',
	].join('\n'),
	result: '5\n1\n5\n',
};

const BASH_SUBSHELL = {
	behavior: 'Bash subshell depth',
	input: '( (echo "$BASH_SUBSHELL") )\necho    foo\n',
	output: '( (echo "$BASH_SUBSHELL") )\necho foo\n',
	result: '2\nfoo\n',
};

const PRETTIER_BIN = fileURLToPath(
	import.meta.resolve('prettier/bin/prettier.cjs')
);

const PRETTIER_ENTRY = import.meta.resolve('prettier');

const RESOLVE_OPTIONS_SCRIPT = `
const { resolveConfig } = await import(process.argv[1]);
const results = [];
for (const path of process.argv.slice(2)) {
	const { plugins, ...options } = await resolveConfig(path);
	results.push({
		...options,
		plugins: plugins?.map((plugin) =>
			typeof plugin === 'string' ? plugin : (plugin.name ?? '[object]')
		),
	});
}
process.stdout.write(
	JSON.stringify(results, (_, value) =>
		value === Infinity ? 'Infinity' : value
	)
);
`;

const SHELL_FENCE_END = '```\n';

const SHELL_FENCE_START = '```bash\n';

const TEST_TYPESCRIPT = 'const foo: number = 1;\n';

const TEST_YAML = '{ foo: bar }\n';

const execFileAsync = promisify(execFile);

async function runPrettier(path: string, input: string) {
	const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
	delete env.FORCE_COLOR;
	writeFileSync(path, input);

	return execFileAsync(process.execPath, [PRETTIER_BIN, path], { env });
}

async function runBash(script: string): Promise<string> {
	const { stdout } = await execFileAsync(
		'bash',
		['--noprofile', '--norc', '-c', script],
		{ env: { ...process.env, BASH_ENV: '' } }
	);
	return stdout;
}

async function resolveOptions(
	directory: string,
	...filepaths: string[]
): Promise<Array<Record<string, unknown>>> {
	const { stdout } = await execFileAsync(process.execPath, [
		'--input-type=module',
		'--eval',
		RESOLVE_OPTIONS_SCRIPT,
		PRETTIER_ENTRY,
		...filepaths.map((filepath) => join(directory, filepath)),
	]);

	return JSON.parse(stdout) as Array<Record<string, unknown>>;
}

function writeConfig(directory: string, options: object = {}): void {
	const entry = new URL('../../prettier/src/index.ts', import.meta.url).href;

	// `JSON.stringify(options)` would omit properties set to `undefined`.
	const properties = Object.entries(options).map(
		([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`
	);

	writeFileSync(
		join(directory, 'prettier.config.mjs'),
		`import { defineConfig } from ${JSON.stringify(entry)};
export default defineConfig({ ${properties.join(', ')} });
`
	);
}

describe.each([
	['JavaScript', 'oxc', 'babel'],
	['TypeScript', 'oxc-ts', 'typescript'],
	['Shell', 'sh', 'sh'],
] as const)('%s', (_, parser, reference) => {
	test.each(['all', 'full-line'] as const)(
		'keeps Vim and Emacs modelines as written in `%s` mode',
		async (mode) => {
			const shell = parser === 'sh';
			const marker = shell ? '#' : '//';
			const code = shell ? 'echo foo' : 'foo();';
			const prose =
				'These notes explain the values used later in the script.';
			const wrapped = `${marker} These notes explain the values used\n${marker} later in the script.\n`;
			const vim = `${marker} vim: set tabstop=4 shiftwidth=2 expandtab:\n`;
			const emacs = shell
				? '# -*- mode: sh; sh-basic-offset: 2 -*-'
				: '// -*- mode: js; indent-tabs-mode: nil -*-';
			const input = `${marker} ${prose}\n${vim}${marker} ${prose}\n${code} ${emacs}\n\n${code} ${marker} Comment\n`;
			const trailing =
				mode === 'all'
					? `${marker} Comment\n${code}\n`
					: `${code} ${marker} Comment\n`;
			const expectedOutput = `${wrapped}${vim}${wrapped}${code} ${emacs}\n\n${trailing}`;
			const options = {
				...defineConfig(),
				parser,
				printWidth: 38,
				shCommentWrap: mode,
				tsCommentWrap: mode,
				useTabs: false,
			};
			const wrapOff = {
				...options,
				shCommentWrap: 'none',
				tsCommentWrap: 'none',
			} as const;
			const paired = { ...options, parser: reference };

			const output = await format(input, options);

			await expect(format(input, wrapOff)).resolves.toBe(input);
			await expect(
				format(input, { ...wrapOff, parser: reference })
			).resolves.toBe(input);
			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, paired)).resolves.toBe(output);
			await expect(format(output, paired)).resolves.toBe(output);
		}
	);

	test('preserves comments with Vim modeline prefixes while wrapping nearby prose', async () => {
		const shell = parser === 'sh';
		const marker = shell ? '#' : '//';
		const code = shell ? 'echo foo' : 'foo();';
		const modelines = `${marker} Notes about vim>:
${marker} ts=4

${marker} Notes about Vim:
${marker} settings follow

${code} ${marker} Vim>-: setlocal ts=4

${code} ${marker} vim>:

`;
		const input = `${modelines}${marker} These notes explain the values used later in the script.
${code}
`;
		const expectedOutput = `${modelines}${marker} These notes explain the values used
${marker} later in the script.
${code}
`;
		const options = {
			...defineConfig(),
			parser,
			printWidth: 38,
			useTabs: false,
		};
		const wrapOff = {
			...options,
			shCommentWrap: 'none',
			tsCommentWrap: 'none',
		} as const;
		const paired = { ...options, parser: reference };

		const output = await format(input, options);

		await expect(format(input, wrapOff)).resolves.toBe(input);
		await expect(
			format(input, { ...wrapOff, parser: reference })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	});

	test('wraps comments around a modeline in literal text', async () => {
		const shell = parser === 'sh';
		const marker = shell ? '#' : '//';
		const literal = shell
			? 'cat << EOF\n vim: set ts=4:\nEOF\n'
			: 'const foo = `\n vim: set ts=4:\n`;\n';
		const input = `${marker} These notes explain the values used later in the script.\n${literal}`;
		const expectedOutput = `${marker} These notes explain the values used\n${marker} later in the script.\n${literal}`;
		const options = { ...defineConfig(), parser, printWidth: 38 };
		const paired = { ...options, parser: reference };
		const wrapOff = {
			...options,
			shCommentWrap: 'none',
			tsCommentWrap: 'none',
		} as const;

		const output = await format(input, options);

		await expect(format(input, wrapOff)).resolves.toBe(input);
		await expect(
			format(input, { ...wrapOff, parser: reference })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	});

	test('separates the shebang from an editor modeline', async () => {
		const shell = parser === 'sh';
		const shebang = shell ? '#!/bin/sh\n' : '#!/usr/bin/env node\n';
		const rest = shell
			? '# -*- mode: sh; sh-basic-offset: 2 -*-\necho foo\n'
			: '// -*- mode: js; indent-tabs-mode: nil -*-\nfoo();\n';
		const input = shebang + rest;
		const expectedOutput = `${shebang}\n${rest}`;
		const options = { ...defineConfig(), parser, printWidth: 38 };
		const paired = { ...options, parser: reference };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	});

	if (parser !== 'sh') {
		test('preserves the cursor while separating a shebang', async () => {
			const shebang = '#!/usr/bin/env node\n';
			const input = `${shebang}foo();\nfoo();\n// Comment\n${'\n'.repeat(8)}foo();\n`;
			const cursorOffset = input.lastIndexOf('foo') + 1;
			const options = {
				...defineConfig(),
				cursorOffset,
				parser,
				tsCommentWrap: 'none',
			} as const;
			const nativeOutput = await format(input, { parser: reference });
			const expectedOutput = nativeOutput.replace(
				shebang,
				`${shebang}\n`
			);
			const expectedResult = {
				cursorOffset: expectedOutput.lastIndexOf('foo') + 1,
				formatted: expectedOutput,
			};

			const result = await formatWithCursor(input, options);

			expect(result).toMatchObject(expectedResult);
			await expect(
				formatWithCursor(input, { ...options, parser: reference })
			).resolves.toMatchObject(expectedResult);
		});
	}
});

test.each([
	{ ...BASH_ARITHMETIC, filepath: 'foo.md' },
	{ ...BASH_ARITHMETIC, filepath: 'foo.mdx' },
	{ ...BASH_ARITHMETIC, filepath: 'foo.sh' },
	{ ...BASH_SUBSHELL, filepath: 'foo.md' },
	{ ...BASH_SUBSHELL, filepath: 'foo.mdx' },
	{ ...BASH_SUBSHELL, filepath: 'foo.sh' },
])(
	'preserves $behavior when formatting `$filepath` with the resolved config',
	{ timeout: 30_000 },
	async ({
		filepath,
		input,
		output: expectedOutput,
		result: expectedResult,
	}) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path);
		const path = join(directory.path, filepath);
		const isScript = filepath.endsWith('.sh');

		const { stdout: output } = await runPrettier(
			path,
			isScript ? input : `${SHELL_FENCE_START}${input}${SHELL_FENCE_END}`
		);

		expect(output).toBe(
			isScript
				? expectedOutput
				: `${SHELL_FENCE_START}${expectedOutput}${SHELL_FENCE_END}`
		);
		await expect(runPrettier(path, output)).resolves.toHaveProperty(
			'stdout',
			output
		);

		const script = isScript
			? output
			: output.slice(SHELL_FENCE_START.length, -SHELL_FENCE_END.length);

		await expect(runBash(input)).resolves.toBe(expectedResult);
		await expect(runBash(script)).resolves.toBe(expectedResult);
	}
);

test.each([
	{
		filepath: '.releaserc',
		input: '{branches: [main, next]}',
		output: 'branches:\n  - main\n  - next\n',
	},
	{
		filepath: '.releaserc.json',
		input: '{"plugins":["foo","bar"],"branches":["main","next"]}',
		output: '{\n\t"branches": [\n\t\t"main",\n\t\t"next"\n\t],\n\t"plugins": [\n\t\t"foo",\n\t\t"bar"\n\t]\n}\n',
	},
	{
		filepath: 'foo.md',
		input: '---\nfoo: "bar"\n---\n\n<div   id="foo"   class="bar">baz</div>\n\n```json\n[1,2]\n```\n',
		output: '---\nfoo: bar\n---\n\n<div\n    id="foo"\n    class="bar"\n>\n    baz\n</div>\n\n```json\n[\n    1,\n    2\n]\n```\n',
	},
	{
		filepath: 'package.json',
		input: '{"scripts":{"foo":"bar"},"description":"foo","name":"foo","version":"1.0.0"}',
		output: '{\n\t"name": "foo",\n\t"version": "1.0.0",\n\t"description": "foo",\n\t"scripts": {\n\t\t"foo": "bar"\n\t}\n}\n',
	},
])(
	'formats `$filepath` with the resolved config',
	{ timeout: 30_000 },
	async ({ filepath, input, output: expectedOutput }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path);
		const path = join(directory.path, filepath);

		const { stdout: output } = await runPrettier(path, input);

		expect(output).toBe(expectedOutput);
		await expect(runPrettier(path, output)).resolves.toHaveProperty(
			'stdout',
			output
		);
	}
);

test.each([
	{
		filepath: 'foo.json',
		input: '{"foo":{"qux":1,"baz":2}}',
		option: 'jsonRecursiveSort',
		options: { jsonRecursiveSort: false },
		output: '{\n\t"foo": {\n\t\t"qux": 1,\n\t\t"baz": 2\n\t}\n}\n',
	},
	{
		filepath: 'foo.json',
		input: '{"$schema":"foo","bar":1,"baz":2}',
		option: 'jsonSortOrder',
		options: { jsonSortOrder: ['baz', '*'] },
		output: '{\n\t"baz": 2,\n\t"$schema": "foo",\n\t"bar": 1\n}\n',
	},
	{
		filepath: 'package.json',
		input: '{"name":"foo","version":"1.0.0"}',
		option: 'packageSortOrder',
		options: { packageSortOrder: ['version', 'name'] },
		output: '{\n\t"version": "1.0.0",\n\t"name": "foo"\n}\n',
	},
	{
		filepath: 'foo.yaml',
		input: 'foo: A paragraph of prose that is long enough to exceed the print width of eighty characters.\n',
		option: 'proseWrap',
		options: { proseWrap: 'always' },
		output: 'foo:\n  A paragraph of prose that is long enough to exceed the print width of eighty\n  characters.\n',
	},
	{
		filepath: 'foo.ts',
		input: 'const foo = markdown`\n\tA paragraph of prose that is long enough to exceed the print width of eighty characters.\n`;\n',
		option: 'proseWrap',
		options: { proseWrap: 'always' },
		output: 'const foo = markdown`\n\tA paragraph of prose that is long enough to exceed the print width of eighty\n\tcharacters.\n`;\n',
	},
	{
		filepath: 'foo.md',
		input: '---\nfoo: [bar, baz]\n---\n\nQux.\n',
		option: 'yamlCollectionStyle',
		options: { yamlCollectionStyle: 'block' },
		output: '---\nfoo:\n    - bar\n    - baz\n---\n\nQux.\n',
	},
])(
	'applies a top-level `$option` to `$filepath`',
	{ timeout: 30_000 },
	async ({ filepath, input, options, output: expectedOutput }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, options);
		const path = join(directory.path, filepath);

		const { stdout: output } = await runPrettier(path, input);

		expect(output).toBe(expectedOutput);
		await expect(runPrettier(path, output)).resolves.toHaveProperty(
			'stdout',
			output
		);
	}
);

test.each([
	{
		filepath: 'foo.css',
		option: 'printWidth',
		reference: 'foo.ts',
		value: 120,
	},
	{
		filepath: 'foo.css',
		option: 'singleQuote',
		reference: 'foo.ts',
		value: true,
	},
	{
		filepath: 'foo.html',
		option: 'printWidth',
		reference: 'foo.ts',
		value: 120,
	},
	{
		filepath: 'foo.md',
		option: 'htmlFragmentPrintWidth',
		reference: 'foo.mdx',
		value: 40,
	},
	{
		filepath: 'foo.md',
		option: 'htmlFragmentSingleAttributePerLine',
		reference: 'foo.mdx',
		value: false,
	},
	{
		filepath: 'foo.md',
		option: 'proseWrap',
		reference: 'foo.yaml',
		value: 'always',
	},
	{ filepath: 'foo.md', option: 'useTabs', reference: 'foo.ts', value: true },
	{
		filepath: 'foo.mdx',
		option: 'proseWrap',
		reference: 'foo.yaml',
		value: 'always',
	},
	{
		filepath: 'foo.mdx',
		option: 'shUseTabs',
		reference: 'foo.sh',
		value: true,
	},
	{ filepath: 'foo.yaml', option: 'tabWidth', reference: 'foo.ts', value: 8 },
	{
		filepath: 'foo.yaml',
		option: 'useTabs',
		reference: 'foo.ts',
		value: true,
	},
	{
		filepath: 'foo.yaml',
		option: 'yamlCollectionStyle',
		reference: 'foo.md',
		value: 'flow',
	},
	{
		filepath: 'tsconfig.json',
		option: 'jsonSortOrder',
		reference: 'foo.json',
		value: ['foo'],
	},
])(
	'prefers the built-in `$option` override for `$filepath` to the top-level value',
	{ timeout: 30_000 },
	async ({ filepath, option, reference, value }) => {
		using baseDirectory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(baseDirectory.path);
		writeConfig(directory.path, { [option]: value });
		const [expectedOptions = {}] = await resolveOptions(
			baseDirectory.path,
			filepath
		);

		const [options = {}, referenceOptions = {}] = await resolveOptions(
			directory.path,
			filepath,
			reference
		);

		expect(referenceOptions[option]).not.toStrictEqual(
			expectedOptions[option]
		);
		expect(options[option]).toStrictEqual(expectedOptions[option]);
	}
);

test(
	'formats raw HTML in `FOO.MD` without the built-in Markdown override',
	{ timeout: 30_000 },
	async () => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path);
		const path = join(directory.path, 'FOO.MD');
		const input = [
			'# Title',
			'',
			'<div class="a" id="b" data-x="y">hello</div>',
			'',
			'<div class="a">A paragraph of prose inside an HTML fragment that runs past eighty columns.</div>',
			'',
		].join('\n');

		const { stdout: output } = await runPrettier(path, input);

		expect(output).toBe(
			[
				'# Title',
				'',
				'<div class="a" id="b" data-x="y">hello</div>',
				'',
				'<div class="a">',
				'\tA paragraph of prose inside an HTML fragment that runs past eighty columns.',
				'</div>',
				'',
			].join('\n')
		);
		await expect(runPrettier(path, output)).resolves.toHaveProperty(
			'stdout',
			output
		);
	}
);

test.each([
	{ filepath: 'foo.css', option: 'printWidth', topLevel: 120, value: 60 },
	{
		filepath: 'foo.md',
		option: 'proseWrap',
		topLevel: 'always',
		value: 'preserve',
	},
	{ filepath: 'foo.yaml', option: 'tabWidth', topLevel: 8, value: 6 },
])(
	'prefers the custom `$option` override for `$filepath` to the built-in value',
	{ timeout: 30_000 },
	async ({ filepath, option, topLevel, value }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path, {
			[option]: topLevel,
			overrides: [{ files: [filepath], options: { [option]: value } }],
		});

		const [options] = await resolveOptions(directory.path, filepath);

		expect(options).toHaveProperty(option, value);
	}
);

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
