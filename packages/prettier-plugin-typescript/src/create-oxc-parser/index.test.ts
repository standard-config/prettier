import type { Options, Parser, Plugin } from 'prettier';
import type { OxcLanguage } from '../types/index.d.ts';
import { visitorKeys } from 'oxc-parser';
import { format, formatWithCursor } from 'prettier';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import { describe, expect, expectTypeOf, test } from 'vite-plus/test';
import {
	CURSOR_INPUTS,
	JAVASCRIPT_CASES,
	JAVASCRIPT_SAMPLE,
	OPTION_SETS,
	TYPESCRIPT_CASES,
	TYPESCRIPT_PATH_CASES,
} from '../oxc-parity-cases/index.ts';
import parseOxc from '../parse-oxc/index.ts';
import createOxcParser from './index.ts';

const PARSERS = [
	['JavaScript', 'oxc', 'babel'],
	['TypeScript', 'oxc-ts', 'typescript'],
] as const;

const PLUGIN: Plugin = {
	parsers: {
		'oxc': createOxcParser('js'),
		'oxc-ts': createOxcParser('ts'),
	},
};

// Record why the parity cases cannot produce each of these Oxc node types.
const SKIPPED_NODE_TYPES: Record<string, string> = {
	V8IntrinsicExpression:
		'`oxc-parser` doesn’t expose the option that parses V8 intrinsics such as `%DebugPrint(a)`',
};

async function formatEach(
	inputs: Record<string, string>,
	options: Options
): Promise<Record<string, string>> {
	const entries = await Promise.all(
		Object.entries(inputs).map(async ([optionSet, input]) => [
			optionSet,
			await format(input, { ...OPTION_SETS[optionSet], ...options }),
		])
	);

	return Object.fromEntries(entries) as Record<string, string>;
}

function getCases(
	casesByGroup: Record<string, string[]>
): Array<{ group: string; input: string }> {
	return Object.entries(casesByGroup).flatMap(([group, inputs]) =>
		inputs.map((input) => ({ group, input }))
	);
}

function getNodeTypes(input: string, language: OxcLanguage): string[] {
	const types: string[] = [];
	const pending: unknown[] = [parseOxc(input, undefined, language).program];

	while (pending.length > 0) {
		const value = pending.pop();

		if (typeof value === 'object' && value !== null) {
			if ('type' in value && typeof value.type === 'string') {
				types.push(value.type);
			}

			pending.push(...Object.values(value));
		}
	}

	return types;
}

function getErrorStart(error: unknown): unknown {
	return (error as SyntaxError & { loc: { start: unknown } }).loc.start;
}

test('creates `estree` parsers with the `babel` parser’s helpers', () => {
	const parser = createOxcParser('js');

	expectTypeOf(parser).toEqualTypeOf<Parser>();

	expect(parser).toStrictEqual({
		astFormat: 'estree',
		hasIgnorePragma: babelParsers.babel.hasIgnorePragma,
		hasPragma: babelParsers.babel.hasPragma,
		locEnd: babelParsers.babel.locEnd,
		locStart: babelParsers.babel.locStart,
		parse: expect.any(Function),
	});
});

