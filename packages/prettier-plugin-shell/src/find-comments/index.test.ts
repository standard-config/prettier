import { expect, test } from 'vite-plus/test';
import { BASH_VARIANT, BATS_VARIANT } from '../constants/index.ts';
import createCommentFinder from './index.ts';

test('reuses comment positions until the script changes', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const input = 'echo foo # bar\n';
	const result = await findComments(input);

	await expect(findComments(input)).resolves.toBe(result);
	await expect(findComments('# bar\necho foo\n')).resolves.toStrictEqual({
		fullLine: new Set([0]),
		trailing: new Map(),
	});
	await expect(findComments(input)).resolves.not.toBe(result);
});

test('finds comments on lines of their own', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const input = ['# foo', 'bar'];
	const inputInFunction = ['foo() {', '  # bar', '  baz', '}'];
	const inputInCase = ['case "$1" in', '  # foo', '  bar) : ;;', 'esac'];
	const inputInCommandSubstitution = ['foo="$(', '  # bar', '  baz', ')"'];
	const inputInPipeline = ['foo \\', '  |', '  # bar', '  baz'];

	await expect(findComments(input.join('\n'))).resolves.toStrictEqual({
		fullLine: new Set([0]),
		trailing: new Map(),
	});
	await expect(
		findComments(inputInFunction.join('\n'))
	).resolves.toStrictEqual({
		fullLine: new Set([1]),
		trailing: new Map(),
	});
	await expect(findComments(inputInCase.join('\n'))).resolves.toStrictEqual({
		fullLine: new Set([1]),
		trailing: new Map(),
	});
	await expect(
		findComments(inputInCommandSubstitution.join('\n'))
	).resolves.toStrictEqual({
		fullLine: new Set([1]),
		trailing: new Map(),
	});
	await expect(
		findComments(inputInPipeline.join('\n'))
	).resolves.toStrictEqual({
		fullLine: new Set([2]),
		trailing: new Map(),
	});
});

test('finds comments that follow code', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const input = 'foo # bar';
	const inputAfterQuotedHash = 'foo "bar #baz" # qux';
	/* oxlint-disable-next-line eslint/no-template-curly-in-string */
	const inputAfterParameterHashes = 'foo ${#bar} $# # baz';
	const inputWithHashInComment = 'foo # bar # baz';

	await expect(findComments(input)).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 4]]),
	});
	await expect(findComments(inputAfterQuotedHash)).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 15]]),
	});
	await expect(
		findComments(inputAfterParameterHashes)
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 15]]),
	});
	await expect(findComments(inputWithHashInComment)).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[0, 4]]),
	});
});

test('excludes shebangs, heredocs, and strings', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const inputWithShebang = '#!/bin/sh';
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

	await expect(findComments(inputWithShebang)).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithHeredoc.join('\n'))
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithContinuedHeredocLine.join('\n'))
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithSingleQuotedString.join('\n'))
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
	await expect(
		findComments(inputWithDoubleQuotedString.join('\n'))
	).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
});

test('excludes string lines that end before a trailing comment', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const input = ["foo='", "# bar' # baz"];

	await expect(findComments(input.join('\n'))).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map([[1, 7]]),
	});
});

test('finds comments beside strings that resemble markers', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const input = ['# foo', 'bar=prettier_plugin_shell_mark_0_'];

	await expect(findComments(input.join('\n'))).resolves.toStrictEqual({
		fullLine: new Set([0]),
		trailing: new Map(),
	});
});

test('ignores hashes followed by a digit in a string', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const input = ["foo='", "#2 bar'"];

	await expect(findComments(input.join('\n'))).resolves.toStrictEqual({
		fullLine: new Set(),
		trailing: new Map(),
	});
});

test('respects `variant`', async () => {
	const findComments = createCommentFinder(BATS_VARIANT);
	const input = ['@test "foo" {', '  # bar', '  run baz', '}'];

	await expect(findComments(input.join('\n'))).resolves.toStrictEqual({
		fullLine: new Set([1]),
		trailing: new Map(),
	});
});

test('finds comments outside heredocs with a hash-prefixed delimiter', async () => {
	const findComments = createCommentFinder(BASH_VARIANT);
	const input = ['# foo', 'bar() {', "  cat << '#EOF'", 'baz', '#EOF', '}'];

	await expect(findComments(input.join('\n'))).resolves.toStrictEqual({
		fullLine: new Set([0]),
		trailing: new Map(),
	});
});
