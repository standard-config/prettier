import type { ParserOptions } from 'prettier';
import { expect, test } from 'vite-plus/test';
import { BATS_VARIANT } from '../constants/index.ts';
import findComments from './index.ts';

const OPTIONS = {} as unknown as ParserOptions;

test('finds comments on lines of their own', async () => {
	const input = ['# foo', 'bar'];
	const inputInFunction = ['foo() {', '  # bar', '  baz', '}'];
	const inputInCase = ['case "$1" in', '  # foo', '  bar) : ;;', 'esac'];
	const inputInCommandSubstitution = ['foo="$(', '  # bar', '  baz', ')"'];
	const inputInPipeline = ['foo \\', '  |', '  # bar', '  baz'];

	await expect(findComments(input, OPTIONS)).resolves.toStrictEqual({
		fullLine: new Set([0]),
		trailing: new Map(),
	});
	await expect(findComments(inputInFunction, OPTIONS)).resolves.toStrictEqual(
		{
			fullLine: new Set([1]),
			trailing: new Map(),
		}
	);
	await expect(findComments(inputInCase, OPTIONS)).resolves.toStrictEqual({
		fullLine: new Set([1]),
		trailing: new Map(),
	});
	await expect(
		findComments(inputInCommandSubstitution, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set([1]),
		trailing: new Map(),
	});
	await expect(findComments(inputInPipeline, OPTIONS)).resolves.toStrictEqual(
		{
			fullLine: new Set([2]),
			trailing: new Map(),
		}
	);
});

test('finds comments that follow code', async () => {
	const input = ['foo # bar'];
	const inputAfterQuotedHash = ['foo "bar #baz" # qux'];
	/* oxlint-disable-next-line eslint/no-template-curly-in-string */
	const inputAfterParameterHashes = ['foo ${#bar} $# # baz'];
	const inputWithHashInComment = ['foo # bar # baz'];

	await expect(findComments(input, OPTIONS)).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 4]]),
	});
	await expect(
		findComments(inputAfterQuotedHash, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 15]]),
	});
	await expect(
		findComments(inputAfterParameterHashes, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 15]]),
	});
	await expect(
		findComments(inputWithHashInComment, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 4]]),
	});
});

test('excludes shebangs, heredocs, and strings', async () => {
	const inputWithShebang = ['#!/bin/sh'];
	const inputWithHeredoc = ['cat << EOF', '# foo', 'bar # baz', 'EOF'];
	const inputWithContinuedHeredocLine = [
		'cat << EOF',
		'# foo \\',
		'EOF',
		'# bar',
		'EOF',
	];
	const inputWithSingleQuotedString = ["jq -r '", '  # foo', "  .bar' baz"];
	const inputWithDoubleQuotedString = ['foo="bar', '# baz"'];

	await expect(
		findComments(inputWithShebang, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithHeredoc, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithContinuedHeredocLine, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithSingleQuotedString, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithDoubleQuotedString, OPTIONS)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
});

test('excludes string lines that end before a trailing comment', async () => {
	const input = ["foo='", "# bar' # baz"];

	await expect(findComments(input, OPTIONS)).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[1, 7]]),
	});
});

test('finds comments beside strings that resemble markers', async () => {
	const input = ['# foo', 'bar=prettier_plugin_shell_mark_0_'];

	await expect(findComments(input, OPTIONS)).resolves.toStrictEqual({
		fullLine: new Set([0]),
		trailing: new Map(),
	});
});

test('ignores hashes followed by a digit in a string', async () => {
	const input = ["foo='", "#2 bar'"];

	await expect(findComments(input, OPTIONS)).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
});

test('respects `variant`', async () => {
	const input = ['@test "foo" {', '  # bar', '  run baz', '}'];
	const options = { variant: BATS_VARIANT } as unknown as ParserOptions;

	await expect(findComments(input, options)).resolves.toStrictEqual({
		fullLine: new Set([1]),
		trailing: new Map(),
	});
});

test('finds comments outside heredocs with a hash-prefixed delimiter', async () => {
	const input = ['# foo', 'bar() {', "  cat << '#EOF'", 'baz', '#EOF', '}'];

	await expect(findComments(input, OPTIONS)).resolves.toStrictEqual({
		fullLine: new Set([0]),
		trailing: new Map(),
	});
});
