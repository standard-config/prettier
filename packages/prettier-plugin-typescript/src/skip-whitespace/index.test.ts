import { expect, test } from 'vite-plus/test';
import { skipWhitespaceBackward, skipWhitespaceForward } from './index.ts';

test('skips a run of mixed whitespace in either direction', () => {
	const input = 'foo \t\n\u00A0bar';

	expect(skipWhitespaceBackward(input, 7)).toBe(3);
	expect(skipWhitespaceForward(input, 3)).toBe(7);
});

test('keeps the offset when there’s no whitespace to skip', () => {
	const input = 'foo bar';

	expect(skipWhitespaceBackward(input, 3)).toBe(3);
	expect(skipWhitespaceForward(input, 4)).toBe(4);
});

test('stops at either end of whitespace-only input', () => {
	const input = ' \t\n';

	expect(skipWhitespaceBackward(input, input.length)).toBe(0);
	expect(skipWhitespaceForward(input, 0)).toBe(input.length);
	expect(skipWhitespaceBackward(input, 0)).toBe(0);
	expect(skipWhitespaceForward(input, input.length)).toBe(input.length);
});
