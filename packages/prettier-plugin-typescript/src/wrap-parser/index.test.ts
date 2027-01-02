import type { Parser, ParserOptions } from 'prettier';
import { runInNewContext } from 'node:vm';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import { printers as estreePrinters } from 'prettier/plugins/estree';
import { assert, expect, test, vi } from 'vite-plus/test';
import wrapParser from './index.ts';

const TEST_JAVASCRIPT = '#!/usr/bin/env node\nfoo(  bar  )';

function createOptions(
	text: string,
	options: Partial<ParserOptions> = {}
): ParserOptions {
	return {
		cursorOffset: -1,
		parser: 'babel',
		plugins: [],
		rangeEnd: text.length,
		rangeStart: 0,
		...options,
	} as unknown as ParserOptions;
}

async function preprocess(
	text: string,
	options: ParserOptions = createOptions(text)
): Promise<string> {
	const parser: Parser = wrapParser('babel', babelParsers.babel);
	const output = await parser.preprocess!(text, options);
	return output;
}

test('adds an empty line after a shebang', async () => {
	await expect(preprocess(TEST_JAVASCRIPT)).resolves.toBe(
		'#!/usr/bin/env node\n\nfoo(  bar  )'
	);
});

test('keeps the syntax error message and location after separating a shebang', async () => {
	const input = '#!/usr/bin/env node\nconst foo = ;\n';
	const parser = wrapParser('babel', babelParsers.babel);
	const options = createOptions(input);
	let result: unknown;
	let expectedResult: unknown;

	const text = await parser.preprocess!(input, options);

	try {
		await parser.parse(`${text}\n\n`, options);
	} catch (error) {
		result = error;
	}

	try {
		await babelParsers.babel.parse(input, options);
	} catch (error) {
		expectedResult = error;
	}

	expect(text).not.toBe(input);
	expect(result).toBeInstanceOf(SyntaxError);
	expect(expectedResult).toBeInstanceOf(SyntaxError);
	expect(result).toHaveProperty(
		'loc',
		(expectedResult as SyntaxError & { loc: unknown }).loc
	);
	expect((result as SyntaxError).message).toBe(
		(expectedResult as SyntaxError).message
	);
});

test.each(['parse', 'preprocess'] as const)(
	'reads the prior `%s` hook for each call with the same options',
	async (hook) => {
		const parser = wrapParser('babel', babelParsers.babel);
		const readHook = vi
			.fn<() => () => string>(() => () => 'bar')
			.mockReturnValueOnce(() => 'foo');
		const prior = { ...babelParsers.babel };
		Object.defineProperty(prior, hook, { get: readHook });
		const options = createOptions('foo', {
			plugins: [{ parsers: { babel: prior } }],
		});

		await expect(parser[hook]!('foo', options)).resolves.toBe('foo');
		await expect(parser[hook]!('foo', options)).resolves.toBe('bar');
		expect(readHook).toHaveBeenCalledTimes(2);
	}
);

test('retries with the base parser when the prior `parse` getter returns `undefined`', async () => {
	const input = '#!/usr/bin/env node\nfoo(';
	const parser = wrapParser('babel', babelParsers.babel);
	const readParse = vi.fn(() => undefined);
	const prior = { ...babelParsers.babel };
	Object.defineProperty(prior, 'parse', { get: readParse });
	const options = createOptions(input, {
		plugins: [{ parsers: { babel: prior } }],
	});
	let result: unknown;

	const text = await parser.preprocess!(input, options);

	try {
		await parser.parse(text, options);
	} catch (error) {
		result = error;
	}

	expect(result).toBeInstanceOf(SyntaxError);
	expect(result).toHaveProperty('loc.start.line', 2);
	expect(readParse).toHaveBeenCalledTimes(1);
});

