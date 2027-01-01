import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import { resolveOptions, runPrettier, writeConfig } from './cli.ts';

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

		const { stderr, stdout: output } = await runPrettier(path, input);

		expect(stderr).toBe('');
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
		await expect(runPrettier(path, output)).resolves.toStrictEqual({
			stderr: '',
			stdout: output,
		});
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
