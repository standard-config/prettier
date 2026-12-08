import { execFile } from 'node:child_process';
import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { format, formatWithCursor } from 'prettier';
import { describe, expect, test } from 'vite-plus/test';
import { defineConfig } from '../../prettier/src/index.ts';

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

function writeConfig(directory: string, options: object = {}): void {
	const entry = new URL('../../prettier/src/index.ts', import.meta.url).href;
	writeFileSync(
		join(directory, 'prettier.config.mjs'),
		`import { defineConfig } from ${JSON.stringify(entry)};
export default defineConfig(${JSON.stringify(options)});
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