test('propagates a prior `parse` getter’s error without retrying', async () => {
	const parser = wrapParser('babel', babelParsers.babel);
	const error = new Error();
	const readParse = vi.fn(() => {
		throw error;
	});
	const prior = { ...babelParsers.babel };
	Object.defineProperty(prior, 'parse', { get: readParse });
	const options = createOptions(TEST_JAVASCRIPT, {
		plugins: [{ parsers: { babel: prior } }],
	});
	const text = await parser.preprocess!(TEST_JAVASCRIPT, options);

	await expect(parser.parse(text, options)).rejects.toBe(error);
	expect(readParse).toHaveBeenCalledTimes(1);
});

test('retries with the same `parse` hook and updated location functions', async () => {
	const parser = wrapParser('babel', babelParsers.babel);
	const originalError = new SyntaxError();
	const locStart: Parser['locStart'] = () => 0;
	const updatedStart: Parser['locStart'] = () => 1;
	const updatedEnd: Parser['locEnd'] = () => 2;
	const selected = { parsers: { babel: parser } };
	const attempts: unknown[] = [];
	const parse = vi.fn(function (
		this: Parser,
		text: string,
		settings: ParserOptions
	) {
		attempts.push([
			settings.locStart,
			settings.locEnd,
			settings.plugins.includes(selected),
		]);

		if (text === TEST_JAVASCRIPT) {
			throw originalError;
		}

		this.locStart = updatedStart;
		this.locEnd = updatedEnd;
		throw new SyntaxError();
	});
	const readParse = vi.fn(() => parse);
	const options = createOptions(TEST_JAVASCRIPT, {
		locEnd: parser.locEnd,
		locStart: parser.locStart,
		plugins: [
			{ parsers: babelParsers },
			{
				parsers: {
					babel: {
						...babelParsers.babel,
						locStart,
						get parse() {
							return readParse();
						},
					},
				},
			},
			selected,
		],
	});

	const text = await parser.preprocess!(TEST_JAVASCRIPT, options);

	await expect(parser.parse(text, options)).rejects.toBe(originalError);
	expect(readParse).toHaveBeenCalledTimes(1);
	expect(attempts).toStrictEqual([
		[locStart, babelParsers.babel.locEnd, false],
		[updatedStart, updatedEnd, false],
	]);
	expect(parse.mock.calls.map(([source]) => source)).toStrictEqual([
		'#!/usr/bin/env node\n\nfoo(  bar  )',
		TEST_JAVASCRIPT,
	]);
});

test.each([
	{
		kind: 'a multi-line error',
		error: new SyntaxError('Unexpected token\nExpected an identifier'),
		suffix: ':\n\nUnexpected token\nExpected an identifier',
	},
	{
		kind: 'an error from another realm',
		error: runInNewContext(
			"new SyntaxError('Unexpected token')"
		) as unknown,
		suffix: ':\n\nUnexpected token',
	},
	{
		kind: 'a string',
		error: 'Unexpected token',
		suffix: ':\n\nUnexpected token',
	},
	{ kind: 'an error with no message', error: new Error(), suffix: '' },
	{ kind: '`null`', error: null, suffix: '' },
])(
	'reports a parse failure in the edited code when the parser throws $kind',
	async ({ error, suffix }) => {
		const parser = wrapParser('babel', {
			...babelParsers.babel,
			parse(text) {
				if (text !== TEST_JAVASCRIPT) {
					throw error;
				}

				return {};
			},
		});
		const options = createOptions(TEST_JAVASCRIPT);
		let result: unknown;

		const text = await parser.preprocess!(TEST_JAVASCRIPT, options);

		try {
			await parser.parse(text, options);
		} catch (caughtError) {
			result = caughtError;
		}

		assert.instanceOf(result, Error);

		expect(result).not.toHaveProperty('loc');
		expect(result.cause).toBe(error);
		expect(result.message).toBe(
			`[standard-config] Failed to parse the edited code with \`babel\`. The parser accepted the code before Standard Config changed it${suffix}`
		);
	}
);