describe.each(PARSERS)('%s', (_, parserName, referenceParserName) => {
	const cases =
		parserName === 'oxc-ts'
			? [...getCases(JAVASCRIPT_CASES), ...getCases(TYPESCRIPT_CASES)]
			: getCases(JAVASCRIPT_CASES);

	test.each(cases)(
		'formats `$group` cases like the built-in parser',
		async ({ input }) => {
			const inputs = Object.fromEntries(
				Object.keys(OPTION_SETS).map((optionSet) => [optionSet, input])
			);
			const options = { parser: parserName, plugins: [PLUGIN] };

			const outputs = await formatEach(inputs, options);

			expect(outputs).toStrictEqual(
				await formatEach(inputs, { parser: referenceParserName })
			);
			await expect(formatEach(outputs, options)).resolves.toStrictEqual(
				outputs
			);
		}
	);

	if (parserName === 'oxc-ts') {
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
					parser: parserName,
					plugins: [PLUGIN],
				};

				const outputs = await formatEach(inputs, options);

				expect(outputs).toStrictEqual(
					await formatEach(inputs, {
						filepath,
						parser: referenceParserName,
					})
				);
				await expect(
					formatEach(outputs, options)
				).resolves.toStrictEqual(outputs);
			}
		);
	}

	test('respects pragma options like the built-in parser', async () => {
		const inputs = [
			['foo( )', { insertPragma: true }],
			['/**\n * @foo\n */\nbar( )', { insertPragma: true }],
			['foo( )', { requirePragma: true }],
			['/** @format */\nfoo( )', { requirePragma: true }],
			['/** @prettier */\nfoo( )', { requirePragma: true }],
			['/** @noformat */\nfoo( )', { checkIgnorePragma: true }],
			['/** @noprettier */\nfoo( )', { checkIgnorePragma: true }],
		] as const;

		const formatEachInput = async (options: Options) =>
			Promise.all(
				inputs.map(async ([input, pragmaOptions]) =>
					format(input, { ...options, ...pragmaOptions })
				)
			);

		await expect(
			formatEachInput({ parser: parserName, plugins: [PLUGIN] })
		).resolves.toStrictEqual(
			await formatEachInput({ parser: referenceParserName })
		);
	});

	test('respects `cursorOffset` at every offset like the built-in parser', async () => {
		const inputs = CURSOR_INPUTS[parserName];

		const formatEachOffset = async (options: Options) =>
			Promise.all(
				inputs.flatMap((input) =>
					Array.from(
						{ length: input.length + 1 },
						async (_, cursorOffset) => {
							const result = await formatWithCursor(input, {
								...options,
								cursorOffset,
							});

							return [result.formatted, result.cursorOffset];
						}
					)
				)
			);

		await expect(
			formatEachOffset({ parser: parserName, plugins: [PLUGIN] })
		).resolves.toStrictEqual(
			await formatEachOffset({ parser: referenceParserName })
		);
	});

	test('respects `rangeStart` and `rangeEnd` like the built-in parser', async () => {
		const ranges = [
			[0, 18],
			[20, 62],
			[25, 40],
			[64, JAVASCRIPT_SAMPLE.length],
			[10, 70],
		];

		const formatEachRange = async (options: Options) =>
			Promise.all(
				ranges.map(async ([rangeStart, rangeEnd]) =>
					format(JAVASCRIPT_SAMPLE, {
						...options,
						rangeEnd,
						rangeStart,
					})
				)
			);

		await expect(
			formatEachRange({ parser: parserName, plugins: [PLUGIN] })
		).resolves.toStrictEqual(
			await formatEachRange({ parser: referenceParserName })
		);
	});

	test('reports syntax errors where the built-in parser does', async () => {
		const inputs = [
			'const foo = ;',
			'foo(',
			'foo;\nbar = (;',
			'foo();\u2028const bar = ;',
			'foo();\u2029const bar = ;',
			'/* foo\u2028bar */ const baz = ;',
		];

		const getErrors = async (options: Options) =>
			Promise.all(
				inputs.map(async (input) => {
					try {
						await format(input, options);
					} catch (error) {
						return error;
					}

					return undefined;
				})
			);

		const errors = await getErrors({
			parser: parserName,
			plugins: [PLUGIN],
		});
		const referenceErrors = await getErrors({
			parser: referenceParserName,
		});

		expect([...errors, ...referenceErrors]).toStrictEqual(
			[...inputs, ...inputs].map(() => expect.any(SyntaxError))
		);
		expect(errors.map(getErrorStart)).toStrictEqual(
			referenceErrors.map(getErrorStart)
		);
	});

	if (parserName === 'oxc-ts') {
		test.each([
			"declare module 'foo' with { type: 'json' } {}",
			"declare module 'foo'\u200Bwith { type: 'json' } {}",
		])(
			'reports ambient module attributes at the same position as the built-in parser',
			async (input) => {
				const getError = async (options: Options) =>
					format(input, options).catch((error: unknown) => error);

				const error = await getError({
					parser: parserName,
					plugins: [PLUGIN],
				});
				const referenceError = await getError({
					parser: referenceParserName,
				});

				expect([error, referenceError]).toStrictEqual([
					expect.any(SyntaxError),
					expect.any(SyntaxError),
				]);
				expect(getErrorStart(error)).toStrictEqual(
					getErrorStart(referenceError)
				);
			}
		);
	}
});

test('covers every node type that `oxc-parser` can produce', () => {
	const types = new Set([
		...Object.values(JAVASCRIPT_CASES)
			.flat()
			.flatMap((input) => [
				...getNodeTypes(input, 'js'),
				...getNodeTypes(input, 'ts'),
			]),
		...Object.values(TYPESCRIPT_CASES)
			.flat()
			.flatMap((input) => getNodeTypes(input, 'ts')),
	]);

	expect(
		Object.keys(visitorKeys)
			.filter((type) => !types.has(type))
			.toSorted()
	).toStrictEqual(Object.keys(SKIPPED_NODE_TYPES).toSorted());
});
