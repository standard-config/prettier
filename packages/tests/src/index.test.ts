import { execFile } from 'node:child_process';
import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { format, formatWithCursor } from 'prettier';
import { expect, test } from 'vite-plus/test';
import { defineConfig } from '../../prettier/src/index.ts';

const PRETTIER_BIN = fileURLToPath(
	import.meta.resolve('prettier/bin/prettier.cjs')
);
const SHELL_FENCE_END = '```\n';
const SHELL_FENCE_START = '```bash\n';
const TEST_TYPESCRIPT = 'const foo: number = 1;\n';
const TEST_YAML = '{ foo: bar }\n';
const execFileAsync = promisify(execFile);
const EDITOR_PARSER_PAIRS = [
	['oxc', 'babel'],
	['oxc-ts', 'typescript'],
	['sh', 'sh'],
] as const;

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

test.each(
	EDITOR_PARSER_PAIRS.flatMap(([parser, reference]) =>
		(['all', 'full-line'] as const).map((mode) => ({
			mode,
			parser,
			reference,
		}))
	)
)(
	'keeps Vim and Emacs modelines as written in `$mode` mode with the `$parser` parser',
	async ({ mode, parser, reference }) => {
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

test.each(EDITOR_PARSER_PAIRS)(
	'preserves comments with Vim modeline prefixes while wrapping nearby prose with the `%s` parser',
	async (parser, reference) => {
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
	}
);

test.each(EDITOR_PARSER_PAIRS)(
	'wraps comments around a modeline in literal text with the `%s` parser',
	async (parser, reference) => {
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
	}
);

test.each(EDITOR_PARSER_PAIRS)(
	'separates the shebang from an editor modeline with the `%s` parser',
	async (parser, reference) => {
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
	}
);

test.each([
	['oxc', 'babel'],
	['oxc-ts', 'typescript'],
] as const)(
	'preserves the cursor while separating a shebang with the `%s` parser',
	async (parser, reference) => {
		const shebang = '#!/usr/bin/env node\n';
		const prefix = `${shebang}foo();\nfoo();\n// Comment\n`;
		const input = `${prefix}${'\n'.repeat(8)}foo();\n`;
		const native = `${prefix}\nfoo();\n`;
		const expectedOutput = native.replace(shebang, `${shebang}\n`);
		const options = {
			...defineConfig(),
			parser,
			tsCommentWrap: 'none',
		} as const;
		const paired = { ...options, parser: reference };
		const cursorOffset = input.lastIndexOf('foo') + 1;
		const expectedCursor = expectedOutput.lastIndexOf('foo') + 1;
		const output = await formatWithCursor(input, {
			...options,
			cursorOffset,
		});

		await expect(format(input, { parser: reference })).resolves.toBe(
			native
		);
		expect(output.formatted).toBe(expectedOutput);
		expect(output.cursorOffset).toBe(expectedCursor);
		await expect(
			formatWithCursor(input, { ...paired, cursorOffset })
		).resolves.toMatchObject({
			formatted: expectedOutput,
			cursorOffset: expectedCursor,
		});
		await expect(format(output.formatted, options)).resolves.toBe(
			expectedOutput
		);
		await expect(format(output.formatted, paired)).resolves.toBe(
			expectedOutput
		);
	}
);

test.each(['foo.md', 'foo.mdx', 'foo.sh'])(
	'preserves arithmetic expansions when formatting `%s` with the resolved config',
	{ timeout: 30_000 },
	async (filepath) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path);
		const path = join(directory.path, filepath);
		const isScript = filepath.endsWith('.sh');
		const input = [
			"n='1 + 2'",
			'  printf \'%s\\n\' "$(( $n * 2 ))"',
			"n='1 || 2'",
			'  printf \'%s\\n\' "$(( $n + 1 ))" "$(( 2 + 3 ))"',
			'',
		].join('\n');
		const expectedOutput = [
			"n='1 + 2'",
			'printf \'%s\\n\' "$(($n * 2))"',
			"n='1 || 2'",
			'printf \'%s\\n\' "$(($n + 1))" "$((2 + 3))"',
			'',
		].join('\n');
		const { stdout: output } = await runPrettier(
			path,
			isScript ? input : `${SHELL_FENCE_START}${input}${SHELL_FENCE_END}`
		);
		const script = isScript
			? output
			: output.slice(SHELL_FENCE_START.length, -SHELL_FENCE_END.length);

		expect(output).toBe(
			isScript
				? expectedOutput
				: `${SHELL_FENCE_START}${expectedOutput}${SHELL_FENCE_END}`
		);

		const { stdout: secondPass } = await runPrettier(path, output);

		expect(secondPass).toBe(output);

		const expectedResult = await runBash(input);

		expect(expectedResult).toBe('5\n1\n5\n');
		await expect(runBash(script)).resolves.toBe(expectedResult);
	}
);

test.each(['foo.md', 'foo.mdx', 'foo.sh'])(
	'preserves Bash subshell depth when formatting `%s` with the resolved config',
	{ timeout: 30_000 },
	async (filepath) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		writeConfig(directory.path);
		const path = join(directory.path, filepath);
		const isScript = filepath.endsWith('.sh');
		const input = '( (echo "$BASH_SUBSHELL") )\necho    foo\n';
		const expectedOutput = '( (echo "$BASH_SUBSHELL") )\necho foo\n';
		const { stdout: output } = await runPrettier(
			path,
			isScript ? input : `${SHELL_FENCE_START}${input}${SHELL_FENCE_END}`
		);
		const script = isScript
			? output
			: output.slice(SHELL_FENCE_START.length, -SHELL_FENCE_END.length);

		const expectedResult = await runBash(input);

		expect(expectedResult).toBe('2\nfoo\n');
		await expect(runBash(script)).resolves.toBe(expectedResult);
		expect(output).toBe(
			isScript
				? expectedOutput
				: `${SHELL_FENCE_START}${expectedOutput}${SHELL_FENCE_END}`
		);

		const { stdout: secondPass } = await runPrettier(path, output);

		expect(secondPass).toBe(output);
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

		const { stdout: secondPass } = await runPrettier(path, output);

		expect(secondPass).toBe(output);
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

		const secondPass = await runPrettier(path, stdout);

		expect(secondPass.stdout).toBe(stdout);
		expect(secondPass.stderr).toBe('');
	}
);

test('recognizes shipped options and warns about unknown options with an empty replacement list', async () => {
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
	'uses the option declaration from a plugin resolved relative to the consumer config when formatting `$filepath`',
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
