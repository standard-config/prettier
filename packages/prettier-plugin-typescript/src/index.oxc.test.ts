import type { Options, Parser, Plugin } from 'prettier';
import type { ParserName } from './types/index.ts';
import { format, formatWithCursor } from 'prettier';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import { parsers as typescriptParsers } from 'prettier/plugins/typescript';
import { describe, expect, test } from 'vite-plus/test';
import createOxcParser from './create-oxc-parser/index.ts';
import * as pluginTypeScript from './index.ts';
import {
	CURSOR_INPUTS,
	JAVASCRIPT_CASES,
	OPTION_SETS,
	TYPESCRIPT_CASES,
	TYPESCRIPT_PATH_CASES,
} from './oxc-parity-cases/index.ts';
import {
	BUILT_IN_PARSER_NAMES,
	formatEach,
	OXC_PARSER_NAMES,
	PARSERS,
	TEST_JAVASCRIPT,
} from './test-utilities/index.ts';

// Each unwrapped parser supplies the expected syntax errors for its wrapper.
const UNWRAPPED_PARSERS: Record<ParserName, Parser> = {
	'babel': babelParsers.babel,
	'oxc': createOxcParser('js'),
	'oxc-ts': createOxcParser('ts'),
	'typescript': typescriptParsers.typescript,
};

const JAVASCRIPT_CASE_ROWS = Object.entries(JAVASCRIPT_CASES).flatMap(
	([group, inputs]) => inputs.map((input) => ({ group, input }))
);

const OXC_CASES: Record<string, Array<{ group: string; input: string }>> = {
	'oxc': JAVASCRIPT_CASE_ROWS,
	'oxc-ts': [
		...JAVASCRIPT_CASE_ROWS,
		...Object.entries(TYPESCRIPT_CASES).flatMap(([group, inputs]) =>
			inputs.map((input) => ({ group, input }))
		),
	],
};

function describeError(error: unknown): unknown {
	const { codeFrame, loc, message } = error as SyntaxError & {
		codeFrame: unknown;
		loc: unknown;
	};

	return { codeFrame, loc, message };
}

function getErrorStart(error: unknown): unknown {
	return (error as SyntaxError & { loc: { start: unknown } }).loc.start;
}

async function getFormatErrors(
	inputs: string[],
	options: Options
): Promise<unknown[]> {
	return Promise.all(
		inputs.map(async (input) => {
			try {
				await format(input, options);
			} catch (error) {
				return error;
			}

			return undefined;
		})
	);
}

