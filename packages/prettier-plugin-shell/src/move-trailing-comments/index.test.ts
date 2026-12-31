import { print } from 'sh-syntax';
import { expect, test } from 'vite-plus/test';
import { BASH_VARIANT } from '../constants/index.ts';
import createCommentFinder from '../find-comments/index.ts';
import moveTrailingComments from './index.ts';

const OPTIONS = {
	filepath: 'foo.sh',
	findComments: createCommentFinder(BASH_VARIANT),
	tabWidth: 2,
	useTabs: false,
	variant: BASH_VARIANT,
};

async function reprint(text: string): Promise<string> {
	const output = await print(text);
	return output;
}

async function reprintUnchanged(text: string): Promise<string> {
	await Promise.resolve();
	return text;
}

test('moves trailing comments above their lines', async () => {
	const input = 'foo() {\n  bar # baz\n  qux # quux\n}\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'foo() {\n  # baz\n  bar\n  # quux\n  qux\n}\n'
	);
});

test('moves comments on continued commands above their first line', async () => {
	const input = 'foo \\\n  | bar # baz\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'# baz\nfoo \\\n  | bar\n'
	);
});

test('moves comments on closing lines into the block body', async () => {
	const input =
		'for foo in "$@"; do\n  bar\ndone # baz\nif qux; then\n  quux\nfi # corge\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'for foo in "$@"; do\n  bar\n  # baz\ndone\nif qux; then\n  quux\n  # corge\nfi\n'
	);
});

test('indents comments on closing lines one level deeper than the line', async () => {
	const input = 'if foo; then\n  cat << EOF\nbar\nEOF\nfi # baz\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'if foo; then\n  cat << EOF\nbar\nEOF\n  # baz\nfi\n'
	);
});

test('respects `useTabs`', async () => {
	const input = 'if foo; then\n\tcat << EOF\nbar\nEOF\nfi # baz\n';
	const options = { ...OPTIONS, useTabs: true };

	await expect(
		moveTrailingComments(input, options, reprintUnchanged)
	).resolves.toBe('if foo; then\n\tcat << EOF\nbar\nEOF\n\t# baz\nfi\n');
});

test('moves comments above assignments that resemble closing lines', async () => {
	const input = 'done=false # foo\nfi-bar # baz\n}qux # quux\n';

	await expect(
		moveTrailingComments(input, OPTIONS, reprintUnchanged)
	).resolves.toBe('# foo\ndone=false\n# baz\nfi-bar\n# quux\n}qux\n');
});

test('separates moved comments from comments above them', async () => {
	const input = '# foo\nbar # baz\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'# foo\n#\n# baz\nbar\n'
	);
});

test('keeps suppression comments at the end of their lines', async () => {
	const inputWithGitleaks = 'foo=bar # gitleaks:allow\n';
	const inputWithDetectSecrets = 'foo=bar # pragma: allowlist secret\n';
	const inputWithSemgrep = 'foo # nosemgrep\n';
	const inputWithCodespell = 'foo # codespell:ignore\n';
	const inputWithCSpell = 'foo # cspell:disable-line\n';
	const inputWithSonar = 'foo # NOSONAR\n';
	const inputWithTruffleHog = 'foo=bar # trufflehog:ignore\n';
	const inputWithGitGuardian = 'foo=bar # ggignore\n';
	const inputWithNextLineSecret = 'foo # pragma: allowlist nextline secret\n';

	await expect(
		moveTrailingComments(inputWithGitleaks, OPTIONS, reprint)
	).resolves.toBe(inputWithGitleaks);
	await expect(
		moveTrailingComments(inputWithDetectSecrets, OPTIONS, reprint)
	).resolves.toBe(inputWithDetectSecrets);
	await expect(
		moveTrailingComments(inputWithSemgrep, OPTIONS, reprint)
	).resolves.toBe(inputWithSemgrep);
	await expect(
		moveTrailingComments(inputWithCodespell, OPTIONS, reprint)
	).resolves.toBe(inputWithCodespell);
	await expect(
		moveTrailingComments(inputWithCSpell, OPTIONS, reprint)
	).resolves.toBe(inputWithCSpell);
	await expect(
		moveTrailingComments(inputWithSonar, OPTIONS, reprint)
	).resolves.toBe(inputWithSonar);
	await expect(
		moveTrailingComments(inputWithTruffleHog, OPTIONS, reprint)
	).resolves.toBe(inputWithTruffleHog);
	await expect(
		moveTrailingComments(inputWithGitGuardian, OPTIONS, reprint)
	).resolves.toBe(inputWithGitGuardian);
	await expect(
		moveTrailingComments(inputWithNextLineSecret, OPTIONS, reprint)
	).resolves.toBe(inputWithNextLineSecret);
});

