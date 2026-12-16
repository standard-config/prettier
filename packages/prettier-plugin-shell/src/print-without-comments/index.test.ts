import { expect, test } from 'vite-plus/test';
import { BASH_VARIANT } from '../constants/index.ts';
import printWithoutComments from './index.ts';

const OPTIONS = { filepath: 'foo.sh', variant: BASH_VARIANT };

test('prints code without its comments', async () => {
	await expect(
		printWithoutComments('# foo\nbar   baz # qux\n', OPTIONS)
	).resolves.toBe('bar baz\n');
});

test('returns `undefined` for code that can’t be parsed', async () => {
	await expect(
		printWithoutComments('foo (', OPTIONS)
	).resolves.toBeUndefined();
});

test('prints nothing for text that holds only whitespace', async () => {
	await expect(printWithoutComments('\n\n', OPTIONS)).resolves.toBe('');
});