describe.each(PARSERS)('%s', (_, parser) => {
	if (OXC_PARSER_NAMES.includes(parser)) {
		test.each([
			[
				'checkIgnorePragma',
				'with `@noformat`',
				'/** @noformat */\nfoo( )',
			],
			['requirePragma', 'without a pragma', 'foo( )'],
		] as const)(
			'respects `%s` by skipping formatting %s',
			async (option, _, input) => {
				const options = {
					[option]: true,
					parser,
					plugins: [pluginTypeScript],
					printWidth: 12,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				await expect(format(input, options)).resolves.toBe(input);
				await expect(format(input, referenceOptions)).resolves.toBe(
					input
				);
			}
		);

		test('respects `cursorOffset` at every offset like the built-in parser', async () => {
			const inputs = CURSOR_INPUTS[parser as keyof typeof CURSOR_INPUTS];

			const formatEachOffset = async (options: Options) =>
				Promise.all(
					inputs.flatMap((input) =>
						Array.from(
							{ length: input.length + 1 },
							async (_, cursorOffset) => {
								const result = await formatWithCursor(input, {
									...options,
									cursorOffset,
									plugins: [pluginTypeScript],
									printWidth: 20,
								});

								return [result.formatted, result.cursorOffset];
							}
						)
					)
				);

			await expect(formatEachOffset({ parser })).resolves.toStrictEqual(
				await formatEachOffset({
					parser: BUILT_IN_PARSER_NAMES[parser],
				})
			);
		});

		test.each([
			['insertPragma', 'without a docblock', '// foo bar baz\nqux( )'],
			['insertPragma', 'with a docblock', '/**\n * @foo\n */\nbar( )'],
			[
				'requirePragma',
				'with `@format`',
				'/** @format */\n// foo bar baz\nqux( )',
			],
		] as const)(
			'respects `%s` %s on both passes, like the built-in parser',
			async (option, _, input) => {
				const options = {
					[option]: true,
					parser,
					plugins: [pluginTypeScript],
					printWidth: 12,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);
				const expectedOutput = await format(input, referenceOptions);

				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(
					format(expectedOutput, referenceOptions)
				).resolves.toBe(output);
			}
		);

		test('respects `rangeStart` and `rangeEnd` like the built-in parser', async () => {
			const ranges = [
				[0, 60],
				[150, 400],
				[400, TEST_JAVASCRIPT.length],
			];

			const formatEachRange = async (options: Options) =>
				Promise.all(
					ranges.map(async ([rangeStart, rangeEnd]) =>
						format(TEST_JAVASCRIPT, {
							...options,
							plugins: [pluginTypeScript],
							rangeEnd,
							rangeStart,
						})
					)
				);

			await expect(formatEachRange({ parser })).resolves.toStrictEqual(
				await formatEachRange({ parser: BUILT_IN_PARSER_NAMES[parser] })
			);
		});

		test.each(OXC_CASES[parser]!)(
			'formats `$group` cases like the built-in parser',
			async ({ input }) => {
				const inputs = Object.fromEntries(
					Object.keys(OPTION_SETS).map((optionSet) => [
						optionSet,
						input,
					])
				);
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const outputs = await formatEach(inputs, options);
				const referenceOutputs = await formatEach(
					inputs,
					referenceOptions
				);

				expect(outputs).toStrictEqual(referenceOutputs);

				// After the first pass moves a trailing comment, the second
				// pass can expand the preceding JSDoc.
				await expect(
					formatEach(outputs, options)
				).resolves.toStrictEqual(
					await formatEach(referenceOutputs, referenceOptions)
				);
			}
		);
	}

	if (parser === 'oxc-ts') {
		test.each(TYPESCRIPT_PATH_CASES)(
			'formats code at `$filepath` like the built-in parser',
			async ({ filepath, input }) => {
				const inputs = Object.fromEntries(
					Object.keys(OPTION_SETS).map((optionSet) => [
						optionSet,
						input,
					])
				);
				const options = {
					filepath,
					parser,
					plugins: [pluginTypeScript],
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const outputs = await formatEach(inputs, options);
				const referenceOutputs = await formatEach(
					inputs,
					referenceOptions
				);

				expect(outputs).toStrictEqual(referenceOutputs);

				// Check that the file path cases also match on the second pass.
				await expect(
					formatEach(outputs, options)
				).resolves.toStrictEqual(
					await formatEach(referenceOutputs, referenceOptions)
				);
			}
		);
	}

	test('preserves syntax error messages, locations, and code frames', async () => {
		const inputs = [
			'#!/usr/bin/env node\nconst foo = ;\n',
			'#!/usr/bin/env node\r\nconst foo = ;\r\n',
			'#!/usr/bin/env node\n// bar baz qux quux corge grault garply waldo fred plugh xyzzy thud foo bar\nconst foo = ;\n',
			'#!/usr/bin/env node\nfoo(); // bar baz qux quux corge grault garply waldo fred plugh xyzzy\nconst foo = ;\n',
			'#!/usr/bin/env node\n#!bar\nfoo();\n',
			'#!/usr/bin/env node\nfoo(',
		];
		const unwrappedPlugin: Plugin = {
			parsers: { [parser]: UNWRAPPED_PARSERS[parser] },
		};

		const errors = await getFormatErrors(inputs, {
			parser,
			plugins: [pluginTypeScript],
		});
		const expectedErrors = await getFormatErrors(inputs, {
			parser,
			plugins: [unwrappedPlugin],
		});

		expect([...errors, ...expectedErrors]).toStrictEqual(
			[...inputs, ...inputs].map(() => expect.any(SyntaxError))
		);
		expect(errors.map(describeError)).toStrictEqual(
			expectedErrors.map(describeError)
		);
	});

	test('preserves syntax errors from a prior plugin’s preprocessed source', async () => {
		const inputs = [
			'const foo = ;\n',
			'#!/usr/bin/env node\nconst foo = ;\n',
		];
		const priorPlugin: Plugin = {
			parsers: {
				[parser]: {
					...UNWRAPPED_PARSERS[parser],
					preprocess: (text) => text.replace('foo', 'bar\n'),
				},
			},
		};

		const errors = await getFormatErrors(inputs, {
			parser,
			plugins: [priorPlugin, pluginTypeScript],
		});
		const expectedErrors = await getFormatErrors(inputs, {
			parser,
			plugins: [priorPlugin],
		});

		expect([...errors, ...expectedErrors]).toStrictEqual(
			[...inputs, ...inputs].map(() => expect.any(SyntaxError))
		);
		expect(errors.map(describeError)).toStrictEqual(
			expectedErrors.map(describeError)
		);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('reports syntax errors where the built-in parser does', async () => {
			const inputs = [
				'const foo = ;',
				'// bar baz qux\nfoo(',
				'foo;\nbar = (; // baz',
				'foo();\u2028const bar = ;',
				'/* foo\u2029bar */ const baz = ;',
			];

			const errors = await getFormatErrors(inputs, {
				parser,
				plugins: [pluginTypeScript],
			});
			const referenceErrors = await getFormatErrors(inputs, {
				parser: BUILT_IN_PARSER_NAMES[parser],
				plugins: [pluginTypeScript],
			});

			expect([...errors, ...referenceErrors]).toStrictEqual(
				[...inputs, ...inputs].map(() => expect.any(SyntaxError))
			);
			expect(errors.map(getErrorStart)).toStrictEqual(
				referenceErrors.map(getErrorStart)
			);
		});

		test('reports Oxc syntax errors', async () => {
			const errors = await getFormatErrors(
				['// foo bar\nbaz(', '// foo bar\n"baz'],
				{ parser, plugins: [pluginTypeScript] }
			);

			expect(errors).toStrictEqual([
				expect.any(SyntaxError),
				expect.any(SyntaxError),
			]);

			// Compare headlines because code frames can contain ANSI escapes.
			expect(
				errors.map(
					(error) => (error as SyntaxError).message.split('\n')[0]
				)
			).toStrictEqual([
				'Expected `)` but found `EOF` (2:5)',
				'Unterminated string (2:1)',
			]);
		});
	}
});

test.each([
	{
		input: '// foo\n/* @flow */\nfoo = { bar: 1, "1": 2 };\n',
		kind: 'a leading Flow pragma',
	},
	{
		input: '#!/usr/bin/env node\n// @noflow\nconst foo /*: number */=1;\n',
		kind: 'a noflow pragma after a shebang',
	},
	{
		filepath: 'foo.js.flow',
		input: 'const foo /*: number */=1;\n',
		kind: 'a Flow filename',
	},
	{
		input: 'const foo = "@flow";\nfoo = { bar: 1, "1": 2 };\n',
		kind: 'a literal Flow mention',
	},
	{
		input: '// @flow\n',
		kind: 'a file containing only a Flow pragma',
	},
])('matches Babel for $kind', async ({ filepath, input }) => {
	const options = {
		filepath,
		parser: 'oxc',
		plugins: [pluginTypeScript],
		quoteProps: 'consistent' as const,
	};
	const referenceOptions = { ...options, parser: 'babel' };

	const expectedOutput = await format(input, referenceOptions);
	const output = await format(input, options);

	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(
		await format(expectedOutput, referenceOptions)
	);
});

test.each(
	[
		{
			context: 'in a class method’s parameter list',
			input: 'class Foo {\n  foo( // Comment\n    bar\n  ) {}\n}\n',
		},
		{
			context: 'in an object method’s parameter list',
			input: 'const foo = {\n  bar( // Comment\n    baz\n  ) {}\n};\n',
		},
		{
			context: 'before a getter’s parameter list',
			input: 'const foo = {\n  get bar\n  // Comment\n  () {}\n};\n',
		},
		{
			context: 'before a setter’s parameter list',
			input: 'const foo = {\n  set bar\n  // Comment\n  (value) {}\n};\n',
		},
		{
			context:
				'before a function body with a directive and a return statement',
			input: 'function foo() // Comment\n{\n  "use strict";\n  return 1;\n}\n',
		},
		{
			context: 'before a function body with only a directive',
			input: 'function foo() // Comment\n{\n  "use strict";\n}\n',
		},
	].flatMap((example) =>
		(['all', 'none'] as const).map((tsCommentWrap) => ({
			...example,
			tsCommentWrap,
		}))
	)
)(
	'matches Babel with `$tsCommentWrap` wrapping when a comment starts $context',
	async ({ input, tsCommentWrap }) => {
		const options = {
			parser: 'oxc',
			plugins: [pluginTypeScript],
			tsCommentWrap,
		};
		const referenceOptions = { ...options, parser: 'babel' };

		const expectedOutput = await format(input, referenceOptions);
		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(
			await format(expectedOutput, referenceOptions)
		);
	}
);

test.each(
	[
		{
			context: 'an object property',
			input: 'const foo = { bar :\n// Comment\n(baz?.qux) , quux : 3 };',
			output: 'const foo = {\n  bar:\n    // Comment\n    baz?.qux,\n  quux: 3,\n};\n',
		},
		{
			context: 'unary negation',
			input: 'const foo = !/* Comment */ bar?.baz;\n',
			output: 'const foo = !(/* Comment */ bar?.baz);\n',
		},
		{
			context: 'a for-in loop',
			input: 'for (const foo in // Comment\nbar?.baz) {}\n',
			output: 'for (const foo in // Comment\nbar?.baz) {\n}\n',
		},
		{
			context: 'a constructor call',
			input: 'const foo = new /* Comment */ (bar?.baz)(qux);\n',
			output: 'const foo = new /* Comment */ (bar?.baz)(qux);\n',
		},
		{
			context: 'optional calls and grouping',
			input:
				'const foo=baz.qux?.( /* Comment */ quux?.[0] ).corge;\n' +
				'const bar=(baz?.qux)(quux).corge?.grault;\n',
			output:
				'const foo = baz.qux?.(/* Comment */ quux?.[0]).corge;\n' +
				'const bar = (baz?.qux)(quux).corge?.grault;\n',
		},
		{
			context: 'logical OR',
			input: 'const foo = baz?.qux // Comment\n|| bar;\n',
			output: 'const foo =\n  baz?.qux || // Comment\n  bar;\n',
		},
		{
			context: 'nullish coalescing',
			input: 'const foo = baz?.qux // Comment\n?? bar;\n',
			output: 'const foo =\n  baz?.qux ?? // Comment\n  bar;\n',
		},
		{
			context: 'addition',
			input: 'const foo = baz?.qux.quux(corge)?.[grault] // Comment\n+ bar;\n',
			output: 'const foo =\n  baz?.qux.quux(corge)?.[grault] + // Comment\n  bar;\n',
		},
		{
			context: 'a doubly grouped chain',
			input: 'const foo = ((baz?.qux)) // Comment\n|| bar;\n',
			output: 'const foo =\n  baz?.qux || // Comment\n  bar;\n',
		},
		{
			context: 'a comment inside a group',
			input: 'const foo = (baz?.qux // Comment\n) || bar;\n',
			output: 'const foo =\n  baz?.qux || // Comment\n  bar;\n',
		},
		{
			context: 'a namespace export',
			input: 'export /* Comment */ * as foo from "bar";\n',
			output: 'export /* Comment */ * as foo from "bar";\n',
		},
	].flatMap((example) =>
		(['all', 'none'] as const).map((tsCommentWrap) => ({
			...example,
			tsCommentWrap,
		}))
	)
)(
	'matches paired parsers’ comment placement around $context with `$tsCommentWrap`',
	async ({ input, output: expectedOutput, tsCommentWrap }) => {
		const options = { plugins: [pluginTypeScript], tsCommentWrap };

		const babelOptions = { ...options, parser: 'babel' };
		const oxcOptions = { ...options, parser: 'oxc' };
		const babelOutput = await format(input, babelOptions);
		const oxcOutput = await format(input, oxcOptions);

		expect(babelOutput).toBe(expectedOutput);
		expect(oxcOutput).toBe(babelOutput);

		const babelSecondPass = await format(babelOutput, babelOptions);

		expect(babelSecondPass).toBe(babelOutput);
		await expect(format(oxcOutput, oxcOptions)).resolves.toBe(
			babelSecondPass
		);

		const tsOptions = { ...options, parser: 'typescript' };
		const oxcTsOptions = { ...options, parser: 'oxc-ts' };
		const tsOutput = await format(input, tsOptions);
		const oxcTsOutput = await format(input, oxcTsOptions);

		expect(oxcTsOutput).toBe(tsOutput);
		await expect(format(oxcTsOutput, oxcTsOptions)).resolves.toBe(
			await format(tsOutput, tsOptions)
		);
	}
);