test('leaves comments in place when moving them would change the code', async () => {
	const input = 'foo="bar\nbaz" # qux\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		input
	);
});

test('leaves comments in place when removing them would continue the line', async () => {
	const input = 'echo foo\\  # bar\nbaz\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		input
	);
});

test('moves the other comments when one has to stay', async () => {
	const input = 'foo="bar\nbaz" # qux\nquux # corge\n';
	const inputWithArithmetic = 'foo=$((bar\n  + baz)) # qux\nquux # corge\n';
	const inputWithContinuation = 'echo foo\\  # bar\nbaz\nqux # quux\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'foo="bar\nbaz" # qux\n# corge\nquux\n'
	);
	await expect(
		moveTrailingComments(inputWithArithmetic, OPTIONS, reprint)
	).resolves.toBe('foo=$((bar\n  + baz)) # qux\n# corge\nquux\n');
	await expect(
		moveTrailingComments(inputWithContinuation, OPTIONS, reprint)
	).resolves.toBe('echo foo\\  # bar\nbaz\n# quux\nqux\n');
});

test('keeps directives, pragmas, and `prettier-ignore` at the end of their lines', async () => {
	const inputWithDirective = 'foo # shellcheck disable=SC2086\n';
	const inputWithPragma = 'foo # @format\n';
	const inputWithIgnoreMarker = 'foo # prettier-ignore\n';
	const inputWithNextLineDirective = 'foo # cspell:disable-next-line\nbar\n';
	const inputWithSlurmDirective = 'foo # SBATCH --time=1\n';
	const inputWithGridEngineDirective = 'foo #$ -cwd\n';
	const inputWithPbsDirective = 'foo # PBS -N bar\n';
	const inputWithAttachedDirective = 'foo #SBATCH--mem=1G\n';
	const inputWithFluxDirective = 'foo # flux: -N 4\n';

	await expect(
		moveTrailingComments(inputWithDirective, OPTIONS, reprint)
	).resolves.toBe(inputWithDirective);
	await expect(
		moveTrailingComments(inputWithPragma, OPTIONS, reprint)
	).resolves.toBe(inputWithPragma);
	await expect(
		moveTrailingComments(inputWithIgnoreMarker, OPTIONS, reprint)
	).resolves.toBe(inputWithIgnoreMarker);
	await expect(
		moveTrailingComments(inputWithNextLineDirective, OPTIONS, reprint)
	).resolves.toBe(inputWithNextLineDirective);
	await expect(
		moveTrailingComments(inputWithSlurmDirective, OPTIONS, reprint)
	).resolves.toBe(inputWithSlurmDirective);
	await expect(
		moveTrailingComments(inputWithGridEngineDirective, OPTIONS, reprint)
	).resolves.toBe(inputWithGridEngineDirective);
	await expect(
		moveTrailingComments(inputWithPbsDirective, OPTIONS, reprint)
	).resolves.toBe(inputWithPbsDirective);
	await expect(
		moveTrailingComments(inputWithAttachedDirective, OPTIONS, reprint)
	).resolves.toBe(inputWithAttachedDirective);
	await expect(
		moveTrailingComments(inputWithFluxDirective, OPTIONS, reprint)
	).resolves.toBe(inputWithFluxDirective);
});

test('keeps comments below directives that cover the next line in place', async () => {
	const input = '# nosemgrep: foo\neval "$bar" # baz\n';
	const inputBelowTrailingDirective =
		'foo=bar # codespell:ignore-next-line wrod\nbaz=qux # quux\n';
	const inputOnContinuedCommand =
		'# cspell:disable-next-line\nfoo \\\n  bar # baz\n';
	const inputBelowIgnoreMarker = '# prettier-ignore\nfoo # bar\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		input
	);
	await expect(
		moveTrailingComments(inputBelowTrailingDirective, OPTIONS, reprint)
	).resolves.toBe(inputBelowTrailingDirective);
	await expect(
		moveTrailingComments(inputOnContinuedCommand, OPTIONS, reprint)
	).resolves.toBe(inputOnContinuedCommand);
	await expect(
		moveTrailingComments(inputBelowIgnoreMarker, OPTIONS, reprint)
	).resolves.toBe(inputBelowIgnoreMarker);
});

