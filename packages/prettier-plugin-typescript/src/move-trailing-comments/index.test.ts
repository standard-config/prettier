import type { Options } from 'prettier';
import { expect, test } from 'vite-plus/test';
import findComments from '../find-comments/index.ts';
import { getParserOptions } from '../test-utilities/index.ts';
import moveTrailingComments from './index.ts';

async function move(text: string, options: Options = {}): Promise<string> {
	const parserOptions = await getParserOptions(text, {
		printWidth: 20,
		...options,
	});
	const found = await findComments(text, 'babel', parserOptions);

	return moveTrailingComments(text, found, parserOptions)
		.toSorted((a, b) => a.start - b.start)
		.toReversed()
		.reduce(
			(result, edit) =>
				result.slice(0, edit.start) +
				edit.text +
				result.slice(edit.end),
			text
		);
}

test('moves trailing comments above their lines', async () => {
	await expect(move('foo(); // bar baz qux quux corge\n')).resolves.toBe(
		'// bar baz qux quux corge\nfoo();\n'
	);
	await expect(move('foo(); // bar\nbaz(); // qux\n')).resolves.toBe(
		'// bar\nfoo();\n// qux\nbaz();\n'
	);
});

test('moves comments above lines inside a statement', async () => {
	await expect(move('foo(\n  bar, // baz\n  qux,\n);\n')).resolves.toBe(
		'foo(\n  // baz\n  bar,\n  qux,\n);\n'
	);
});

test('leaves comments on the closing line of a block in place', async () => {
	const input = 'if (foo) {\n  bar();\n} // baz qux quux corge\n';

	await expect(move(input)).resolves.toBe(input);
});

test('keeps the original indentation when moving a comment', async () => {
	await expect(move('if (foo) {\n\tbar(); // baz\n}\n')).resolves.toBe(
		'if (foo) {\n\t// baz\n\tbar();\n}\n'
	);
});

test('moves comments after other comments on their line', async () => {
	await expect(move('foo(/* bar */); // baz\n')).resolves.toBe(
		'// baz\nfoo(/* bar */);\n'
	);
});

test.each([
	['a closing JSX tag', 'const foo = <div>\nbar</div>; // baz\n'],
	['a closing parenthesis', 'foo(\n  bar\n); // baz\n'],
	['a switch label', 'switch (foo) {\ncase 1: // bar\ncase 2:\n}\n'],
	['part of an expression', 'const foo = bar // baz\n  ? qux\n  : quux;\n'],
	['a protected call', '// @ts-ignore\n\n// foo\nbar(); // baz\n'],
	[
		'an argument inside JSX text',
		'const foo = <div>\nbar {baz // qux\n}\n</div>;\n',
	],
])('keeps a comment after %s in place', async (_, input) => {
	await expect(move(input)).resolves.toBe(input);
});

test('keeps the line comment delimiter for a `detect-secrets` suppression', async () => {
	const input = "foo(); // pragma: allowlist nextline secret\nbar = 'baz';\n";

	await expect(move(input)).resolves.toBe(input);
});

test.each([
	'@ts-ignore foo,',
	'eslint-disable',
	'eslint-disable-line',
	'eslint-disable-line -- */',
	'eslint no-console: off',
	'falls through',
	'gitleaks:allow',
	'global bar,',
	'oxlint-enable',
])('keeps a trailing `%s` directive in line form', async (directive) => {
	const input = `foo(); // ${directive}\n`;

	await expect(move(input)).resolves.toBe(input);
});

test('keeps comments that would change meaning in place', async () => {
	const inputWithDirective = 'foo(); //#region\n';
	const inputWithLegalComment = 'foo(); //! bar\n';
	const inputInTemplate = 'const foo = `bar\nbaz`; // qux\n';
	const inputAfterTemplate = 'const foo = `bar\n`; // baz\n';
	const inputBelowFallThrough =
		'switch (foo) {\ncase 1:\nbar();\n// falls through\n\ncase 2: // baz\n}\n';
	const inputBelowBlockFallThrough =
		'switch (foo) {\ncase 1: {\nbar(); /* falls through */\n\n} // baz\ndefault:\n}\n';
	const inputAfterBlockDirective = '/* @ts-expect-error */\nfoo(); // bar\n';
	const inputAfterLineDirective =
		'// eslint-disable-next-line\nfoo(); // bar\n';
	const inputAfterMultiLineDirective =
		'/* eslint-disable-next-line\n  no-console */\nfoo(); // bar\n';
	const inputAfterOpenDirective =
		'/*\neslint-disable-next-line no-console\n*/\nfoo(); // bar\n';
	const inputBelowNoSemgrep = '// nosemgrep: foo\nbar(); // baz\n';
	const inputBelowAllowlist =
		'// pragma: allowlist nextline secret\nfoo = bar; // baz\n';
	const inputAfterTrailingBlockDirective =
		'foo(); /* eslint-disable-next-line\n  no-console */\nbar(); // baz\n';
	const inputEmpty = '// foo\nbar(); //\n';
	const inputLegalSuppression = 'foo(); //! bar gitleaks:allow\n';
	const inputSuppressionInTemplate =
		'const foo = `bar\nbaz`; // eslint-disable-line\n';

	await expect(move(inputWithDirective)).resolves.toBe(inputWithDirective);
	await expect(move(inputWithLegalComment)).resolves.toBe(
		inputWithLegalComment
	);
	await expect(move(inputInTemplate)).resolves.toBe(inputInTemplate);
	await expect(move(inputAfterTemplate)).resolves.toBe(inputAfterTemplate);
	await expect(move(inputBelowFallThrough)).resolves.toBe(
		inputBelowFallThrough
	);
	await expect(move(inputBelowBlockFallThrough)).resolves.toBe(
		inputBelowBlockFallThrough
	);
	await expect(move(inputAfterBlockDirective)).resolves.toBe(
		inputAfterBlockDirective
	);
	await expect(move(inputAfterLineDirective)).resolves.toBe(
		inputAfterLineDirective
	);
	await expect(move(inputAfterMultiLineDirective)).resolves.toBe(
		inputAfterMultiLineDirective
	);
	await expect(move(inputAfterOpenDirective)).resolves.toBe(
		inputAfterOpenDirective
	);
	await expect(move(inputBelowNoSemgrep)).resolves.toBe(inputBelowNoSemgrep);
	await expect(move(inputBelowAllowlist)).resolves.toBe(inputBelowAllowlist);
	await expect(move(inputAfterTrailingBlockDirective)).resolves.toBe(
		inputAfterTrailingBlockDirective
	);
	await expect(move(inputEmpty)).resolves.toBe(inputEmpty);
	await expect(move(inputLegalSuppression)).resolves.toBe(
		inputLegalSuppression
	);
	await expect(move(inputSuppressionInTemplate)).resolves.toBe(
		inputSuppressionInTemplate
	);
	await expect(
		move('foo(); // eslint-disable-next-line\nbar(); // baz\n')
	).resolves.toBe('foo(); // eslint-disable-next-line\nbar(); // baz\n');
});
