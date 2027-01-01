import type {
	Options,
	Parser,
	ParserOptions,
	Plugin,
	Printer,
	SupportLanguage,
	SupportOption,
} from 'prettier';
import type { PluginOptions } from './index.ts';
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { format, getFileInfo } from 'prettier';
import { ParseError, print } from 'sh-syntax';
import {
	describe,
	expect,
	expectTypeOf,
	onTestFinished,
	test,
	vi,
} from 'vite-plus/test';
import * as pluginShell from './index.ts';

const TEST_SHELL = `#!/bin/sh

# shellcheck source=./lib/common.sh
. "$(dirname "$0")/lib/common.sh"

# Keep two weeks of daily archives before the oldest ones are deleted, which
# matches
# the retention period of the offsite backups
RETENTION_DAYS=14

# Leave the tilde unexpanded, since the backup host resolves the archive path against its own home directory
# shellcheck disable=SC2088
ARCHIVE_DIR='~/Backups/logs'

# Compresses every log file in the current directory with one of these methods:
# - \`gzip\`, which is the default and runs on every supported system without extra packages
# - \`zstd\`, which compresses faster
#   but needs to be installed separately
#
# Arguments:
#   $1  Compression method, which falls back to \`gzip\` when the caller passes an empty value
compress_logs() {
  case "$1" in
    # Treat an empty method as the default, since cron jobs written before \`zstd\` support pass no argument at all
    '' | gzip)
      gzip -9 -- *.log # Overwrites existing archives, which only happens after an interrupted run
      ;;
  esac

  cat << EOF > README
# The nightly rotation job compresses the archives in this directory, so change the job instead of these files
EOF
}
`;

const TORQUE_SCRIPT = [
	'  #PBS -l nodes=1 \\   ',
	'# Loose backslash \\   ',
	'#PBS -q batch',
	'#PBS -v FOO=first\\',
	'#second\\   ',
	'#PBS -N foo',
	'# PBS -l nodes=3 \\   ',
	'echo    one',
	'cat <<EOF',
	'#PBS -l nodes=4 \\   ',
	'EOF',
	'',
].join('\n');

const TORQUE_SCRIPT_OUTPUT = TORQUE_SCRIPT.replace(
	'Loose backslash \\   ',
	'Loose backslash \\'
)
	.replace('# PBS -l nodes=3 \\   ', '# PBS -l nodes=3 \\')
	.replace('echo    one', 'echo one')
	.replace('cat <<EOF', 'cat << EOF');

test('exposes correct public API', () => {
	expectTypeOf(pluginShell).toExtend<Plugin>();
	expectTypeOf(pluginShell.languages).toExtend<SupportLanguage[]>();
	expectTypeOf(
		(key: keyof PluginOptions) => pluginShell.options[key]
	).returns.toExtend<SupportOption>();
	expectTypeOf(pluginShell.parsers.bats).toExtend<Parser>();
	expectTypeOf(pluginShell.parsers.sh).toExtend<Parser>();
	expectTypeOf(pluginShell.parsers.zsh).toExtend<Parser>();
	expectTypeOf(pluginShell.printers.sh).toExtend<Printer>();

	expect(pluginShell).toHaveProperty('languages');
	expect(pluginShell.languages).toMatchInlineSnapshot(`
		[
		  {
		    "aliases": [
		      "abuild",
		      "apkbuild",
		      "bash",
		      "envrc",
		      "husky",
		      "openrc",
		      "sh",
		      "shell-script",
		    ],
		    "extensions": [
		      ".bash",
		      ".bats",
		      ".command",
		      ".ebuild",
		      ".eclass",
		      ".sbatch",
		      ".sh",
		      ".sh.in",
		      ".slurm",
		      ".tmux",
		      ".tool",
		      ".zsh",
		      ".zsh-theme",
		    ],
		    "filenames": [
		      ".bash_aliases",
		      ".bash_functions",
		      ".bash_logout",
		      ".bash_profile",
		      ".bashrc",
		      ".envrc",
		      ".profile",
		      ".xinitrc",
		      ".xsession",
		      ".zlogin",
		      ".zlogout",
		      ".zprofile",
		      ".zshenv",
		      ".zshrc",
		      "APKBUILD",
		      "bash_aliases",
		      "bash_logout",
		      "bash_profile",
		      "bashrc",
		      "PKGBUILD",
		      "xinitrc",
		      "xsession",
		      "zlogin",
		      "zlogout",
		      "zprofile",
		      "zshenv",
		      "zshrc",
		    ],
		    "interpreters": [
		      "bash",
		      "bats",
		      "openrc-run",
		      "sh",
		      "zsh",
		    ],
		    "isSupported": [Function],
		    "name": "Shell",
		    "parsers": [
		      "sh",
		    ],
		    "vscodeLanguageIds": [
		      "shellscript",
		    ],
		  },
		  {
		    "name": "Bats",
		    "parsers": [
		      "bats",
		    ],
		  },
		  {
		    "name": "Zsh",
		    "parsers": [
		      "zsh",
		    ],
		  },
		]
	`);

	expect(pluginShell).toHaveProperty('options');
	expect(pluginShell.options).toHaveProperty('shCommentWrap');
	expect(pluginShell.options).toHaveProperty('shTabWidth.default', 2);
	expect(pluginShell.options).toHaveProperty('shUseTabs.default', false);

	expect(pluginShell).toHaveProperty('parsers');
	expect(pluginShell.parsers).toHaveProperty('bats');
	expect(pluginShell.parsers).toHaveProperty('sh');
	expect(pluginShell.parsers).toHaveProperty('zsh');

	expect(pluginShell).toHaveProperty('printers');
	expect(pluginShell.printers).toHaveProperty('sh');

	expectTypeOf(pluginShell.options.shCommentWrap.choices)
		.items.toHaveProperty('value')
		.toEqualTypeOf<NonNullable<PluginOptions['shCommentWrap']>>();

	expectTypeOf<PluginOptions>().toEqualTypeOf<{
		shCommentWrap?: 'all' | 'full-line' | 'none' | undefined;
		shTabWidth?: number | undefined;
		shUseTabs?: boolean | undefined;
	}>();
});

test('formats shell comments', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
	};

	const output = await format(TEST_SHELL, options);

	expect(output).toMatchSnapshot();
	await expect(format(output, options)).resolves.toBe(output);
});

