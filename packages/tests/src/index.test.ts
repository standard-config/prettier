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
const VIM_PARSER_PAIRS = [
	['oxc', 'babel'],
	['oxc-ts', 'typescript'],
	['sh', 'sh'],
] as const;

function getVimReflowCases(shell: boolean) {
	const marker = shell ? '#' : '//';
	const code = shell ? 'echo foo' : 'foo();';
	const modeline = `${marker} vim: set ts=4:\n`;
	const notice = `${marker} Leading notice with enough text to split into several lines and thereby displace this modeline.\n`;
	const prose = `${marker} Ordinary prose beside the modeline still needs to wrap to the chosen width.\n`;
	const wrappedProse = shell
		? '# Ordinary prose beside the\n# modeline still needs to wrap\n# to the chosen width.\n'
		: '// Ordinary prose beside the\n// modeline still needs to wrap\n// to the chosen width.\n';
	const notes = ['Notes:', 'one', 'two', 'three', 'four', 'five']
		.map((line) => `${marker} ${line}\n`)
		.join('');
	const body = `${code}\n`.repeat(10);
	const directive = shell ? '' : '// eslint-disable no-console\n';
	const block = shell ? '' : '/* eslint-disable no-console */\n';
	const literal = shell
		? 'cat << EOF\n vim: set ts=4:\nEOF\n'
		: 'const foo = `\n vim: set ts=4:\n`;\n';
	const overlap = `${notice}${`${code}\n`.repeat(3)}${modeline}${marker} vim: set ts=6:\n${code}\n`;

	return [
		{
			name: 'near the start, with adjacent prose',
			input: notice + modeline + prose + directive + body,
			output: notice + modeline + wrappedProse + block + body,
		},
		{
			name: 'near the end, with adjacent prose',
			input: body + prose + modeline + notice,
			output: body + wrappedProse + modeline + notice,
		},
		{
			name: 'outside the front window',
			input: notes + modeline + body,
			output: notes + modeline + body,
		},
		{
			name: 'outside the back window',
			input: body + modeline + notes,
			output: body + modeline + notes,
		},
		{
			name: 'where the front and back scans overlap',
			input: overlap,
			output: overlap,
		},
		{
			name: 'inside literal text',
			input: notice + literal + body + prose,
			output: notice + literal + body + wrappedProse,
		},
	];
}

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
	VIM_PARSER_PAIRS.flatMap(([parser, reference]) =>
		getVimReflowCases(parser === 'sh').flatMap((fixture) =>
			(['all', 'full-line'] as const).map((mode) => ({
				...fixture,
				mode,
				parser,
				reference,
			}))
		)
	)
)(
	'preserves Vim modelines $name in `$mode` wrapping with the `$parser` parser',
	async ({ input, mode, output: expectedOutput, parser, reference }) => {
		const options = {
			...defineConfig(),
			parser,
			printWidth: 32,
			shCommentWrap: mode,
			tsCommentWrap: mode,
			useTabs: false,
		};
		const wrapOff = {
			...options,
			shCommentWrap: 'none',
			tsCommentWrap: 'none',
		} as const;
		const output = await format(input, options);

		await expect(format(input, wrapOff)).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);

		const paired = { ...options, parser: reference };

		await expect(
			format(input, { ...wrapOff, parser: reference })
		).resolves.toBe(input);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	}
);

test.each(VIM_PARSER_PAIRS)(
	'keeps trailing comments from displacing a Vim modeline with the `%s` parser',
	async (parser, reference) => {
		const shell = parser === 'sh';
		const code = shell ? 'echo foo' : 'foo();';
		const marker = shell ? '#' : '//';
		const modeline = `${marker} vim: set ts=4:\n`;
		const prefix = `${code} ${marker} Comment 1\n${modeline}${`${code}\n`.repeat(10)}`;
		const input = `${prefix}${code} ${marker} Comment 2\n`;
		const expectedOutput = `${prefix}${marker} Comment 2\n${code}\n`;
		const options = { ...defineConfig(), parser };
		const wrapOff = {
			...options,
			shCommentWrap: 'none',
			tsCommentWrap: 'none',
		} as const;
		const output = await format(input, options);

		await expect(format(input, wrapOff)).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);

		const paired = { ...options, parser: reference };

		await expect(
			format(input, { ...wrapOff, parser: reference })
		).resolves.toBe(input);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	}
);

