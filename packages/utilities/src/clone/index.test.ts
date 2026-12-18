import { expect, test } from 'vite-plus/test';
import clone from './index.ts';

test('clones the input object', () => {
	const input = {};
	const result = clone(input);

	expect(result).toStrictEqual({});
	expect(result).not.toBe(input);
});

test('maintains circular references', () => {
	const input: Record<string, unknown> = { foo: 1 };

	input.bar = input;

	const result = clone(input);

	expect(result).toStrictEqual({ foo: 1, bar: result });
	expect(result).not.toBe(input);
});

test('returns the original object when it contains a function', () => {
	const input = { foo: () => 'bar' };

	expect(clone(input)).toBe(input);
});
