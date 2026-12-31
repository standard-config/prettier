import { expect, test } from 'vite-plus/test';
import { BASH_VARIANT } from '../constants/index.ts';
import createCommentFinder from '../find-comments/index.ts';
import preservePrefixedComments from './index.ts';

const findComments = createCommentFinder(BASH_VARIANT);

test('keeps the source when a printer loses or changes a protected comment', async () => {
	const input = '## foo\necho bar\n';

	await expect(
		preservePrefixedComments(input, 'echo bar\n', findComments)
	).resolves.toBe(input);
	await expect(
		preservePrefixedComments(input, '## baz\necho bar\n', findComments)
	).resolves.toBe(input);
});

test('keeps the source when a protected comment has no safe printed position', async () => {
	const fullLine = '## foo\necho bar\n';
	const trailing = 'echo bar ## foo\n';
	const continued = 'echo bar && ## foo\necho baz\n';
	const differentOperator = 'echo bar \\\n  ||\n  ## foo\n  echo baz\n';

	await expect(
		preservePrefixedComments(fullLine, trailing, findComments)
	).resolves.toBe(fullLine);
	await expect(
		preservePrefixedComments(trailing, fullLine, findComments)
	).resolves.toBe(trailing);
	await expect(
		preservePrefixedComments(continued, differentOperator, findComments)
	).resolves.toBe(continued);
});