test('keeps comments on branch lines below directives that cover the next line', async () => {
	const input =
		'if foo; then\n  bar\n# cspell:disable-next-line\nelif baz; then # qux\n  quux\nfi\n';
	const inputBelowIgnoreMarker =
		'if foo; then\n  bar\n# prettier-ignore\nelse # baz\n  qux\nfi\n';
	const inputBelowTrailingDirective =
		'if foo; then\n  bar # eslint-disable-next-line\nelif baz; then # qux\n  quux\nfi\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		input
	);
	await expect(
		moveTrailingComments(inputBelowIgnoreMarker, OPTIONS, reprint)
	).resolves.toBe(inputBelowIgnoreMarker);
	await expect(
		moveTrailingComments(inputBelowTrailingDirective, OPTIONS, reprint)
	).resolves.toBe(inputBelowTrailingDirective);
});

test('doesn’t separate moved comments from scheduler directives next to them', async () => {
	await expect(
		moveTrailingComments('#SBATCH --time=1\nfoo # bar\n', OPTIONS, reprint)
	).resolves.toBe('#SBATCH --time=1\n# bar\nfoo\n');
	await expect(
		moveTrailingComments(
			'if foo; then\n  bar\nelse # baz\n  #SBATCH --time=1\n  qux\nfi\n',
			OPTIONS,
			reprint
		)
	).resolves.toBe(
		'if foo; then\n  bar\nelse\n  # baz\n  #SBATCH --time=1\n  qux\nfi\n'
	);
	await expect(
		moveTrailingComments(
			"#PBS -v 'FOO=foo \\\n#bar baz'\nqux # quux\n",
			OPTIONS,
			reprint
		)
	).resolves.toBe("#PBS -v 'FOO=foo \\\n#bar baz'\n# quux\nqux\n");
});

test.each([
	['a command', 'PBS -N x \\\\'],
	['a heredoc', "cat << 'E\\\\'\n#PBS -N a \\\nE\\\\"],
])('moves trailing comments after PBS text in %s', async (_, prefix) => {
	const input = `${prefix}\n# Existing paragraph\necho b # note\n`;

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		`${prefix}\n# Existing paragraph\n#\n# note\necho b\n`
	);
});

test('keeps comments in place when moving them would continue a PBS directive', async () => {
	const input = "#PBS -v 'FOO=foo \\\nbar # baz\n";
	const inputWithContinuedLine = "#PBS -v 'FOO=foo \\\n#bar \\\nbaz # qux\n";

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		input
	);
	await expect(
		moveTrailingComments(inputWithContinuedLine, OPTIONS, reprint)
	).resolves.toBe(inputWithContinuedLine);
	await expect(
		moveTrailingComments(
			'#SBATCH --time=1 # foo \\\nbar # baz\n',
			OPTIONS,
			reprint
		)
	).resolves.toBe('#SBATCH --time=1 # foo \\\n# baz\nbar\n');
});

test('moves comments on `elif` and `else` lines into their branches', async () => {
	const input =
		'if foo; then\n  bar\nelif baz; then # qux\n  quux\nelse # corge\n  grault\nfi\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'if foo; then\n  bar\nelif baz; then\n  # qux\n  quux\nelse\n  # corge\n  grault\nfi\n'
	);
});

test('aligns moved comments with the body across leading and trailing blank lines', async () => {
	const input = 'if foo; then\n  bar\nelse # baz\n\n    qux\n\nfi # quux\n';

	await expect(
		moveTrailingComments(input, OPTIONS, reprintUnchanged)
	).resolves.toBe(
		'if foo; then\n  bar\nelse\n    # baz\n\n    qux\n\n    # quux\nfi\n'
	);
});

test('moves comments on continued `elif` lines into their branches', async () => {
	const input =
		'if foo; then\n  bar\nelif [[ -n "$baz" &&\n  -n "$qux" ]]; then # quux\n  corge\nfi\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'if foo; then\n  bar\nelif [[ -n "$baz"\n  && -n "$qux" ]]; then\n  # quux\n  corge\nfi\n'
	);
});

test('moves comments above lines that only resemble branches', async () => {
	const input = 'elif=then # foo\nelif-bar then # baz\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'# foo\nelif=then\n# baz\nelif-bar then\n'
	);
});

test('separates moved comments from comments below them', async () => {
	const input = 'if foo; then\n  bar\nelse # baz\n  # qux\n  quux\nfi\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'if foo; then\n  bar\nelse\n  # baz\n  #\n  # qux\n  quux\nfi\n'
	);
});

test('separates moved comments from each other', async () => {
	const input = 'if foo; then\n  bar\nelse # baz\n  qux # quux\nfi\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'if foo; then\n  bar\nelse\n  # baz\n  #\n  # quux\n  qux\nfi\n'
	);
});

test('keeps `#!` comments at the end of their lines', async () => {
	const input = 'foo #!/bin/false\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		input
	);
});