test.each(
	[
		{ wraps: true, payload: 'Some settings differ, for ex:' },
		{ wraps: true, payload: 'Configure vim: :: \t:' },
		{ wraps: true, payload: 'Configure vim: set ts=4' },
		{ wraps: true, payload: 'Configure vim: set ts=4\\:' },
		{ wraps: false, payload: 'Configure vim: set ts=4:' },
		{ wraps: false, payload: 'For ex: one setting.' },
		{ wraps: true, payload: 'vim>: set : vi:ts=4' },
		{
			wraps: true,
			payload: 'vim<-1: ts=4',
			paragraph: ['vim<-1: ts=4 the default tab width.'],
		},
		{
			wraps: true,
			payload: 'Vim=-1: set ts=4:',
			paragraph: ['Vim=-1: set ts=4: the default tab', 'width.'],
		},
		{ wraps: false, payload: 'vim=0: set : vi:ts=4' },
		{ wraps: false, payload: 'vim>-: set : vi:ts=4' },
		{ wraps: false, payload: 'vim>9999: set : vi:ts=4' },
	].flatMap((fixture) =>
		VIM_PARSER_PAIRS.map(([parser, reference]) => ({
			...fixture,
			parser,
			reference,
		}))
	)
)(
	'formats around the physical modeline payload `$payload` with the `$parser` parser',
	async ({ paragraph, parser, payload, reference, wraps }) => {
		const shell = parser === 'sh';
		const marker = shell ? '#' : '//';
		const code = shell ? 'echo foo\n' : 'foo();\n';
		const notice = `${marker} Comment explains this constant in enough detail that it must wrap at the width.\n`;
		const wrapped = shell
			? '# Comment explains this constant in\n# enough detail that it must wrap at the\n# width.\n'
			: '// Comment explains this constant in\n// enough detail that it must wrap at\n// the width.\n';
		const comments = [payload, 'the default tab width.'];
		const formatComments = (lines: string[]) =>
			lines.map((line) => `${marker} ${line}\n`).join('');
		const input =
			notice +
			code.repeat(10) +
			formatComments(comments) +
			code.repeat(40);
		const expectedOutput =
			(wraps ? wrapped : notice) +
			code.repeat(10) +
			formatComments(paragraph ?? comments) +
			code.repeat(40);
		const options = { ...defineConfig(), parser, printWidth: 40 };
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

test.each(VIM_PARSER_PAIRS)(
	'preserves Vim prefix recognition while joining and wrapping prose with the `%s` parser',
	async (parser, reference) => {
		const shell = parser === 'sh';
		const marker = shell ? '#' : '//';
		const code = shell ? 'echo foo\n' : 'foo();\n';
		const prefix = `${marker} Editor notes for contributors. Vim: settings follow\n${code}${marker} Notes about Vim:\n${marker} settings follow\n${code}${marker} Notes about vim>:\n${marker} ts=4\n${code}${marker} Editor notes for contributors. vim>: ts=4\n${code.repeat(12)}`;
		const prose = `${marker} Editor notes for contributors.\u00A0Vim: settings follow\n${code}${marker} This unrelated comment can still wrap across several lines.\n${code}`;
		const wrapped = `${marker} Editor notes for contributors.\u00A0Vim:\n${marker} settings follow\n${code}${marker} This unrelated comment can still wrap\n${marker} across several lines.\n${code}`;
		const input = prefix + prose;
		const expectedOutput = prefix + wrapped;
		const options = { ...defineConfig(), parser, printWidth: 40 };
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

test.each(VIM_PARSER_PAIRS)(
	'leaves a shebang directly above code when a separator would displace a Vim modeline with the `%s` parser',
	async (parser, reference) => {
		const shell = parser === 'sh';
		const code = shell ? 'echo foo' : 'foo();';
		const marker = shell ? '#' : '//';
		const shebang = shell ? '#!/bin/sh\n' : '#!/usr/bin/env node\n';
		const branch = shell
			? 'if   true;then\necho    foo\nfi\n'
			: 'if (foo) { bar(); }\n';
		const expectedBranch = shell
			? 'if true; then\n  echo foo\nfi\n'
			: 'if (foo) {\n  bar();\n}\n';
		const rest = `${marker} vim: set ts=4:\n${`${code}\n`.repeat(10)}`;
		const input = shebang + branch + rest;
		const expectedOutput = shebang + expectedBranch + rest;
		const options = {
			...defineConfig(),
			parser,
			tabWidth: 2,
			useTabs: false,
		};
		const wrapOff = {
			...options,
			shCommentWrap: 'none',
			tsCommentWrap: 'none',
		} as const;
		const output = await format(input, options);

		await expect(format(input, wrapOff)).resolves.toBe(expectedOutput);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(output, wrapOff)).resolves.toBe(output);

		const paired = { ...options, parser: reference };

		await expect(
			format(input, { ...wrapOff, parser: reference })
		).resolves.toBe(output);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	}
);

test.each([
	['oxc', 'babel'],
	['oxc-ts', 'typescript'],
] as const)(
	'separates a shebang when the native layout keeps the modeline eligible with the `%s` parser',
	async (parser, reference) => {
		const shebang = '#!/usr/bin/env node\n';
		const prefix = `${shebang}foo();\nfoo();\n// vim: set ts=4:\n`;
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
