import { format } from 'prettier';
import { expect, test } from 'vite-plus/test';
import prioritizeKeys from './index.ts';

const TEST_JSON = `{
	"foo": "bar",
	"__proto__": "baz",
	"0": "qux",
	"1": "quux",
	"2": "corge"
}
`;

async function sortJSON(jsonSortOrder: string, input = TEST_JSON) {
	return format(input, {
		parser: 'json',
		plugins: [import.meta.resolve('prettier-plugin-sort-json')],
		jsonSortOrder,
	});
}

test('returns a `jsonSortOrder` value that follows the spec', () => {
	expect(prioritizeKeys()).toBe(
		JSON.stringify({
			'/.*/': 'lexical',
		})
	);

	expect(prioritizeKeys('*')).toBe(prioritizeKeys());

	expect(prioritizeKeys('*', '*')).toBe(prioritizeKeys());

	expect(prioritizeKeys('foo')).toBe(
		JSON.stringify({
			'foo': null,
			'/^(?!(?:\\x66oo)$)/': 'lexical',
		})
	);

	expect(prioritizeKeys('foo', 'foo')).toBe(prioritizeKeys('foo'));

	expect(prioritizeKeys('foo.bar')).toBe(
		JSON.stringify({
			'foo.bar': null,
			'/^(?!(?:\\x66oo\\.bar)$)/': 'lexical',
		})
	);

	expect(prioritizeKeys('foo', 'bar', 'baz')).toBe(
		JSON.stringify({
			'foo': null,
			'bar': null,
			'baz': null,
			'/^(?!(?:\\x66oo|\\x62ar|\\x62az)$)/': 'lexical',
		})
	);

	expect(prioritizeKeys('foo', 'bar', 'baz', '*')).toBe(
		prioritizeKeys('foo', 'bar', 'baz')
	);

	expect(prioritizeKeys('foo', '*', 'bar', 'baz')).toBe(
		JSON.stringify({
			'foo': null,
			'/^(?!(?:\\x66oo|\\x62ar|\\x62az)$)/': 'lexical',
			'bar': null,
			'baz': null,
		})
	);

	expect(prioritizeKeys('foo', 'bar', '*', 'baz')).toBe(
		JSON.stringify({
			'foo': null,
			'bar': null,
			'/^(?!(?:\\x66oo|\\x62ar|\\x62az)$)/': 'lexical',
			'baz': null,
		})
	);
});

test('keeps the requested order for `__proto__`', async () => {
	const output = await sortJSON(prioritizeKeys('__proto__', 'foo'));

	expect(output).toMatchSnapshot();
});

test('keeps the requested order for integer-like keys', async () => {
	const output = await sortJSON(prioritizeKeys('2', '0', '*', '1'));

	expect(output).toMatchSnapshot();
});

test('treats keys that look like regular expressions as literal keys', async () => {
	const input = '{"foobar": 1, "/[/": 2, "bar": 3, "/foo/": 4}';
	const output = await sortJSON(prioritizeKeys('/foo/', '*', '/[/'), input);

	expect(output).toBe('{ "/foo/": 4, "bar": 3, "foobar": 1, "/[/": 2 }\n');
});

test('sorts unlisted keys containing line breaks at the wildcard', async () => {
	const input = '{"baz": 1, "bar\\nbaz": 2, "foo": 3}';
	const output = await sortJSON(prioritizeKeys('foo', '*', 'baz'), input);

	expect(output).toBe('{ "foo": 3, "bar\\nbaz": 2, "baz": 1 }\n');
});

test('keeps an empty key after the wildcard', async () => {
	const output = await sortJSON(prioritizeKeys('*', ''), '{"": 1, "foo": 2}');

	expect(output).toBe('{ "foo": 2, "": 1 }\n');
});