test('ignores backslashes that don’t continue a command', async () => {
	const inputBelowComment = '# foo \\\nbar # baz\n';
	const inputWithEscapedBackslash = 'foo \\\\\nbar # baz\n';
	const inputWithEscapedPipe = 'foo \\|\nbar # baz\n';

	await expect(
		moveTrailingComments(inputBelowComment, OPTIONS, reprint)
	).resolves.toBe('# foo \\\n#\n# baz\nbar\n');
	await expect(
		moveTrailingComments(inputWithEscapedBackslash, OPTIONS, reprint)
	).resolves.toBe('foo \\\\\n# baz\nbar\n');
	await expect(
		moveTrailingComments(inputWithEscapedPipe, OPTIONS, reprint)
	).resolves.toBe('foo \\|\n# baz\nbar\n');
});

test('moves comments on lines continued with `&&` above their first line', async () => {
	const input = 'if [[ -n "$foo" &&\n  -n "$bar" ]]; then # baz\n  qux\nfi\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'# baz\nif [[ -n "$foo"\n  && -n "$bar" ]]; then\n  qux\nfi\n'
	);
});

test('moves comments on lines that start with `&&` or `||` above their first line', async () => {
	await expect(
		moveTrailingComments(
			'if [[ -n "$foo"\n  && -n "$bar" ]]; then # baz\n  qux\nfi\n',
			OPTIONS,
			reprint
		)
	).resolves.toBe(
		'# baz\nif [[ -n "$foo"\n  && -n "$bar" ]]; then\n  qux\nfi\n'
	);
	await expect(
		moveTrailingComments(
			'[[ -n "$foo"\n  || -n "$bar" ]] # baz\n',
			OPTIONS,
			reprint
		)
	).resolves.toBe('# baz\n[[ -n "$foo"\n  || -n "$bar" ]]\n');
});

test.each([
	{ effect: 'drops', replacement: 'foo\n' },
	{ effect: 'duplicates', replacement: '# bar\n# bar\nfoo\n' },
])(
	'moves the other comment when reprinting $effect one',
	async ({ replacement }) => {
		const input = 'foo # bar\nbaz # qux\n';

		const reprintWithFault = async (text: string) => {
			const output = await reprint(
				text.replace('# bar\nfoo\n', replacement)
			);
			return output;
		};

		const output = await moveTrailingComments(
			input,
			OPTIONS,
			reprintWithFault
		);

		expect(output).toBe('foo # bar\n# qux\nbaz\n');
		await expect(
			moveTrailingComments(output, OPTIONS, reprintWithFault)
		).resolves.toBe(output);
	}
);

test('keeps comments in place when reprinting puts one back at the end of its line', async () => {
	const restoreComment = async (): Promise<string> => {
		await Promise.resolve();
		return 'foo  # bar\n';
	};

	await expect(
		moveTrailingComments('foo # bar\n', OPTIONS, restoreComment)
	).resolves.toBe('foo # bar\n');
});

test('moves every other comment when one between them has to stay', async () => {
	const input =
		'foo # bar\nbaz=$((qux\n  + quux)) # corge\ngrault # garply\nwaldo # fred\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		'# bar\nfoo\nbaz=$((qux\n  + quux)) # corge\n# garply\ngrault\n# fred\nwaldo\n'
	);
});

test('leaves comments in place when none of their moves can be validated', async () => {
	const input =
		'foo=$((bar\n  + baz)) # qux\nquux=$((corge\n  + grault)) # garply\n';

	await expect(moveTrailingComments(input, OPTIONS, reprint)).resolves.toBe(
		input
	);
});

test('leaves comments in place when the moves that pass on their own fail together', async () => {
	const input =
		'foo # bar\nbaz # qux\nquux # corge\ngrault=$((garply\n  + waldo)) # fred\n';

	const restoreComment = async (text: string): Promise<string> => {
		await Promise.resolve();
		return text.includes('# corge\nquux')
			? text.replace('# bar\nfoo', 'foo  # bar')
			: text;
	};

	await expect(
		moveTrailingComments(input, OPTIONS, restoreComment)
	).resolves.toBe(input);
});

test('moves the other comments when reprinting puts one back at the end of its line', async () => {
	const restoreComment = async (text: string): Promise<string> => {
		await Promise.resolve();
		return text.replace('# bar\nfoo\n', 'foo  # bar\n');
	};

	await expect(
		moveTrailingComments('foo # bar\nbaz # qux\n', OPTIONS, restoreComment)
	).resolves.toBe('foo # bar\n# qux\nbaz\n');
});