test('moves the cursor past an added line', async () => {
	const input = '#!/usr/bin/env node\nfoo(|  bar  )';
	const text = input.replace('|', '');
	const options = createOptions(text, { cursorOffset: input.indexOf('|') });

	const output = await preprocess(text, options);

	expect(output.slice(options.cursorOffset as number)).toBe('  bar  )');
});

test('keeps the cursor before an added line in place', async () => {
	const input = '#!|/usr/bin/env node\nfoo(  bar  )';
	const text = input.replace('|', '');
	const options = createOptions(text, { cursorOffset: input.indexOf('|') });

	await preprocess(text, options);

	expect(options.cursorOffset).toBe(input.indexOf('|'));
});

test('leaves a range that starts after the beginning to Prettier', async () => {
	await expect(
		preprocess(
			TEST_JAVASCRIPT,
			createOptions(TEST_JAVASCRIPT, { rangeStart: 1 })
		)
	).resolves.toBe(TEST_JAVASCRIPT);
});

test('leaves a range that ends before the end to Prettier', async () => {
	await expect(
		preprocess(
			TEST_JAVASCRIPT,
			createOptions(TEST_JAVASCRIPT, { rangeEnd: 4 })
		)
	).resolves.toBe(TEST_JAVASCRIPT);
});

test('leaves the selected range Prettier parses again to Prettier', async () => {
	await expect(
		preprocess(
			TEST_JAVASCRIPT,
			createOptions(TEST_JAVASCRIPT, {
				originalText: `${TEST_JAVASCRIPT}\nbaz();\n`,
				rangeEnd: Number.POSITIVE_INFINITY,
			})
		)
	).resolves.toBe(TEST_JAVASCRIPT);
});

test('adds an empty line after a shebang in code embedded in another language', async () => {
	await expect(
		preprocess(
			TEST_JAVASCRIPT,
			createOptions(TEST_JAVASCRIPT, {
				originalText: TEST_JAVASCRIPT,
				rangeEnd: Number.POSITIVE_INFINITY,
			})
		)
	).resolves.toBe('#!/usr/bin/env node\n\nfoo(  bar  )');
});

test('adds an empty line after a shebang when Prettier inserted a pragma', async () => {
	const text = estreePrinters.estree.insertPragma!(TEST_JAVASCRIPT);

	await expect(
		preprocess(
			text,
			createOptions(TEST_JAVASCRIPT, {
				insertPragma: true,
				printer: estreePrinters.estree,
			})
		)
	).resolves.toBe('#!/usr/bin/env node\n\n/** @format */\n\nfoo(  bar  )');
});

test('leaves a range that ends before the end to Prettier when inserting pragmas', async () => {
	const input = '#!/usr/bin/env node\n/** @format */\nfoo(  bar  )\n';

	await expect(
		preprocess(
			input,
			createOptions(input, {
				insertPragma: true,
				printer: estreePrinters.estree,
				rangeEnd: 30,
			})
		)
	).resolves.toBe(input);
});

test('leaves a partial range to Prettier when pragma insertion is disabled', async () => {
	const text = estreePrinters.estree.insertPragma!(TEST_JAVASCRIPT);

	await expect(
		preprocess(
			text,
			createOptions(TEST_JAVASCRIPT, {
				insertPragma: false,
				printer: estreePrinters.estree,
			})
		)
	).resolves.toBe(text);
});

test('leaves a range that ends before the end to Prettier when requiring pragmas', async () => {
	const text = estreePrinters.estree.insertPragma!(TEST_JAVASCRIPT);

	await expect(
		preprocess(
			text,
			createOptions(TEST_JAVASCRIPT, {
				insertPragma: true,
				printer: estreePrinters.estree,
				requirePragma: true,
			})
		)
	).resolves.toBe(text);
});

test('leaves a range that ends before the end to Prettier without a pragma printer', async () => {
	const text = estreePrinters.estree.insertPragma!(TEST_JAVASCRIPT);

	await expect(
		preprocess(
			text,
			createOptions(TEST_JAVASCRIPT, {
				insertPragma: true,
				printer: { print: () => '' },
			})
		)
	).resolves.toBe(text);
});