test.each(['@noformat', '@noprettier'])(
	'formats despite `%s` when `checkIgnorePragma` is enabled',
	async (pragma) => {
		const input = `# ${pragma}\necho    foo\n`;

		const expectedOutput = await format(input, {
			parser: 'sh',
			plugins: [pluginShell],
		});

		const options = {
			checkIgnorePragma: true,
			parser: 'sh',
			plugins: [pluginShell],
		};

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('formats without adding a pragma when `insertPragma` is enabled', async () => {
	const input = 'echo    foo\n';

	const expectedOutput = await format(input, {
		parser: 'sh',
		plugins: [pluginShell],
	});

	const options = {
		insertPragma: true,
		parser: 'sh',
		plugins: [pluginShell],
	};

	const output = await format(input, options);

	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `parser` on a path that would infer shell', async () => {
	const options = {
		filepath: '.hooks/pre-commit',
		parser: 'babel',
		plugins: [pluginShell],
	};

	const output = await format('const foo={bar:1}\n', options);

	expect(output).toBe('const foo = { bar: 1 };\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `printWidth`', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		printWidth: 12,
	};

	const output = await format('# foo bar baz qux\n', options);

	expect(output).toBe('# foo bar\n# baz qux\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `requirePragma`', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		requirePragma: true,
	};

	const output = await format('# foo\n# @format\nbar    baz\n', options);

	expect(output).toBe('# foo\n#\n# @format\nbar baz\n');
	await expect(format(output, options)).resolves.toBe(output);

	await expect(
		format(output.replace('bar baz', 'bar    baz'), options)
	).resolves.toBe(output);
	await expect(format('foo    bar\n', options)).resolves.toBe('foo    bar\n');
});

test('ignores `tabWidth` and `useTabs`', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		tabWidth: 4,
		useTabs: true,
	};

	const output = await format('foo() {\nbar\n}\n', options);

	expect(output).toBe('foo() {\n  bar\n}\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('supports `shCommentWrap`', async () => {
	const input = '# foo bar baz\n# qux\ncorge # grault\n';
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const outputs = {
		'all': await format(input, {
			...options,
			shCommentWrap: 'all',
		}),
		'full-line': await format(input, {
			...options,
			shCommentWrap: 'full-line',
		}),
		'none': await format(input, {
			...options,
			shCommentWrap: 'none',
		}),
	};

	expect(outputs).toStrictEqual({
		'all': '# foo bar baz qux\n#\n# grault\ncorge\n',
		'full-line': '# foo bar baz qux\ncorge # grault\n',
		'none': await print(input, { simplify: false }),
	});
	await expect(
		format(outputs.all, { ...options, shCommentWrap: 'all' })
	).resolves.toBe(outputs.all);
	await expect(
		format(outputs['full-line'], {
			...options,
			shCommentWrap: 'full-line',
		})
	).resolves.toBe(outputs['full-line']);
});

test('supports `shTabWidth`', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		shTabWidth: 4,
	};

	const output = await format('foo() {\nbar\n}\n', options);

	expect(output).toBe('foo() {\n    bar\n}\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('supports `shUseTabs`', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		printWidth: 16,
		shTabWidth: 4,
		shUseTabs: true,
	};

	const output = await format(
		'foo() {\n  # bar baz qux\n  quux\n}\n',
		options
	);

	expect(output).toBe('foo() {\n\t# bar baz\n\t# qux\n\tquux\n}\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each(['all', 'full-line'] as const)(
	'wraps paragraphs around a CSpell target in `%s` mode',
	async (shCommentWrap) => {
		const input =
			'# foo\n# bar baz qux quux corge grault\n#\n# garply\n# waldo fred\n#\n# cspell:disable-next-line\n# foo bar baz qux quux corge grault\n# qux\n# quux\n\n# foo\n';
		const options = {
			parser: 'sh',
			plugins: [pluginShell],
			printWidth: 19,
			shCommentWrap,
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			'# foo bar baz qux\n# quux corge grault\n#\n# garply waldo fred\n#\n# cspell:disable-next-line\n# foo bar baz qux quux corge grault\n# qux quux\n\n# foo\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each([
	{
		context: 'an open code fence',
		input: '# Run foo with the arguments from bar.\n# - ```sh\n# shellcheck disable=SC2086\nfoo $bar\n',
		output: '# Run foo with the\n# arguments from bar.\n# - ```sh\n#\n# shellcheck disable=SC2086\nfoo $bar\n',
	},
	{
		context: 'an open HTML block',
		input: '# - <div>\n# shellcheck disable=SC2086\nfoo $bar\n',
		output: '# - <div>\n#\n# shellcheck disable=SC2086\nfoo $bar\n',
	},
])(
	'inserts one separator before a directive after $context',
	async ({ input, output: expectedOutput }) => {
		const options = {
			parser: 'sh',
			plugins: [pluginShell],
			printWidth: 24,
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('wraps independent prose after a trailing Prettier ignore marker', async () => {
	const input =
		'echo a # prettier-ignore\n# This comment belongs to the next statement and wraps independently.\necho b\n';
	const expected =
		'echo a # prettier-ignore\n# This comment belongs to the next\n# statement and wraps independently.\necho b\n';
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 40,
	};

	await expect(format(input, options)).resolves.toBe(expected);
	await expect(format(expected, options)).resolves.toBe(expected);
});

test('keeps directives that cover the next line next to their code', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
	};

	const input = '# foo\n# nosemgrep: bar\neval "$baz" # qux\n';

	await expect(format(input, options)).resolves.toBe(input);
});

test.each([
	{
		input: '# prettier-ignore\nfoo # bar\n',
		output: '# prettier-ignore\nfoo # bar\n',
	},
	{
		input: 'if foo; then\n  bar\n# prettier-ignore\nelse # baz\n  qux\nfi\n',
		output: 'if foo; then\n  bar\n# prettier-ignore\nelse # baz\n  qux\nfi\n',
	},
	{
		input: 'if foo; then\n  bar\n    # prettier-ignore\nelif baz; then # qux\n  quux\nfi\n',
		output: 'if foo; then\n  bar\n  # prettier-ignore\nelif baz; then # qux\n  quux\nfi\n',
	},
	{
		input: 'if foo; then\n  if bar; then\n    baz\n  # eslint-disable-next-line\n  else # qux\n    quux\n  fi\nfi\n',
		output: 'if foo; then\n  if bar; then\n    baz\n  # eslint-disable-next-line\n  else # qux\n    quux\n  fi\nfi\n',
	},
	{
		input: 'if foo; then\n  if bar; then\n    baz\n# biome-ignore lint: qux\n  elif quux; then # corge\n    grault\n  fi\nfi\n',
		output: 'if foo; then\n  if bar; then\n    baz\n    # biome-ignore lint: qux\n  elif quux; then # corge\n    grault\n  fi\nfi\n',
	},
	{
		input: 'if foo; then\n  bar # v8 ignore next\nelse # baz\n  qux\nfi\n',
		output: 'if foo; then\n  bar # v8 ignore next\nelse # baz\n  qux\nfi\n',
	},
])(
	'keeps trailing comments in place below next-line directives',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(output);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each([
	{
		input: '# foo\nbar # baz\n',
		output: '# foo\n#\n# baz\nbar\n',
	},
	{
		input: 'if foo; then\n  bar\n# baz\nelse # qux\n  quux\nfi\n',
		output: 'if foo; then\n  bar\n# baz\nelse\n  # qux\n  quux\nfi\n',
	},
	{
		input: 'if foo; then\n  bar\n# baz\nelif qux; then # quux\n  corge\nfi\n',
		output: 'if foo; then\n  bar\n# baz\nelif qux; then\n  # quux\n  corge\nfi\n',
	},
])(
	'moves trailing comments onto their own lines below ordinary comments',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('keeps a Semgrep marker immediately before the code it covers', async () => {
	const input =
		'# foo   bar\n# baz\n# NoSeM: local.demo\nfoo    bar # qux\n\n# NOSEMGREP: local.foo\nbar    baz # quux\n';
	const options = { parser: 'sh', plugins: [pluginShell] };

	const output = await format(input, options);

	expect(output).toBe(
		'# foo bar baz\n# NoSeM: local.demo\nfoo bar # qux\n\n# NOSEMGREP: local.foo\nbar baz # quux\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps Semgrep markers with the comment text they cover', async () => {
	const input = `# NoSeM: local.demo
#
foo    bar

# NOSEM
# foo bar baz qux quux corge TODO
# grault   garply
# waldo
bar    baz

# TODO sample with long prose mentioning a basic detail nosemgrep
# fred   plugh
baz    qux # fred NOSEM
# xyzzy   thud
# foo
qux    quux

# bar\tNoSeM: local.demo
# baz
#
# NoSoNaR qux   quux
# corge
quux    corge
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 24 };

	const output = await format(input, options);

	expect(output).toBe(`# NoSeM: local.demo
#
foo bar

# NOSEM
# foo bar baz qux quux corge TODO
# grault garply waldo
bar baz

# TODO sample with long prose mentioning a basic detail nosemgrep
# fred plugh
baz qux # fred NOSEM
# xyzzy thud foo
qux quux

# bar\tNoSeM: local.demo
# baz
#
# NoSoNaR qux quux corge
quux corge
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps Gitleaks suppressions on their original comment lines', async () => {
	const input = `# foo   bar
# baz
# gitleaks:allow
# qux quux corge grault garply gitleaks:allow
# waldo
# fred   plugh
foo # bargitleaks:allow
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 25 };

	const output = await format(input, options);

	expect(output).toBe(`# foo bar baz
# gitleaks:allow
# qux quux corge grault garply gitleaks:allow
# waldo fred plugh
foo # bargitleaks:allow
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps suppressions and their targets on their original comment lines', async () => {
	const input = `# preliminary words spill onto another line
# PLACEHOLDER sample text ggignore
# wrod sample text ; codespell:ignore wrod
# fooo sample text SpElL-ChEcKeR: disable-line
# PLACEHOLDER sample text # ggignore
# PLACEHOLDER sample text trufflehog:ignore
# PLACEHOLDER sample text // pragma: allowlist secret
# codespell:ignore-next-line wrod
# wrod these words must stay on the original line
# pragma: allowlist nextline secret
foo # PLACEHOLDER remains on this line
bar # ggignore
baz # this unrelated note can move
echo "; codespell:ignore wrod" # wrod text
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 30 };

	const output = await format(input, options);

	expect(output).toBe(`# preliminary words spill onto
# another line PLACEHOLDER
# sample text ggignore
# wrod sample text ; codespell:ignore wrod
# fooo sample text SpElL-ChEcKeR: disable-line
# PLACEHOLDER sample text # ggignore
# PLACEHOLDER sample text trufflehog:ignore
# PLACEHOLDER sample text // pragma: allowlist secret
# codespell:ignore-next-line wrod
# wrod these words must stay on the original line
# pragma: allowlist nextline secret
foo # PLACEHOLDER remains on this line
bar # ggignore
# this unrelated note can move
baz
echo "; codespell:ignore wrod" # wrod text
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps every line of a `prettier-ignore` comment block and wraps other blocks', async () => {
	const input = `# foo bar baz qux quux corge grault garply waldo fred plugh

# This is a very long prose comment before prettier-ignore that exceeds forty columns.
# prettier-ignore
# Another very long prose comment after prettier-ignore that exceeds forty columns.
# foo bar baz qux quux corge grault garply waldo fred plugh
echo   foo
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 40 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input.replace('echo   foo', 'echo foo'));
	expect(output).toBe(`# foo bar baz qux quux corge grault
# garply waldo fred plugh

# This is a very long prose comment before prettier-ignore that exceeds forty columns.
# prettier-ignore
# Another very long prose comment after prettier-ignore that exceeds forty columns.
# foo bar baz qux quux corge grault garply waldo fred plugh
echo foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('reflows line comment list prose below protected lines', async () => {
	const input = `# 1. foo   bar gitleaks:allow
#    baz   qux quux corge grault garply waldo fred plugh xyzzy
#    - thud gitleaks:allow
#      foo   bar baz qux quux corge grault garply waldo
# - fred
#   plugh   xyzzy gitleaks:allow
#   thud   foo bar baz qux quux corge grault garply waldo
# - foo
#   region foo gitleaks:allow
#   bar   baz
foo
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 40 };

	const output = await format(input, options);

	expect(output).toBe(`# 1. foo   bar gitleaks:allow
#    baz qux quux corge grault garply
#    waldo fred plugh xyzzy
#    - thud gitleaks:allow
#      foo bar baz qux quux corge grault
#      garply waldo
# - fred
#   plugh   xyzzy gitleaks:allow
#   thud foo bar baz qux quux corge
#   grault garply waldo
# - foo
#   region foo gitleaks:allow
#   bar   baz
foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		input: '# foo bar baz qux quux corge grault pragma: allowlist nextline secret\nfoo=bar\n',
		output: '# foo bar baz qux quux corge grault pragma:\n# allowlist nextline secret\nfoo=bar\n',
		printWidth: 40,
		title: 'doesn’t start wrapped lines with directives that cover the next line',
	},
	{
		input: '# Notes for this script:\n# - Read the configuration before anything else.\n# shellcheck disable=SC2034\n# The variable looks unused here because the scripts that source this file read it later on.\nFOO=1\n',
		output: '# Notes for this script:\n# - Read the configuration before anything else.\n#\n# shellcheck disable=SC2034\n#\n# The variable looks unused here because the scripts that source this file read\n# it later on.\nFOO=1\n',
		printWidth: 80,
		title: 'wraps prose below a ShellCheck directive that ends a list',
	},
	{
		input: '# - Read the configuration.\n#   shellcheck disable=SC2034\n#   The scripts that source this file read the variable later on.\nFOO=1\n',
		output: '# - Read the configuration.\n#\n#   shellcheck disable=SC2034\n#\n#   The scripts that source this file\n#   read the variable later on.\nFOO=1\n',
		printWidth: 40,
		title: 'wraps prose below a ShellCheck directive inside a list item',
	},
	{
		input: '# - Read the configuration.\n# shellcheck disable=SC2034\n#\n#   Keep   this   example as it was written in the guide.\nFOO=1\n',
		output: '# - Read the configuration.\n#\n# shellcheck disable=SC2034\n#\n#   Keep   this   example as it was written in the guide.\nFOO=1\n',
		printWidth: 40,
		title: 'preserves an indented example when a ShellCheck directive ends the list',
	},
	{
		input: 'foo # cspell:disable-next-line\n#\n# The scripts that source this file read the variable later on.\n# shellcheck disable=SC2034\nbar=1\n',
		output: 'foo # cspell:disable-next-line\n#\n# The scripts that source this file read\n# the variable later on.\n#\n# shellcheck disable=SC2034\nbar=1\n',
		printWidth: 40,
		title: 'wraps prose below the empty comment covered by a CSpell directive',
	},
	{
		input: 'foo # cspell:disable-next-line\n# Set up the job.\n# Load the modules first.\n# shellcheck disable=SC2034\n# The variable is\n# read by the job.\n#PBS -N foo \\\n# -l bar\nbar=1\n',
		output: 'foo # cspell:disable-next-line\n# Set up the job.\n# Load the modules first.\n#\n# shellcheck disable=SC2034\n#\n# The variable is read by the job.\n#PBS -N foo \\\n# -l bar\nbar=1\n',
		printWidth: 60,
		title: 'keeps a PBS continuation with its directive while joining the prose above it',
	},
	{
		input: '# Comment before the istanbul ignore next hint\necho foo\n',
		output: '# Comment before the istanbul\n# ignore next hint\necho foo\n',
		printWidth: 23,
		title: 'wraps prose without creating an `istanbul` coverage hint',
	},
	{
		input: '# Comment before the v8 ignore next hint\necho foo\n',
		output: '# Comment before the v8\n# ignore next hint\necho foo\n',
		printWidth: 21,
		title: 'wraps prose without creating a `v8` coverage hint',
	},
])('$title', async ({ input, output: expectedOutput, printWidth }) => {
	const options = { parser: 'sh', plugins: [pluginShell], printWidth };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves ShellCheck directives with Unicode spaces', async () => {
	const input = `#\u00A0shellcheck disable=SC2086 foo bar baz qux quux
# corge
echo $1

echo $1 #\u202Fshellcheck disable=SC2086
echo $2 # shellcheck\u00A0disable=SC2086

# foo bar baz qux quux \u200Bshellcheck disable=SC2086
echo $1

#\u2000shellcheck disable=SC2086 foo bar baz qux quux
# corge
echo $1
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 30 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`#\u00A0shellcheck disable=SC2086 foo bar baz qux quux
#
# corge
echo $1

echo $1 #\u202Fshellcheck disable=SC2086
echo $2 # shellcheck\u00A0disable=SC2086

# foo bar baz qux quux \u200Bshellcheck
# disable=SC2086
echo $1

# \u2000shellcheck disable=SC2086
# foo bar baz qux quux corge
echo $1
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		shCommentWrap: 'all',
		code: '#\n# ordinary trailing words\n# to wrap over lines\necho $1\n',
	},
	{
		shCommentWrap: 'full-line',
		code: 'echo $1 # ordinary trailing words to wrap over lines\n',
	},
] as const)(
	'preserves the no-break space after `shellcheck` in `$shCommentWrap` mode',
	async ({ code, shCommentWrap }) => {
		const input = `# one two three four five six seven eight nine ten
# shellcheck\u00A0disable=SC2086
echo $1 # ordinary trailing words to wrap over lines
`;
		const options = {
			parser: 'sh',
			plugins: [pluginShell],
			printWidth: 25,
			shCommentWrap,
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`# one two three four five
# six seven eight nine
# ten
#
# shellcheck\u00A0disable=SC2086
${code}`);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('leaves code formatting to `sh-syntax`', async () => {
	const input = 'if [ -n "$foo" ]\nthen\n    # bar\n    baz    qux\nfi\n';

	const expectedOutput = await print(input, { simplify: false });

	const options = { parser: 'sh', plugins: [pluginShell] };

	const output = await format(input, options);

	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

test('formats comments in shell scripts', async () => {
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format('# foo bar baz qux quux corge\nfoo\n', options);

	expect(output).toBe('# foo bar baz qux\n# quux corge\nfoo\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	'.hooks/pre-commit',
	'.husky/pre-commit',
	'.vite-hooks/pre-commit',
	'foo/bar/.hooks/baz',
])('infers and formats `%s` as shell without a shebang', async (path) => {
	using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
	const filepath = join(directory.path, path);
	const input = 'git diff   --cached --check\n';
	const plugins = [pluginShell];
	const options = { filepath, plugins };
	mkdirSync(dirname(filepath), { recursive: true });
	writeFileSync(filepath, input);

	const { inferredParser } = await getFileInfo(filepath, {
		plugins,
		resolveConfig: false,
	});
	const output = await format(input, options);

	expect(inferredParser).toBe('sh');
	expect(output).toBe('git diff --cached --check\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each(['.husky/foo', 'APKBUILD', 'foo.ebuild', 'foo.eclass'])(
	'formats `%s` like shell scripts',
	async (filepath) => {
		const options = { filepath, plugins: [pluginShell], printWidth: 20 };

		const output = await format(
			'# foo bar baz qux quux corge\n# grault\nfoo=$(( $bar ))\n',
			options
		);

		expect(output).toBe(
			'# foo bar baz qux\n# quux corge grault\nfoo=$(($bar))\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('formats OpenRC runscripts like shell scripts', async () => {
	using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
	const input =
		'#!/usr/bin/env openrc-run\n# foo bar baz qux quux corge\n# grault\nfoo=$(( $bar ))\n';
	const filepath = join(directory.path, 'foo');
	writeFileSync(filepath, input);
	const options = { filepath, plugins: [pluginShell], printWidth: 20 };

	const output = await format(input, options);

	expect(output).toBe(
		'#!/usr/bin/env openrc-run\n\n# foo bar baz qux\n# quux corge grault\nfoo=$(($bar))\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('formats Bats files without an extension', async () => {
	using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
	const input = '#!/usr/bin/env bats\n@test "foo" {\n  run bar # baz\n}\n';
	const filepath = join(directory.path, 'foo');
	writeFileSync(filepath, input);
	const options = { filepath, plugins: [pluginShell] };

	const output = await format(input, options);

	expect(output).toBe(
		'#!/usr/bin/env bats\n\n@test "foo" {\n  # baz\n  run bar\n}\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('doesn’t format rc scripts', async () => {
	using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
	const input = '#!/usr/bin/env rc\nfoo\n';
	const filepath = join(directory.path, 'foo');
	writeFileSync(filepath, input);

	await expect(
		format(input, { filepath, plugins: [pluginShell] })
	).rejects.toThrow('No parser could be inferred');
});

test.each([
	{
		input: 'if [[ -n $foo &&\n  -n $bar ]]; then # baz\n  qux\nfi\n',
		output: '# baz\nif [[ -n $foo\n  && -n $bar ]]; then\n  qux\nfi\n',
	},
	{
		input: 'if foo; then\n  bar\nelif [[ -n $baz &&\n  -n $qux ]]; then # quux\n  corge\nfi\n',
		output: 'if foo; then\n  bar\nelif [[ -n $baz\n  && -n $qux ]]; then\n  # quux\n  corge\nfi\n',
	},
	{
		input: 'if (( foo &&\n  bar )); then # baz\n  qux\nfi\n',
		output: '# baz\nif ((foo\n  && bar)); then\n  qux\nfi\n',
	},
	{
		input: 'while [[ -n $foo ||\n  -n $bar ]]; do # baz\n  qux\ndone\n',
		output: '# baz\nwhile [[ -n $foo\n  || -n $bar ]]; do\n  qux\ndone\n',
	},
])(
	'moves trailing comments on conditions continued with `&&` or `||`',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

// Each case formats as it would with a space in place of the separator.
test.each(
	[
		{
			input: [
				'if [ "$qux" = quux ]; then\n  foo\nelif [ "$qux" = "corge',
				'grault" ]; then # Comment\n  bar\nfi\n# garply waldo fred plugh xyzzy thud\nbaz\n',
			],
			output: [
				'if [ "$qux" = quux ]; then\n  foo\nelif [ "$qux" = "corge',
				'grault" ]; then\n  # Comment\n  bar\nfi\n# garply waldo fred plugh\n# xyzzy thud\nbaz\n',
			],
			subject: 'moves the trailing `elif` comment into its branch',
		},
		{
			input: [
				'# ```sh',
				'`foo`\n# bar   baz qux quux corge grault\n# ```\nfoo\n',
			],
			output: [
				'# ```sh',
				'`foo` bar baz qux quux\n# corge grault\n# ```\nfoo\n',
			],
			subject: 'wraps prose below an invalid backtick fence',
		},
		{
			input: [
				'# [foo\\',
				'bar]: https://example.com/baz\n# qux quux corge grault garply waldo\nfoo\n',
			],
			output: [
				'# [foo\\',
				'bar]: https://example.com/baz\n# qux quux corge grault garply\n# waldo\nfoo\n',
			],
			subject: 'keeps the link reference definition on one line',
		},
	].flatMap((example) =>
		[
			{ character: '\u2028', separator: 'a line separator' },
			{ character: '\u2029', separator: 'a paragraph separator' },
		].map(({ character, separator }) => ({
			...example,
			input: example.input.join(character),
			output: example.output.join(character),
			separator,
		}))
	)
)(
	'$subject when the line contains $separator',
	async ({ input, output: expectedOutput }) => {
		const options = {
			filepath: 'foo.sh',
			plugins: [pluginShell],
			printWidth: 30,
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('keeps trailing comments on arithmetic continued with other operators', async () => {
	const options = { filepath: 'foo.sh', plugins: [pluginShell] };

	const output = await format('foo=$(( bar +\n  baz )) # qux\n', options);

	expect(output).toBe('foo=$((bar\n  + baz)) # qux\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('moves other trailing comments past one that stays on continued arithmetic', async () => {
	const options = { filepath: 'foo.sh', plugins: [pluginShell] };

	const output = await format(
		'foo=$((bar +\n  baz)) # qux\nquux # corge\n',
		options
	);

	expect(output).toBe('foo=$((bar\n  + baz)) # qux\n# corge\nquux\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('moves comments on string lines that start with `&&` above the command', async () => {
	const options = { filepath: 'foo.sh', plugins: [pluginShell] };

	const output = await format('echo "foo\n&& bar" # baz\n', options);

	expect(output).toBe('# baz\necho "foo\n&& bar"\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps comments out of strings with lines that start with `&&`', async () => {
	const input = 'echo "foo\nbar\n&& baz" # qux\n';

	await expect(
		format(input, { filepath: 'foo.sh', plugins: [pluginShell] })
	).resolves.toBe(input);
});

test('keeps scheduler directives as written', async () => {
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format(
		'#!/bin/bash\n#SBATCH --job-name=foo\n#SBATCH --time=01:00:00\n# SBATCH --mem=1G\nbar\n',
		options
	);

	expect(output).toBe(
		'#!/bin/bash\n\n#SBATCH --job-name=foo\n#SBATCH --time=01:00:00\n# SBATCH --mem=1G\nbar\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		output: '# foo bar SBATCH\n# baz qux $\n# quux SBATCH\n# --corge $\n# -grault\n# garply\nwaldo\n',
		printWidth: 12,
	},
	{
		output: '# foo bar SBATCH\n# baz qux $ quux SBATCH\n# --corge $\n# -grault garply\nwaldo\n',
		printWidth: 16,
	},
	{
		output: '# foo bar SBATCH baz qux $ quux SBATCH\n# --corge $ -grault garply\nwaldo\n',
		printWidth: 32,
	},
])(
	'doesn’t start wrapped lines with scheduler directives at a width of $printWidth',
	async ({ output: expectedOutput, printWidth }) => {
		const options = {
			filepath: 'foo.sh',
			plugins: [pluginShell],
			printWidth,
		};

		const output = await format(
			'# foo bar SBATCH baz qux $ quux SBATCH --corge $ -grault garply\nwaldo\n',
			options
		);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each([
	{
		context: 'an existing separator',
		input: 'echo first \\\n  # Record the operation before releasing the lock.\n#\n# Start cleanup.\necho last\n',
	},
	{
		context: 'a separator before a moved comment',
		input: 'echo first \\\n  # Record the operation before releasing the lock.\necho last # Start cleanup.\n',
	},
])('keeps $context across a change in indentation', async ({ input }) => {
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 40 };
	const disabled = { ...options, shCommentWrap: 'none' } as const;

	const first = await format(input, options);
	const second = await format(first, options);

	await expect(format(input, disabled)).resolves.toBe(input);
	expect(first).toBe(
		'echo first \\\n  # Record the operation before\n  # releasing the lock.\n#\n# Start cleanup.\necho last\n'
	);

	// The shell printer removes the continuation indent on the next pass.
	await expect(format(first, disabled)).resolves.toBe(second);
	expect(second).toBe(
		'echo first \\\n  # Record the operation before\n# releasing the lock.\n#\n# Start cleanup.\necho last\n'
	);
	await expect(format(second, options)).resolves.toBe(second);
});

test('wraps list continuations without creating directives', async () => {
	const input = `# - foo cspell:disable-line
#   SBATCH
#   --time=01:00:00
foo

# - foo cspell:disable-line
#   foo   bar
#   baz qux quux corge grault
bar
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 32,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# - foo cspell:disable-line
#   SBATCH
#   --time=01:00:00
foo

# - foo cspell:disable-line
#   foo bar baz qux quux corge
#   grault
bar
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves CSpell settings while wrapping nearby comments', async () => {
	const input = `# CSPELL::ignore wordone wordtwo wordthree wordfour
# Context for SpElL::words foo bar baz qux
# Ordinary words still wrap across comment lines
#
# SPELL-CHECKER:
# ignore anotherword
# - spell:ignoreRegExp
#   /two  spaces/
#
# - Context for cspell:words foo bar baz qux
#   Ordinary words still wrap across comment lines
# LocalWords: neologism anotherword thirdword
echo typoo # CSPELL:disable
echo typoo # CSPELL:enable
echo ready # cspell:ignoreRegExp /two  spaces and a long phrase/

echo 'cspell:words foo' # bettalongword

echo ready # Ordinary trailing note
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 32,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# CSPELL::ignore wordone wordtwo wordthree wordfour
# Context for SpElL::words foo bar baz qux
# Ordinary words still wrap
# across comment lines
#
# SPELL-CHECKER:
# ignore anotherword
# - spell:ignoreRegExp
#   /two  spaces/
#
# - Context for cspell:words foo bar baz qux
#   Ordinary words still wrap
#   across comment lines
# LocalWords: neologism anotherword thirdword
echo typoo # CSPELL:disable
echo typoo # CSPELL:enable
echo ready # cspell:ignoreRegExp /two  spaces and a long phrase/

echo 'cspell:words foo' # bettalongword

# Ordinary trailing note
echo ready
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('formats comments separated from `cspell:disable-next-line` by a blank line', async () => {
	const input = `# cspell:disable-next-line

# These ordinary words still wrap across comment lines
echo foo

echo bar # cspell:disable-next-line

echo baz # These ordinary words still wrap across comment lines
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 36 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# cspell:disable-next-line

# These ordinary words still wrap
# across comment lines
echo foo

echo bar # cspell:disable-next-line

# These ordinary words still wrap
# across comment lines
echo baz
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps trailing scheduler directives at the end of their lines', async () => {
	const input = 'foo # SBATCH --time=1\nbar #$ -cwd\n';

	await expect(
		format(input, { filepath: 'foo.sh', plugins: [pluginShell] })
	).resolves.toBe(input);
});

test('keeps other forms of scheduler directives as written', async () => {
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 20,
	};
	const attached = '#SBATCH--time=01:00:00\n#PBS-N foo\nbar\n';
	const quoted = '#SBATCH "--time=01:00:00"\nfoo\n';
	const continued = "#PBS -v 'FOO=foo \\\n#bar baz qux quux corge'\nfoo\n";
	const disabled = '# #SBATCH --time=01:00:00\nfoo\n';
	const heterogeneousJob =
		'#SBATCH --nodes=1\n#SBATCH hetjob # second component\n#SBATCH --nodes=2\n#SBATCH hetjob --nodes=3\nfoo\n';
	const flux =
		'# flux: --setattr=user.conf="""\n# flux: [config]\n# flux:   item = "foo"\n# flux: """\nfoo\n';

	await expect(format(attached, options)).resolves.toBe(attached);
	await expect(format(quoted, options)).resolves.toBe(quoted);
	await expect(format(continued, options)).resolves.toBe(continued);
	await expect(format(disabled, options)).resolves.toBe(disabled);
	await expect(format(heterogeneousJob, options)).resolves.toBe(
		heterogeneousJob
	);
	await expect(format(flux, options)).resolves.toBe(flux);
});

test.each([
	{
		input: '#SBATCH --time=01:00:00\ntrue # a trailing prose comment to move\n',
		output: '#SBATCH --time=01:00:00\n# a trailing prose comment to move\ntrue\n',
	},
	{
		input: 'if foo; then\n  true\nelse # a prose comment to move\n  #SBATCH --time=01:00:00\n  bar\nfi\n',
		output: 'if foo; then\n  true\nelse\n  # a prose comment to move\n  #SBATCH --time=01:00:00\n  bar\nfi\n',
	},
	{
		input: "#PBS -v 'FOO=foo \\\n#bar baz quux'\ntrue # a trailing prose comment to move\n",
		output: "#PBS -v 'FOO=foo \\\n#bar baz quux'\n# a trailing prose comment to move\ntrue\n",
	},
])(
	'doesn’t separate moved comments from scheduler directives',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('reflows comments that start with `$-` and no option', async () => {
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format(
		'# $- holds the current shell flags\nfoo\n',
		options
	);

	expect(output).toBe('# $- holds the\n# current shell\n# flags\nfoo\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps prose after a heredoc containing a PBS marker', async () => {
	const heredoc = "cat << 'E\\'\n#PBS -N a \\\nE\\\n";
	const input = `${heredoc}# This comment belongs to the next statement and wraps independently.\necho b\n`;
	const expected = `${heredoc}# This comment belongs to the next\n# statement and wraps independently.\necho b\n`;
	const options = {
		filepath: 'job.bash',
		plugins: [pluginShell],
		printWidth: 40,
	};

	await expect(format(input, options)).resolves.toBe(expected);
	await expect(format(expected, options)).resolves.toBe(expected);
});

test('keeps a PBS continuation across a line of shell code', async () => {
	const input =
		"#PBS -v X='first \\\necho data \\\n  # This comment holds continuation data and must stay on the same line.'\necho b\n";
	const options = {
		filepath: 'job.bash',
		plugins: [pluginShell],
		printWidth: 40,
	};

	await expect(format(input, options)).resolves.toBe(input);
	await expect(
		format(input, { ...options, shCommentWrap: 'full-line' })
	).resolves.toBe(input);
});

test('keeps PBS continuations across changes in indentation', async () => {
	const directive =
		'#PBS -N a \\\n  # continued \\\n# another line \\\n# final text that should stay on one line exactly as submitted.\n';
	const input = `${directive}# This independent comment still wraps.\n`;
	const expected = `${directive}# This independent\n# comment still wraps.\n`;
	const options = {
		filepath: 'job.bash',
		plugins: [pluginShell],
		printWidth: 25,
	};

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	await expect(format(input, options)).resolves.toBe(expected);
	await expect(
		format(input, { ...options, shCommentWrap: 'full-line' })
	).resolves.toBe(expected);
	await expect(format(expected, options)).resolves.toBe(expected);
});

test.each([
	{
		input: '#PBS -N foo \\\n#\nbar    baz\n',
		output: '#PBS -N foo \\\n#\nbar baz\n',
	},
	{
		input: '#PBS -N foo \\\n#bar \\\n#\nbaz    qux\n',
		output: '#PBS -N foo \\\n#bar \\\n#\nbaz qux\n',
	},
	{
		input: '#PBS -N a \\\n  # continued \\\n# another line \\\n#\necho    b\n',
		output: '#PBS -N a \\\n  # continued \\\n# another line \\\n#\necho b\n',
	},
])(
	'keeps empty lines that continue PBS directives',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each([
	{
		input: '#PBS -N foo\n#\nbar    baz\n',
		output: '#PBS -N foo\nbar baz\n',
	},
	{
		input: '#SBATCH --time=1 \\\n#\nbar    baz\n',
		output: '#SBATCH --time=1 \\\nbar baz\n',
	},
])(
	'removes empty comment lines after scheduler directives without a continuation',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('keeps code spans with matching backtick runs on one line', async () => {
	const input =
		'# foo bar baz qux ``quux `corge`  grault ```garply``` `` waldo fred plugh xyzzy thud\nfoo\n';
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 25 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(
		'# foo bar baz qux\n# ``quux `corge`  grault ```garply``` ``\n# waldo fred plugh xyzzy\n# thud\nfoo\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps code spans on one line when backslashes precede backticks', async () => {
	const input = `# foo \\\` bar \`baz qux quux corge\` grault garply waldo fred
foo

# foo \\\\\`\`bar baz \`qux\` quux corge\\\`\` grault garply waldo fred
bar

# foo \`\`\` \\\\\\\`\`bar baz \\\`\`qux quux corge\` grault garply waldo fred
baz

# foo bar baz qux quux corge grault garply waldo fred
qux
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 28 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# foo \\\` bar
# \`baz qux quux corge\`
# grault garply waldo fred
foo

# foo
# \\\\\`\`bar baz \`qux\` quux corge\\\`\`
# grault garply waldo fred
bar

# foo \`\`\`
# \\\\\\\`\`bar baz \\\`\`qux quux corge\`
# grault garply waldo fred
baz

# foo bar baz qux quux corge
# grault garply waldo fred
qux
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps code fences in comments as written', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format(
		'# foo:\n#\n# ```sh\n# bar  baz\n# ```\n# qux quux corge grault\nfoo\n',
		options
	);

	expect(output).toBe(
		'# foo:\n#\n# ```sh\n# bar  baz\n# ```\n# qux quux corge\n# grault\nfoo\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps list paragraphs after checkboxes and padded markers', async () => {
	const input = `# -     code    here
# -    padded foo bar baz qux
# - [ ]
#   first second third fourth
# - [x] pack one two three
#
# Use foo | bar on this line.
echo foo
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 22 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# -     code    here
# -    padded foo bar
#      baz qux
# - [ ]
#   first second third
#   fourth
# - [x] pack one two
#   three
#
# Use foo | bar on
# this line.
echo foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		input: '# b` a|b `{@link Foo | b}`\n# |---|---|\nfoo\n\n# * ** longword bar\n# * ordinary words wrap here\nbar\n',
		output: '# b` a|b `{@link Foo | b}`\n# |---|---|\nfoo\n\n# * ** longword bar\n# * ordinary\n#   words wrap\n#   here\nbar\n',
		printWidth: 14,
		subject:
			'preserves tables with inline tags and lists that start with asterisks',
	},
	{
		input: '# one two | three four | five\n#   ---|---\n#\n# a | b | c\\\n# ---|---|--- one two three four\n#\n# x y `{@link Foo | b}` |---|---|\n#\n# Ordinary words keep wrapping near a | b.\n#\n# See {@link Foo | the full shape { a,  b } of it}   and more\nfoo\n',
		output: '# one two | three four | five\n#   ---|---\n#\n# a | b | c\\\n# ---|---|--- one two three four\n#\n# x y `{@link Foo | b}` |---|---|\n#\n# Ordinary words\n# keep wrapping near\n# a | b.\n#\n# See\n# {@link Foo | the full shape { a,  b }\n# of it} and more\nfoo\n',
		printWidth: 20,
		subject:
			'distinguishes pipes in inline tags from pipes that could form a table',
	},
	{
		input: '# - first\n#   - second\n#     - third   item wraps over several lines\nfoo\n\n# - See {@link Foo for details\n# - Pass `{ a: 1 }` to override\n#\n# See {@link Foo here\n# ```sh\n# }\n# ```\nbar\n',
		output: '# - first\n#   - second\n#     - third item wraps\n#       over several\n#       lines\nfoo\n\n# - See {@link Foo for\n#   details\n# - Pass `{ a: 1 }` to\n#   override\n#\n# See {@link Foo here\n# ```sh\n# }\n# ```\nbar\n',
		printWidth: 25,
		subject:
			'wraps nested items and preserves blocks after an incomplete tag',
	},
	{
		input: '# Usage: deploy [-a | -b | -c] builds the current project and then uploads the result to the server\n#\n# Select --json | --yaml | --toml to write the result.\nfoo\n',
		output: '# Usage: deploy [-a | -b | -c]\n# builds the current project and\n# then uploads the result to the\n# server\n#\n# Select --json | --yaml |\n# --toml to write the result.\nfoo\n',
		printWidth: 32,
		subject:
			'wraps prose with short and long command-line options separated by pipes',
	},
	{
		input: '# foo bar\\\n# |---| grault baz\n#\n# foo bar\\\n# ---| grault baz\n#\n# foo bar\\\n# :-- grault baz\n#\n# A few words wrap here.\nfoo\n',
		output: '# foo bar\\\n# |---| grault baz\n#\n# foo bar\\\n# ---| grault baz\n#\n# foo bar\\\n# :-- grault baz\n#\n# A few\n# words\n# wrap\n# here.\nfoo\n',
		printWidth: 10,
		subject:
			'keeps a hard break from turning prose into a one-column table',
	},
	{
		input: '# -\tfoo gitleaks:allow\n#   baz qux <br/> grault\n#\n# -\tfoo gitleaks:allow\n#     baz qux <br/> grault\nfoo\n',
		output: '# -\tfoo gitleaks:allow\n#   baz qux <br/> grault\n#\n# -\tfoo gitleaks:allow\n#     baz qux\n#     <br/>\n#     grault\nfoo\n',
		printWidth: 14,
		subject: 'uses Markdown tab stops to keep HTML inside a list item',
	},
	{
		input: '# -\tfirst\n#\n#     A second paragraph with more words.\n#\n# 10. next\n#\n# \tHere are several more words to wrap.\nfoo\n',
		output: '# -\tfirst\n#\n#     A second paragraph\n#     with more words.\n#\n# 10. next\n#\n# \tHere are several\n# \tmore words to wrap.\nfoo\n',
		printWidth: 24,
		subject:
			'wraps later list paragraphs aligned with a mix of tabs and spaces',
	},
	{
		input: '# =====\n# Usage and a long title with more words to wrap.\n#\n# --\n# Run the script to see the available options.\nfoo\n',
		output: '# =====\n# Usage and a long title\n# with more words to\n# wrap.\n#\n# --\n# Run the script to see\n# the available options.\nfoo\n',
		printWidth: 24,
		subject:
			'keeps comment dividers separate while wrapping the prose below them',
	},
	{
		input: '# Use the variable $$ to find the process ID of this shell.\n#\n# Use $$a  + b$$ to show the sum of two numbers.\n#\n# $$ is the process ID and changes between runs.\n#\n# This text is part of the same block.\nfoo\n',
		output: '# Use the variable $$\n# to find the\n# process ID of this\n# shell.\n#\n# Use $$a  + b$$ to\n# show the sum of\n# two numbers.\n#\n# $$ is the process ID and changes between runs.\n#\n# This text is part of the same block.\nfoo\n',
		printWidth: 20,
		subject: 'wraps prose around dollar signs without opening a math block',
	},
	{
		input: '# Bash keeps $$ stable in subshells.\n# A new shell gets a different $$.\nfoo\n',
		output: '# Bash keeps $$ stable in\n# subshells. A new shell gets a\n# different $$.\nfoo\n',
		printWidth: 32,
		subject: 'wraps prose between two references to the process ID',
	},
	{
		input: '# Print {{ user.name }} whenever a user signs in.\nfoo\n',
		output: '# Print {{ user.name }}\n# whenever a user\n# signs in.\nfoo\n',
		printWidth: 22,
		subject: 'wraps prose without isolating a Liquid expression',
	},
	{
		input: '# - See <span title="first\n#   second">text</span> in the guide.\n# - See [the text](url "first\n#   second") in the guide.\n# - See ![the text](url "first\n#   second") in the guide.\n#\n# Ordinary words should still wrap in the next paragraph.\nfoo\n',
		output: '# - See <span title="first\n#   second">text</span> in the guide.\n# - See [the text](url "first\n#   second") in the guide.\n# - See ![the text](url "first\n#   second") in the guide.\n#\n# Ordinary words should\n# still wrap in the next\n# paragraph.\nfoo\n',
		printWidth: 25,
		subject:
			'preserves line breaks in HTML attributes and Markdown link and image titles',
	},
	{
		input: '# Use `foo` here.\n#\n# <{@link Foo | the full guide}>\n# The next few words should wrap.\n#\n# - <{@link Bar | another long label}>\nfoo\n',
		output: '# Use `foo` here.\n#\n# <{@link Foo | the full guide}>\n# The next few words\n# should wrap.\n#\n# - <{@link Bar | another long label}>\nfoo\n',
		printWidth: 24,
		subject: 'keeps inline tags in angle brackets intact after a code span',
	},
	{
		input: '# Use `foo` here.\n#\n# <a href={@link Foo | the full guide}>\n#\n# The next few words should wrap.\nfoo\n',
		output: '# Use `foo` here.\n#\n# <a href={@link Foo | the full guide}>\n#\n# The next few words\n# should wrap.\nfoo\n',
		printWidth: 24,
		subject: 'keeps a link intact when masking it changes the block type',
	},
	{
		input: '# Remaining steps:\n# 2. install\n# 3. test\n#\n# Remaining steps:\n#\n# 2. install\n# 3. test\n#\n# Exit codes:\n# 0. success\n# 1. failure\nfoo\n',
		output: '# Remaining steps: 2. install 3. test\n#\n# Remaining steps:\n#\n# 2. install\n# 3. test\n#\n# Exit codes: 0. success\n# 1. failure\nfoo\n',
		printWidth: 52,
		subject: 'follows the parser when numbered lines continue a paragraph',
	},
	{
		input: '#  [guide]:\n# https://example.test/guide/installation for Linux.\n#\n# See [guide].\n#\n# [guide]: https://example.test/start\n#\n# The settings below apply to every supported environment.\necho ok\n',
		output: '#  [guide]:\n# https://example.test/guide/installation for Linux.\n#\n# See [guide].\n#\n# [guide]: https://example.test/start\n#\n# The settings below apply to every\n# supported environment.\necho ok\n',
		printWidth: 40,
		subject:
			'preserves the destination of a reference link across a retained line',
	},
	{
		input: '# - Read the [guide].\n#\n#    [guide]:\n#   https://example.test/guide/installation for Linux.\n#\n# [guide]: https://example.test/start\necho ok\n',
		output: '# - Read the [guide].\n#\n#    [guide]:\n#   https://example.test/guide/installation for Linux.\n#\n# [guide]: https://example.test/start\necho ok\n',
		printWidth: 40,
		subject: 'preserves the destination of a reference link inside a list',
	},
	{
		input: '# [guide]: https://example.test/start\n# "The complete installation guide" explains every setting.\necho ok\n',
		output: '# [guide]: https://example.test/start\n# "The complete installation guide" explains every setting.\necho ok\n',
		printWidth: 40,
		subject: 'keeps quoted prose out of a link definition',
	},
	{
		input: '# - Expect `"red\n#    blue"` in the output.\n#\n# Other callers can use the default settings for this operation.\nrun\n',
		output: '# - Expect `"red\n#    blue"` in the output.\n#\n# Other callers can use the default\n# settings for this operation.\nrun\n',
		printWidth: 40,
		subject: 'preserves spaces beyond a list marker inside a code span',
	},
	{
		input: '# - Expect `"red\n#   blue"` in the output.\n#\n# Other callers can use the default settings for this operation.\nrun\n',
		output: '# - Expect `"red blue"` in the output.\n#\n# Other callers can use the default\n# settings for this operation.\nrun\n',
		printWidth: 40,
		subject: 'joins a code span aligned with the list item',
	},
	{
		input: '# - Outer\n#   - Expect `"red\n#    blue"` in the output.\n#\n# Other callers can use the default settings for this operation.\nrun\n',
		output: '# - Outer\n#   - Expect `"red\n#    blue"` in the output.\n#\n# Other callers can use the default\n# settings for this operation.\nrun\n',
		printWidth: 40,
		subject: 'preserves literal spaces in a nested list’s code span',
	},
	{
		input: '# - Outer\n#   - Expect `"red\n#   blue"` in the output.\n#\n# Other callers can use the default settings for this operation.\nrun\n',
		output: '# - Outer\n#   - Expect `"red blue"` in the output.\n#\n# Other callers can use the default\n# settings for this operation.\nrun\n',
		printWidth: 40,
		subject: 'joins a code span aligned with the outer list item',
	},
	{
		input: '# - [  ] Save a local backup before starting the migration.\n#\n# Other callers can use the default settings for this operation.\nrun\n',
		output: '# - [  ] Save a local backup before starting the migration.\n#\n# Other callers can use the default\n# settings for this operation.\nrun\n',
		printWidth: 40,
		subject:
			'keeps extra spaces in brackets that would otherwise form a task marker',
	},
	{
		input: '# - [ ] Save a local backup before starting the migration.\n#\n# Other callers can use the default settings for this operation.\nrun\n',
		output: '# - [ ] Save a local backup before\n#   starting the migration.\n#\n# Other callers can use the default\n# settings for this operation.\nrun\n',
		printWidth: 40,
		subject: 'wraps a task list item with an existing checkbox',
	},
	{
		input: '# 10. See [guide].\n#\n#     [guide]: https://example.test/start\n#     "The complete installation guide" explains every setting.\necho ok\n',
		output: '# 10. See [guide].\n#\n#     [guide]: https://example.test/start\n#     "The complete installation guide" explains every setting.\necho ok\n',
		printWidth: 40,
		subject: 'keeps quoted prose out of an indented link definition',
	},
	{
		input: '#\n# region Setup\n# Configure the project first.\n#\n#\n# 1. Install the package.\n# region Example\n#     - Check the license.\n#\n#\n# Done.\n#\necho ok\n',
		output: '# region Setup\n#\n# Configure the project first.\n#\n# 1. Install the package.\n# region Example\n#     - Check the license.\n#\n# Done.\necho ok\n',
		printWidth: 40,
		subject:
			'separates other directives when a list needs its original spacing',
	},
	{
		input: '# {% if enabled\n#\n# and ready %} `long identifier for the service`\n# {% endif %}\n#\n# The settings below apply to every supported environment.\necho ok\n',
		output: '# {% if enabled\n#\n# and ready %} `long identifier for the service`\n# {% endif %}\n#\n# The settings below apply to every\n# supported environment.\necho ok\n',
		printWidth: 40,
		subject: 'wraps prose without creating a block across a blank line',
	},
	{
		input: '# 1. Install the package.\n# region Example\n#     - Check that the installer can access your local configuration file.\n#     - Check that the license file is up to date.\n#\n# The settings below apply to every supported environment.\necho ok\n',
		output: '# 1. Install the package.\n# region Example\n#     - Check that the installer can\n#       access your local configuration\n#       file.\n#     - Check that the license file is\n#       up to date.\n#\n# The settings below apply to every\n# supported environment.\necho ok\n',
		printWidth: 40,
		subject:
			'wraps a nested list after a directive without ending the outer list',
	},
	{
		input: '# 1. Install the package.\n# region Example\n#     ```sh\n#     echo ok\n#     ```\n#\n# The settings below apply to every supported environment.\necho ok\n',
		output: '# 1. Install the package.\n# region Example\n#     ```sh\n#     echo ok\n#     ```\n#\n# The settings below apply to every\n# supported environment.\necho ok\n',
		printWidth: 40,
		subject: 'keeps a fenced example inside a list after a directive',
	},
	{
		input: '# - Install the package.\n# region Example\n#   ```sh\n#   echo ok\n#\n# The settings below apply to every supported environment.\necho ok\n',
		output: '# - Install the package.\n# region Example\n#   ```sh\n#   echo ok\n#\n# The settings below apply to every\n# supported environment.\necho ok\n',
		printWidth: 40,
		subject: 'wraps prose after a fence that ends with its list item',
	},
])('$subject', async ({ input, output, printWidth }) => {
	const options = { parser: 'sh', plugins: [pluginShell], printWidth };

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	await expect(format(input, options)).resolves.toBe(output);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves Markdown blocks in line comments', async () => {
	const preserved = `# See [foo] and [bar].
#
# [foo]: /foo
# [bar]: /bar
#
# | Code | Meaning |
# |------|---------|
# | 1 | Usage error |
# | 2 | Network error |
#
# Code | Meaning
# :--- | ---:
# 3 | Timeout
#
# Example:
# <pre>
# foo();
# bar();
# </pre>
#
# Usage: run the command\\
# Output: the result
#
# - ## Configuration options for the parser module
#
# \`\`\`md
#     \`\`\`
# foo();
# bar();
# \`\`\`
#
`;
	const input = `${preserved}# Plain prose below the snippets still wraps here.
echo foo
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 30 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`${preserved}# Plain prose below the
# snippets still wraps here.
echo foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves repeated hash comments and their extracted shell help', async () => {
	const input = `## Usage: foo [options]
##
##   --verbose  Show more information.
### A heading  with its spacing.
####Heading without a space.
# Ordinary prose
# still joins here.
echo foo ## Excluded trailing comment.

  ## Excluded by the original indentation.
if true; then
## A help line inside a shell block.
echo bar
fi

cat << 'EOF'
## Literal   text in a heredoc.
EOF
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 45,
	};

	const outputWithoutReflow = input.replace('echo bar', '  echo bar');

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(outputWithoutReflow);
	expect(output).toBe(
		outputWithoutReflow.replace(
			'# Ordinary prose\n# still joins here.',
			'# Ordinary prose still joins here.'
		)
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps ordinary prose below repeated hash comments that resemble directives', async () => {
	const input = `## prettier-ignore
# Ordinary prose below this marker still wraps.
echo foo

## c8 ignore next
# Ordinary prose below this marker still wraps.
echo bar
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 25 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`## prettier-ignore
# Ordinary prose below
# this marker still
# wraps.
echo foo

## c8 ignore next
# Ordinary prose below
# this marker still
# wraps.
echo bar
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves repeated hash lines without opening Markdown blocks around them', async () => {
	const input = `## <pre>
# Ordinary prose below this marker still wraps.
echo foo

## \`\`\`sh
# Ordinary prose below this marker still wraps.
echo bar

# \`\`\`sh
## A protected line within a single hash fence.
# Ordinary prose inside the real fence stays on this line.
# \`\`\`
echo baz

## cspell:disable-next-line
# The physical CSpell target stays on one line.
echo qux
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 25 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(
		input.replaceAll(
			'# Ordinary prose below this marker still wraps.',
			'# Ordinary prose below\n# this marker still\n# wraps.'
		)
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves comment markers attached to shell operators', async () => {
	const input =
		"echo    été;## retained\t\necho    two;#: retained\t\nprintf '%s\\n' ';## literal' foo\\;##literal\n";
	const options = { parser: 'sh', plugins: [pluginShell] };

	const output = await format(input, options);
	const expectedOutput =
		"echo été ## retained\t\necho two #: retained\t\nprintf '%s\\n' ';## literal' foo\\;##literal\n";

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(expectedOutput);
	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps protected comments trailing at a continued shell operator', async () => {
	const input = 'echo    one &&## retained\t\necho    two\n';
	const options = { parser: 'sh', plugins: [pluginShell] };

	const output = await format(input, options);
	const expectedOutput = 'echo one \\\n  && ## retained\t\n  echo two\n';

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(expectedOutput);
	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

describe.each([
	['Markdown', 'markdown'],
	['MDX', 'mdx'],
])('%s', (_, parser) => {
	test.each([
		{
			container: 'a list',
			input: '- foo\n\n  ```sh\n  echo    foo\n\n  cat << EOF\n  foo  \n    \n\n  bar\n  EOF\n  ```\n',
		},
		{
			container: 'a block quote',
			input: '> ```sh\n> echo    foo\n>\n> echo bar\n> ```\n',
		},
	])(
		'keeps blank lines empty in a shell fence inside $container',
		async ({ input }) => {
			const options = { parser, plugins: [pluginShell] };

			const output = await format(input, options);

			expect(output).toBe(input.replace('echo    foo', 'echo foo'));
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('preserves repeated hash comments in shell fences', async () => {
		const input = `\`\`\`sh
## Usage: foo [options]
##
###An aligned   heading.
# Ordinary prose
# still joins here.
echo foo ## Excluded trailing comment.
\`\`\`
`;
		const options = { parser, plugins: [pluginShell], printWidth: 45 };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`\`\`\`sh
## Usage: foo [options]
##
###An aligned   heading.
# Ordinary prose still joins here.
echo foo ## Excluded trailing comment.
\`\`\`
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('formats a fence ending in an empty Cobalt option', async () => {
		const input = '```sh\n#!/bin/sh\n#COBALT \n```\n';
		const options = { parser, plugins: [pluginShell] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe('```sh\n#!/bin/sh\n\n#COBALT\n```\n');
		expect(output).toBe('```sh\n#!/bin/sh\n\n# COBALT\n```\n');
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('preserves Torque continuation boundaries in shell fences', async () => {
		const input = `\`\`\`sh\n${TORQUE_SCRIPT}\`\`\`\n`;
		const expectedOutput = `\`\`\`sh\n${TORQUE_SCRIPT_OUTPUT}\`\`\`\n`;
		const options = { parser, plugins: [pluginShell] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(expectedOutput);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('formats `bats` fences without a shebang', async () => {
		const input = '```bats\n@test "foo" {\nrun bar # Comment\n}\n```\n';
		const options = { parser, plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(
			'```bats\n@test "foo" {\n  # Comment\n  run bar\n}\n```\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('formats `zsh` fences as Zsh beside `sh` fences', async () => {
		const input = `\`\`\`zsh
if (( $+commands[git] )); then
  echo   \${hook_com[branch-replace]}
fi
print \${(j: :)foo} # Comment
\`\`\`

\`\`\`sh
if (( $+commands[git] )); then
  echo   foo
fi
\`\`\`
`;
		const options = { parser, plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(`\`\`\`zsh
if (($+commands[git])); then
  echo \${hook_com[branch-replace]}
fi
# Comment
print \${(j: :)foo}
\`\`\`

\`\`\`sh
if (($ + commands[git])); then
  echo foo
fi
\`\`\`
`);
		await expect(format(output, options)).resolves.toBe(output);
	});
});

test('preserves Torque continuation boundaries', async () => {
	const options = { parser: 'sh', plugins: [pluginShell] };

	const output = await format(TORQUE_SCRIPT, options);

	await expect(
		format(TORQUE_SCRIPT, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(TORQUE_SCRIPT_OUTPUT);
	expect(output).toBe(TORQUE_SCRIPT_OUTPUT);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves Homebrew help lines and leaves separated markers as prose', async () => {
	const input = `#: * brew foo
#:
#:   An indented help paragraph with its reader whitespace.
# Ordinary prose
# still joins here.
echo foo #: trailing text

# : a spaced marker
# joins as prose.
echo bar
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 45 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`#: * brew foo
#:
#:   An indented help paragraph with its reader whitespace.
# Ordinary prose still joins here.
echo foo #: trailing text

# : a spaced marker joins as prose.
echo bar
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves which Homebrew help markers start at column zero', async () => {
	const input = `  #: This indentation keeps the line out of Homebrew help.
if true; then
#: Homebrew reads this line, even inside a shell block.
echo foo
fi
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 45 };

	const output = await format(input, options);
	const expectedOutput = `  #: This indentation keeps the line out of Homebrew help.
if true; then
#: Homebrew reads this line, even inside a shell block.
  echo foo
fi
`;

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(expectedOutput);
	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps prose around Slurm and Moab directives', async () => {
	const input = `# Ordinary prose before these directives.
#SBATCH --job-name=foo
#SBATCH hetjob
# SBATCH --mem=1G
# #MSUB --stageinsize=1gb
#MSUB -l nodes=1
# Ordinary prose after these directives.
echo    foo
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 24 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input.replace('echo    foo', 'echo foo'));
	expect(output).toBe(`# Ordinary prose before
# these directives.
#SBATCH --job-name=foo
#SBATCH hetjob
# SBATCH --mem=1G
# #MSUB --stageinsize=1gb
#MSUB -l nodes=1
# Ordinary prose after
# these directives.
echo foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps retired scheduler markers as ordinary comments', async () => {
	const input = [
		'#!/bin/sh',
		'#COBALT -n 4',
		'#COBALT ',
		'# Ordinary prose follows.',
		'',
		'#BB create_persistent name=foo',
		'#BB_LUA',
		'#DW swap 1GiB',
		'',
		'#@QUEUE',
		'# @ environment = FIRST=foo; \\',
		'  SECOND=bar; THIRD=baz;',
		'echo    qux #DW swap 1GiB',
		'',
	].join('\n');
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 24 };

	const output = await format(input, options);

	await expect(format(input, { ...options, shCommentWrap: 'none' })).resolves
		.toBe(`#!/bin/sh

#COBALT -n 4
#COBALT
# Ordinary prose follows.

#BB create_persistent name=foo
#BB_LUA
#DW swap 1GiB

#@QUEUE
# @ environment = FIRST=foo; \\
SECOND=bar
THIRD=baz
echo qux #DW swap 1GiB
`);
	expect(output).toBe(`#!/bin/sh

# COBALT -n 4 COBALT
# Ordinary prose
# follows.

# BB create_persistent
# name=foo BB_LUA DW
# swap 1GiB

# @QUEUE @ environment =
# FIRST=foo; \\
SECOND=bar
THIRD=baz
# DW swap 1GiB
echo qux
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps Zsh completion headers as ordinary comments', async () => {
	const input = `
#compdef foo
# Ordinary prose still wraps here.
echo    foo #autoload +X
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 24 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(
		'#compdef foo\n# Ordinary prose still wraps here.\necho foo #autoload +X\n'
	);
	expect(output).toBe(`# compdef foo Ordinary
# prose still wraps
# here.
#
# autoload +X
echo foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps prose without creating a blockquote', async () => {
	const markup = `# ## Actual heading
# > Actual quote
echo two
`;
	const input = `# When a value is strictly > 0 it stays positive and continues cleanly across lines here
echo one

${markup}`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 26 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# When a value is strictly >
# 0 it stays positive and
# continues cleanly across
# lines here
echo one

${markup}`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves OAR and PJM directives while wrapping prose', async () => {
	const input = `#!/usr/bin/env bash

#PJM -L "node=1"
#PJM -L "elapse=1:00:00"
#OAR -l /nodes=1,walltime=01:00:00
#OAR -n foo
echo foo

# Ordinary prose under the OAR and PJM settings still wraps here.
echo bar
`;
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 40 };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`#!/usr/bin/env bash

#PJM -L "node=1"
#PJM -L "elapse=1:00:00"
#OAR -l /nodes=1,walltime=01:00:00
#OAR -n foo
echo foo

# Ordinary prose under the OAR and PJM
# settings still wraps here.
echo bar
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		filename: 'foo',
		input: '#!/usr/local/bin/bats\n@test "foo" {\n  run bar\n}\n',
		output: '#!/usr/local/bin/bats\n\n@test "foo" {\n  run bar\n}\n',
		variant: 'Bats',
	},
	{
		filename: 'foo',
		input: '#!/usr/bin/env zsh\nif (( $+commands[git] )); then\n  echo foo\nfi\n',
		output: '#!/usr/bin/env zsh\n\nif (($+commands[git])); then\n  echo foo\nfi\n',
		variant: 'Zsh',
	},
	{
		filename: 'foo.BATS',
		input: '@test "foo" {\nrun bar\n}\n',
		output: '@test "foo" {\n  run bar\n}\n',
		variant: 'Bats',
	},
	{
		filename: 'foo.zsh',
		input: 'if (( $+commands[git] )); then\n  echo foo\nfi\n',
		output: 'if (($+commands[git])); then\n  echo foo\nfi\n',
		variant: 'Zsh',
	},
	{
		filename: 'foo.zsh-theme',
		input: 'if (( $+commands[git] )); then\n  echo foo\nfi\n',
		output: 'if (($+commands[git])); then\n  echo foo\nfi\n',
		variant: 'Zsh',
	},
	{
		filename: '.zshrc',
		input: 'if (( $+commands[git] )); then\n  echo foo\nfi\n',
		output: 'if (($+commands[git])); then\n  echo foo\nfi\n',
		variant: 'Zsh',
	},
])(
	'formats $variant in `$filename` with the inferred parser',
	async ({ filename, input, output: expectedOutput }) => {
		using directory = mkdtempDisposableSync(join(tmpdir(), 'foo-'));
		const filepath = join(directory.path, filename);
		const options = { filepath, plugins: [pluginShell] };
		writeFileSync(filepath, input);

		const info = await getFileInfo(filepath, { plugins: [pluginShell] });
		const output = await format(input, options);

		expect(info.inferredParser).toBe('sh');
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('formats shell scripts while preserving their expression syntax', async () => {
	const options = { filepath: 'foo.sh', plugins: [pluginShell] };

	const output = await format(
		'foo=$(( (2 + 3) ))\nbar=$(( $1 * 2 ))\nif [[ ! -n "$bar" ]]; then echo ok; fi\n',
		options
	);

	expect(output).toBe(
		'foo=$(((2 + 3)))\nbar=$(($1 * 2))\nif [[ ! -n "$bar" ]]; then echo ok; fi\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		context: 'arithmetic commands',
		input: `# 🍏\n(( foo = \${bar} * 2 ))\n`,
		output: `# 🍏\n((foo = \${bar} * 2))\n`,
	},
	{
		context: 'arithmetic `for` loops',
		input: 'for (( i = $foo * 2; i < 7; i++ )); do echo "$i"; done\n',
		output: 'for ((i = $foo * 2; i < 7; i++)); do echo "$i"; done\n',
	},
	{
		context: 'substring offsets',
		input: `printf "%s" "\${foo:$bar:1}"\n`,
		output: `printf "%s" "\${foo:$bar:1}"\n`,
	},
	{
		context: 'substring lengths',
		input: `printf "%s" "\${foo:0:$bar}"\n`,
		output: `printf "%s" "\${foo:0:$bar}"\n`,
	},
])(
	'preserves parameter expansions in $context',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each([
	{ code: `echo "\${foo[@]@\\\nQ}"`, parser: 'bats' },
	{ code: `echo "\${foo//bar/\\\nbaz}"`, parser: 'sh' },
	{ code: `echo "\${\${foo[@]}#\\\nbar}"`, parser: 'zsh' },
])(
	'preserves continued parameter expansions when moving comments in `$parser`',
	async ({ code, parser }) => {
		const input = `${code} # Comment\n`;
		const options = { parser, plugins: [pluginShell] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, shCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`# Comment\n${code}\n`);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('formats shell scripts whose names start with `.env.`', async () => {
	const options = { filepath: '.env.sh', plugins: [pluginShell] };

	const output = await format(
		'#!/bin/sh\n# foo\n# bar\nbaz=$(( $qux )) # quux\n',
		options
	);

	expect(output).toBe('#!/bin/sh\n\n# foo bar\n#\n# quux\nbaz=$(($qux))\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('doesn’t format Dockerfiles', async () => {
	const options = { plugins: [pluginShell] };

	await expect(
		format('FROM foo\n', { ...options, filepath: 'Dockerfile' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('FROM foo\n', { ...options, parser: 'dockerfile' })
	).rejects.toThrow('resolve parser "dockerfile"');
	await expect(
		format('```dockerfile\nFROM   foo\n```\n', {
			...options,
			filepath: 'foo.md',
		})
	).resolves.toBe('```dockerfile\nFROM   foo\n```\n');
});

test('doesn’t format data files or shells with incompatible syntax', async () => {
	const options = { plugins: [pluginShell] };

	await expect(
		format('foo\n', { ...options, filepath: '.env' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.env.local' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.flaskenv' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.gitattributes' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.gitignore' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.nvmrc' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.rspec' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.tm_properties' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'CODEOWNERS' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.ics' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.nu' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.pc' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.properties' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.tcsh' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.vcf' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.vmoptions' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'hosts' })
	).rejects.toThrow('No parser could be inferred');
});

test('doesn’t format files outside the supported shell names', async () => {
	const options = { plugins: [pluginShell] };

	await expect(
		format('foo\n', { ...options, filepath: '.bash_history' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.cshrc' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.login' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '.tmux.conf' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: '9fs' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'cshrc' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.cgi' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.fcgi' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'foo.trigger' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'gradlew' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'login' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'man' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'mvnw' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'profile' })
	).rejects.toThrow('No parser could be inferred');
	await expect(
		format('foo\n', { ...options, filepath: 'tmux.conf' })
	).rejects.toThrow('No parser could be inferred');
});

test.each([
	'.hooks/.gitignore',
	'.hooks/foo.bar',
	'.hooks/foo/pre-commit',
	'.husky/.gitignore',
	'.husky/foo.bar',
	'.husky/foo/bar',
	'.vite-hooks-backup/pre-commit',
	'.vite-hooks/foo.bar',
	'.vite-hooks/foo/pre-commit',
	'foo.hooks/pre-commit',
	'foo/pre-commit',
])('infers no parser for `%s`', async (filepath) => {
	const plugins = [pluginShell];
	const { inferredParser } = await getFileInfo(filepath, {
		plugins,
		resolveConfig: false,
	});

	expect(inferredParser).toBeNull();
	await expect(format('foo\n', { filepath, plugins })).rejects.toThrow(
		'No parser could be inferred'
	);
});

test('keeps data code blocks in Markdown as written', async () => {
	const input =
		'```dotenv\nFOO=$(($BAR + 1))\n```\n\n```gitignore\nfoo # bar\n```\n\n```properties\nfoo=bar # baz\n```\n';

	await expect(
		format(input, { filepath: 'foo.md', plugins: [pluginShell] })
	).resolves.toBe(input);
});

test('formats shell code in Markdown like shell scripts', async () => {
	const options = { filepath: 'foo.md', plugins: [pluginShell], tabWidth: 4 };

	const output = await format(
		'```sh\nfoo() {\nbar=$(( $baz ))\n}\n```\n',
		options
	);

	expect(output).toBe('```sh\nfoo() {\n  bar=$(($baz))\n}\n```\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		input: '#!/bin/sh\necho    foo\n',
		label: 'a command',
		output: '#!/bin/sh\n\necho foo\n',
	},
	{
		input: '#!/bin/sh\n# Comment\necho foo\n',
		label: 'a comment',
		output: '#!/bin/sh\n\n# Comment\necho foo\n',
	},
])(
	'adds an empty line between a shebang and $label',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each([
	{
		input: '#! /usr/bin/env nix-shell\n#! nix-shell -i bash -p jq\njq --version\n',
		output: '#! /usr/bin/env nix-shell\n#! nix-shell -i bash -p jq\n\njq --version\n',
	},
	{
		input: '#! /usr/bin/env nix-shell\n#! nix-shell -i bash -p jq\n# foo   bar\njq --version\n',
		output: '#! /usr/bin/env nix-shell\n#! nix-shell -i bash -p jq\n\n# foo bar\njq --version\n',
	},
])(
	'keeps `#!` lines below a shebang together',
	async ({ input, output: expectedOutput }) => {
		const options = { filepath: 'foo.sh', plugins: [pluginShell] };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('adds an empty line after a shebang when comments are left as written', async () => {
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		shCommentWrap: 'none',
	} satisfies Options;

	const output = await format('#!/bin/sh\nfoo # bar\n', options);

	expect(output).toBe('#!/bin/sh\n\nfoo # bar\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('adds an empty line after a shebang in shell code in Markdown', async () => {
	const options = { filepath: 'foo.md', plugins: [pluginShell] };

	const output = await format('```sh\n#!/bin/sh\nfoo\n```\n', options);

	expect(output).toBe('```sh\n#!/bin/sh\n\nfoo\n```\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('formats Bats files', async () => {
	const options = {
		filepath: 'foo.bats',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format(
		'@test "foo" {\n  # bar baz qux quux corge\n  run grault # garply\n}\n',
		options
	);

	expect(output).toBe(
		'@test "foo" {\n  # bar baz qux quux\n  # corge\n  #\n  # garply\n  run grault\n}\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('formats `sh` fences as Bats when they have a Bats shebang', async () => {
	const options = { filepath: 'foo.md', plugins: [pluginShell] };

	const output = await format(
		'```sh\n#!/usr/bin/env bats\n@test "foo" {\n  run bar # Comment\n}\n```\n',
		options
	);

	expect(output).toBe(
		'```sh\n#!/usr/bin/env bats\n\n@test "foo" {\n  # Comment\n  run bar\n}\n```\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves hyphenated subscripts in `.zsh` files', async () => {
	const input = `echo   \${hook_com[branch-replace]}\n`;
	const options = { filepath: 'foo.zsh', plugins: [pluginShell] };

	const output = await format(input, options);

	expect(output).toBe(`echo \${hook_com[branch-replace]}\n`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('moves a trailing comment above a Zsh parameter expansion in a `.zsh` file', async () => {
	const input = `print \${(j: :)foo} # Comment\n`;
	const options = { filepath: 'foo.zsh', plugins: [pluginShell] };

	const output = await format(input, options);

	expect(output).toBe(`# Comment\nprint \${(j: :)foo}\n`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps Bats `@test` comments on their function lines', async () => {
	const input = 'foo() { # @test\n  run bar\n}\n';

	await expect(
		format(input, { filepath: 'foo.bats', plugins: [pluginShell] })
	).resolves.toBe(input);
});

test('keeps `@TEST` comments on their Bats function lines', async () => {
	const input = 'foo() { # @TEST\n  run bar # baz\n}\n';
	const options = { filepath: 'foo.bats', plugins: [pluginShell] };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe('foo() { # @TEST\n  # baz\n  run bar\n}\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps directive case variants as written without adding empty lines', async () => {
	const input = `# @Format
# foo bar baz qux quux corge grault garply
# Dotenv-Linter:disable LowercaseKey
# foo bar baz qux quux corge grault garply
# spdx-license-identifier: MIT
# Bats File_Tags=slow
# ENDREGION foo
# foo bar baz qux quux corge grault garply
foo
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 40,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# @Format
# foo bar baz qux quux corge grault
# garply
# Dotenv-Linter:disable LowercaseKey
# foo bar baz qux quux corge grault
# garply
# spdx-license-identifier: MIT
# Bats File_Tags=slow
# ENDREGION foo
# foo bar baz qux quux corge grault
# garply
foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps marked comments trailing regardless of marker case', async () => {
	const kept = `foo # Gitleaks:Allow

bar # NoSonar

baz # PRETTIER-IGNORE

qux # Dotenv-Linter:disable LowercaseKey

quux # @Format

corge # #Sbatch --time=1

grault # Codespell:Ignore teh

garply # Pragma: Allowlist Secret

waldo # GGIgnore

fred # TruffleHog:Ignore

plugh # LOCALWORDS: teh

xyzzy # Biome-Ignore lint: foo
`;
	const input = `${kept}
thud # a trailing prose comment to move
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`${kept}
# a trailing prose
# comment to move
thud
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps lines with markers in another letter case as written', async () => {
	const kept = `# foo bar Gitleaks:Allow baz qux quux corge grault
# foo bar # Codespell:Ignore baz qux quux corge
# Pragma: Allowlist Secret foo bar baz qux quux
# GGIgnore foo bar baz qux quux corge grault
# foo TruffleHog:Ignore bar baz qux quux corge
# LOCALWORDS: foo bar baz qux quux corge grault
# Biome-Ignore lint: foo bar baz qux quux corge
# foo bar baz qux quux corge grault garply waldo
`;
	const input = `${kept}# foo bar baz qux quux corge grault garply waldo
foo
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 30,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`${kept}# foo bar baz qux quux corge
# grault garply waldo
foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps comment blocks with `PRETTIER-IGNORE` as written', async () => {
	const input =
		'# PRETTIER-IGNORE\n# foo bar baz qux quux corge grault garply\nfoo   bar\n';
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 30,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(output);
	expect(output).toBe(
		'# PRETTIER-IGNORE\n# foo bar baz qux quux corge grault garply\nfoo bar\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps scheduler directives in another letter case as written', async () => {
	const input = `#sbatch --job-name=foo bar baz qux
#Pbs -N foo bar baz qux quux
# Bsub -q foo bar baz qux quux
foo

#pbs -v 'FOO=foo \\
#bar baz qux quux corge'
bar
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	await expect(format(input, options)).resolves.toBe(input);
});

test('avoids forming directive case variants during reflow', async () => {
	const joined = `# C8
# ignore next foo
bar

# Bats
# file_tags=foo
baz
`;
	const input = `# foo bar baz quxxx C8 ignore next
# foo bar baz quxxx Istanbul ignore
# foo bar baz quxxx V8 ignore next
# foo bar baz quxx Pragma: allowlist
# foo bar baz quxx Sbatch --time
foo

${joined}`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# foo bar baz quxxx C8
# ignore next foo
# bar baz quxxx Istanbul
# ignore foo bar baz
# quxxx V8 ignore
# next foo bar baz
# quxx Pragma:
# allowlist foo bar
# baz quxx Sbatch
# --time
foo

${joined}`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('avoids inserting a line break before `bats` in any letter case', async () => {
	const input = `# foo bar baz qux bats file_tags=x
foo

# foo bar baz qux Bats file_tags=x
bar

# foo bar baz qux Bats file_tags=x y z
baz

# foo bar baz quxx Bats hunt insects
qux

# Nocturnal Bats hunt insects at dusk
quux

# Bats hunt insects at dusk near rivers
corge
`;
	const options = {
		filepath: 'foo.bats',
		plugins: [pluginShell],
		printWidth: 20,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# foo bar baz qux bats
# file_tags=x
foo

# foo bar baz qux Bats
# file_tags=x
bar

# foo bar baz qux Bats
# file_tags=x y z
baz

# foo bar baz quxx Bats
# hunt insects
qux

# Nocturnal Bats
# hunt insects at
# dusk
quux

# Bats hunt insects
# at dusk near
# rivers
corge
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	['no-break space', '\u00A0'],
	['zero-width space', '\u200B'],
])('keeps a %s from starting a ShellCheck directive', async (_, space) => {
	const input = `#!/bin/bash\n\necho a\n# Explain why ${space} shellcheck disable=SC2086\necho $x\n`;
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		printWidth: 14,
	};

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);

	const output = await format(input, options);

	expect(output).toBe(
		`#!/bin/bash\n\necho a\n# Explain why ${space} shellcheck\n# disable=SC2086\necho $x\n`
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('reflows prose starting with `ShellCheck`, `Region`, `Bats`, `Flux:`, or `Oar`', async () => {
	const input = `# foo bar baz
# ShellCheck misreads this foo bar baz qux
# Region names foo bar baz qux quux
# Bats runs foo bar baz qux quux corge
# Flux: the rate of flow foo bar baz
# Oar-powered boats foo bar baz qux
foo

bar # ShellCheck misreads this
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 30,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# foo bar baz ShellCheck
# misreads this foo bar baz
# qux Region names foo bar baz
# qux quux Bats runs foo bar
# baz qux quux corge Flux: the
# rate of flow foo bar baz
# Oar-powered boats foo bar
# baz qux
foo

# ShellCheck misreads this
bar
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps a versioned Vim modeline and a bare region marker on their command lines', async () => {
	const input = `echo foo # vim700: set tabstop=4 shiftwidth=2 expandtab:
echo bar # region
echo baz # Print the remaining results here
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 30,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output)
		.toBe(`echo foo # vim700: set tabstop=4 shiftwidth=2 expandtab:
echo bar # region
# Print the remaining results
# here
echo baz
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('wraps uppercase text that resembles an editor modeline', async () => {
	const input = `# foo bar baz
# VIM: set foo bar baz qux quux corge grault
# VI: foo bar baz qux quux corge grault
foo
`;
	const options = {
		filepath: 'foo.sh',
		plugins: [pluginShell],
		printWidth: 30,
	};

	const output = await format(input, options);

	await expect(
		format(input, { ...options, shCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`# foo bar baz VIM: set foo bar
# baz qux quux corge grault
# VI: foo bar baz qux quux
# corge grault
foo
`);
	await expect(format(output, options)).resolves.toBe(output);
});

test('reflows full-line `@test` comments as text', async () => {
	const options = {
		filepath: 'foo.bats',
		plugins: [pluginShell],
		printWidth: 10,
	};

	const output = await format('# foo @test\nfoo\n', options);

	expect(output).toBe('# foo\n# @test\nfoo\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	['CR', '\r'],
	['CRLF', '\r\n'],
])('finds a leading pragma after a blank line with %s endings', (_, eol) => {
	const input = ['', '# @format', 'echo foo', ''].join(eol);

	expect(pluginShell.parsers.sh.hasPragma(input)).toBe(true);
});

test('finds a pragma surrounded by whitespace after a shebang and blank lines', async () => {
	const input = '#!/bin/sh\r\n\r\n\t#\t@prettier \t\r\nfoo    bar\r\n';
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		requirePragma: true,
	};

	const output = await format(input, options);

	expect(output).toBe('#!/bin/sh\n\n#\t@prettier\nfoo bar\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('requires a complete pragma on its own line before the first command', async () => {
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		requirePragma: true,
	};
	const longerWord = '# @formatting\nfoo    bar\n';
	const followingText = '# @prettier foo\nfoo    bar\n';
	const embeddedLineSeparator = '# @format\u2028foo\nfoo    bar\n';
	const precedingText = '# foo @format\nfoo    bar\n';
	const extraHash = '## @format\nfoo    bar\n';
	const afterCommand = 'foo    bar\n# @prettier\n';
	const noBreakSpaceCommand = '\u00A0\n# @format\nfoo    bar\n';
	const trailingComment = 'foo    bar # @format\n';
	const commentsOnly = '# foo    bar\n';

	await expect(format(longerWord, options)).resolves.toBe(longerWord);
	await expect(format(followingText, options)).resolves.toBe(followingText);
	await expect(format(embeddedLineSeparator, options)).resolves.toBe(
		embeddedLineSeparator
	);
	await expect(format(precedingText, options)).resolves.toBe(precedingText);
	await expect(format(extraHash, options)).resolves.toBe(extraHash);
	await expect(format(afterCommand, options)).resolves.toBe(afterCommand);
	await expect(format(noBreakSpaceCommand, options)).resolves.toBe(
		noBreakSpaceCommand
	);
	await expect(format(trailingComment, options)).resolves.toBe(
		trailingComment
	);
	await expect(format(commentsOnly, options)).resolves.toBe(commentsOnly);
});

test('wraps leading prose containing pragma words and prefixes', async () => {
	const input =
		'# foo bar baz @format qux\n#\n# @prettier foo bar baz\n#\n# foo bar baz @formatting\nfoo    bar\n';
	const options = { parser: 'sh', plugins: [pluginShell], printWidth: 13 };

	const output = await format(input, options);

	expect(output).toBe(
		'# foo bar baz\n# @format qux\n#\n# @prettier foo\n# bar baz\n#\n# foo bar baz\n# @formatting\nfoo bar\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		case: 'no-break space before a pragma word',
		input: `# foo bar baz qux quux corge grault garply waldo fred plugh xyzzy thud \u00A0@format
#
# - foo bar baz qux quux corge grault garply waldo @prettier
#
# foo bar baz qux
foo    bar
`,
		output: `# foo bar baz
# qux quux
# corge
# grault
# garply
# waldo fred
# plugh xyzzy
# thud \u00A0@format
#
# - foo bar
#   baz qux
#   quux
#   corge
#   grault
#   garply
#   waldo @prettier
#
# foo bar baz
# qux
foo bar
`,
	},
	{
		case: 'Unicode line separator in a comment',
		input: '# foo\u2028bar\n# foo bar baz @format\nfoo    bar\n',
		output: '# foo\u2028bar foo\n# bar baz @format\nfoo bar\n',
	},
])(
	'wraps leading comments containing a $case without creating a pragma',
	async ({ input, output: expectedOutput }) => {
		const options = {
			parser: 'sh',
			plugins: [pluginShell],
			printWidth: 13,
		};

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);

		const unformatted = output.replace('\nfoo bar\n', '\nfoo    bar\n');

		await expect(
			format(unformatted, { ...options, requirePragma: true })
		).resolves.toBe(unformatted);
	}
);

test('preserves a pragma after a no-break space between leading comments', async () => {
	const input = '# foo   bar\n#\u00A0@format\n# baz   qux\ncorge    grault\n';
	const options = { parser: 'sh', plugins: [pluginShell] };

	const output = await format(input, options);

	expect(output).toBe(
		'# foo bar\n#\n#\u00A0@format\n#\n# baz qux\ncorge grault\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
	await expect(
		format(output.replace('corge grault', 'corge    grault'), {
			...options,
			requirePragma: true,
		})
	).resolves.toBe(output);
});

test('finds a leading pragma after standalone shell continuations', async () => {
	const input = '  \\\n# foo \\\n\\\n# @prettier\nfoo    bar\n';
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		requirePragma: true,
	};

	const output = await format(input, options);

	expect(output).toBe('# foo \\\n\n# @prettier\nfoo bar\n');
	await expect(format(output, options)).resolves.toBe(output);
	await expect(
		format(output.replace('foo bar', 'foo    bar'), options)
	).resolves.toBe(output);
});

test('leaves scripts without an active leading pragma unformatted', async () => {
	const command = 'foo \\\n# @format\nbar    baz\n';
	const escapedBackslash = '\\\\\n# @format\nfoo    bar\n';
	const splitComment = '# @for\\\n\\\n# mat\nfoo    bar\n';
	const escapedSpace = '\\ \n# @format\nfoo    bar\n';
	const options = {
		parser: 'sh',
		plugins: [pluginShell],
		requirePragma: true,
	};

	await expect(format(command, options)).resolves.toBe(command);
	await expect(format(escapedBackslash, options)).resolves.toBe(
		escapedBackslash
	);
	await expect(format(splitComment, options)).resolves.toBe(splitComment);
	await expect(format(escapedSpace, options)).resolves.toBe(escapedSpace);
});

test('keeps a trailing pragma on the same line as its command', async () => {
	const input = 'foo    bar #\u00A0@format\n';
	const options = { parser: 'sh', plugins: [pluginShell] };

	const output = await format(input, options);

	expect(output).toBe('foo bar #\u00A0@format\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		context: 'reflow after a protected block in the previous branch',
		input: 'if true; then\n  foo\n  #! kept\nelse # independent prose long enough to wrap at this width\n  bar\nfi\n',
		output: 'if true; then\n  foo\n  #! kept\nelse\n  # independent prose long enough to\n  # wrap at this width\n  bar\nfi\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a protected block at the start of an else branch',
		input: 'if true; then\n  foo\nelse # independent prose long enough to wrap at this width\n  # prettier-ignore\n  bar\nfi\n',
		output: 'if true; then\n  foo\nelse # independent prose long enough to wrap at this width\n  # prettier-ignore\n  bar\nfi\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a standalone tag after a list item',
		input: '# 10. An item.\n# <br />\n#     ```sh\n#     echo   foo\n#     ```\necho 1\n',
		output: '# 10. An item.\n# <br />\n#     ```sh\n#     echo   foo\n#     ```\necho 1\n',
		settings: {},
	},
	{
		context: 'a list fence after inline HTML',
		input: '# 10. An item.\n# <span>More text</span>\n#     ```sh\n#     echo   foo\n#     ```\necho 1\n',
		output: '# 10. An item. <span>More text</span>\n#     ```sh\n#     echo   foo\n#     ```\necho 1\n',
		settings: {},
	},
	{
		context: 'a protected comment block',
		input: '# prettier-ignore\n#\necho 1 # trailing prose that should definitely wrap at forty columns\n',
		output: '# prettier-ignore\n#\necho 1 # trailing prose that should definitely wrap at forty columns\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a single separator above moved prose',
		input: '# Copy\n#\necho 1 # trailing prose that should definitely wrap at forty columns\n',
		output: '# Copy\n#\n# trailing prose that should definitely\n# wrap at forty columns\necho 1\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a paragraph break after a trailing comment',
		input: 'if true; then # First.\n  #\n  # Second.\n  foo\nfi\n',
		output: 'if true; then # First.\n  #\n  # Second.\n  foo\nfi\n',
		settings: { shCommentWrap: 'full-line' as const },
	},
	{
		context: 'a code fence after a list continuation',
		input: '# 1. Run these commands from the root\n# of the repository:\n#     ```sh\n#     pnpm   install\n#     pnpm build\n#     ```\n# 2. Done.\necho 1',
		output: '# 1. Run these commands from the root of the repository:\n#     ```sh\n#     pnpm   install\n#     pnpm build\n#     ```\n# 2. Done.\necho 1\n',
		settings: {},
	},
])(
	'preserves $context',
	async ({ input, output: expectedOutput, settings }) => {
		const options = {
			parser: 'sh',
			plugins: [pluginShell],
			...settings,
		};
		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('reports syntax errors with their position', async () => {
	const input = 'echo é\necho 😀 )\n';
	let result: unknown;

	try {
		await format(input, { filepath: 'foo.sh', plugins: [pluginShell] });
	} catch (error) {
		result = error;
	}

	expect(result).toBeInstanceOf(ParseError);
	expect(result).toHaveProperty(
		'text',
		'a command can only contain words and redirects; encountered `)`'
	);
	expect(result).toHaveProperty('pos', { column: 10, line: 2, offset: 18 });
	expect(result).toHaveProperty('loc', { start: { column: 9, line: 2 } });
	expect(result).toHaveProperty('codeFrame', expect.stringContaining('^'));
});

test.each([
	[
		'parse errors without a position',
		new ParseError({ incomplete: false, text: 'foo' }),
	],
	[
		'other errors with a position',
		Object.assign(new Error('foo'), {
			pos: { column: 0, line: 1, offset: 0 },
		}),
	],
])('preserves %s from `sh-syntax`', async (_description, error) => {
	vi.resetModules();
	vi.doMock(import('sh-syntax'), async (importOriginal) => {
		const original = await importOriginal();

		return {
			...original,
			processor: Object.assign(
				vi.fn().mockRejectedValue(error),
				original.processor
			),
		};
	});
	onTestFinished(() => {
		vi.doUnmock('sh-syntax');
		vi.resetModules();
	});
	const plugin = await import('./index.ts');

	await expect(
		format('foo\n', { filepath: 'foo.sh', plugins: [plugin] })
	).rejects.toBe(error);
	expect(error).not.toHaveProperty('loc');
});

test.each([
	['ASCII text', 'echo foo'],
	['an emoji', 'echo 😀'],
])('reports UTF-16 offsets for statements after %s', async (_, first) => {
	const parser = pluginShell.parsers.sh;
	const input = `${first}\nbar\n`;
	const ast = await parser.parse(input, {
		filepath: 'foo.sh',
	} as unknown as ParserOptions);

	expect(parser.locStart(ast)).toBe(0);
	expect(parser.locEnd(ast)).toBe(input.length - 1);
	expect(parser.locEnd(ast.stmts[0]!)).toBe(first.length);
	expect(parser.locStart(ast.stmts[1]!)).toBe(input.indexOf('bar'));
});
