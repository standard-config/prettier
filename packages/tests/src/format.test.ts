import { execFile } from 'node:child_process';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from 'vite-plus/test';
import { runPrettier, writeConfig } from './cli.ts';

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

const SHELL_FENCE_END = '```\n';

const SHELL_FENCE_START = '```bash\n';

const execFileAsync = promisify(execFile);

async function runBash(script: string): Promise<string> {
	const { stdout } = await execFileAsync(
		'bash',
		['--noprofile', '--norc', '-c', script],
		{ env: { ...process.env, BASH_ENV: '' } }
	);
	return stdout;
}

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
