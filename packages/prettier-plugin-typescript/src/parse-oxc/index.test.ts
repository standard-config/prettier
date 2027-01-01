import type { OxcError, Severity } from 'oxc-parser';
import type { OxcNode } from '../types/index.ts';
import { expect, test } from 'vite-plus/test';
import parseOxc, { createSyntaxError } from './index.ts';

test('parses JavaScript as JSX in a module', () => {
	const { comments, program } = parseOxc(
		'<foo />; // bar\n',
		undefined,
		'js'
	);

	expect(program.sourceType).toBe('module');
	expect(comments).toStrictEqual([
		{ end: 15, start: 9, type: 'Line', value: ' bar' },
	]);
});

test('parses code as CommonJS when it isn’t a valid module', () => {
	expect(parseOxc('var await;', undefined, 'js').program.sourceType).toBe(
		'commonjs'
	);
	expect(parseOxc('var await;', undefined, 'ts').program.sourceType).toBe(
		'commonjs'
	);
});

test.each([
	['foo.mjs', 'js'],
	['foo.mts', 'ts'],
	['foo.MJS', 'js'],
] as const)('parses `%s` only as a module', (filepath, language) => {
	expect(parseOxc('foo();', filepath, language).program.sourceType).toBe(
		'module'
	);
	expect(() => parseOxc('var await;', filepath, language)).toThrow(
		SyntaxError
	);
});

test.each([
	['foo.cjs', 'js'],
	['foo.cts', 'ts'],
	['foo.CJS', 'js'],
] as const)('parses `%s` only as CommonJS', (filepath, language) => {
	expect(parseOxc('foo();', filepath, language).program.sourceType).toBe(
		'commonjs'
	);
	expect(() => parseOxc('await foo;', filepath, language)).toThrow(
		SyntaxError
	);
});

test.each(['foo.ts', 'foo.mts', 'foo.cts', 'foo.TS', 'ts', 'mts'])(
	'parses TypeScript in `%s` without JSX',
	(filepath) => {
		expect(() => parseOxc('<any>foo;', filepath, 'ts')).not.toThrow();
		expect(() => parseOxc('<foo />;', filepath, 'ts')).toThrow(SyntaxError);
	}
);

test.each([
	'foo.tsx',
	'foo.TSX',
	'foo.js',
	'foo.mjs',
	'foo.cjs',
	'foo.jsx',
	'foo.JS',
	'js',
	'tsx',
])('parses TypeScript in `%s` with JSX', (filepath) => {
	expect(() => parseOxc('<foo />;', filepath, 'ts')).not.toThrow();
	expect(() => parseOxc('<any>foo;', filepath, 'ts')).toThrow(SyntaxError);
});

test.each([
	'foo.d.css.ts',
	'foo.d.cts',
	'foo.d.mts',
	'foo.d.ts',
	'foo/bar.d.json.ts',
	'styles\\foo.d.module.css.ts',
])(
	'parses `%s` as a declaration file, falling back to regular TypeScript',
	(filepath) => {
		expect(() =>
			parseOxc('export const foo: string;', filepath, 'ts')
		).not.toThrow();
		expect(() =>
			parseOxc('function foo() {}', filepath, 'ts')
		).not.toThrow();
		expect(() =>
			parseOxc('export const foo: string;', 'foo.ts', 'ts')
		).toThrow(SyntaxError);
	}
);

test.each([
	undefined,
	'foo.vue',
	'foo.d.css.ts.bak',
	'foo.cjsx',
	'foo.mjsx',
	'foo/ts',
])('parses TypeScript at `%s` with or without JSX', (filepath) => {
	expect(() => parseOxc('<any>foo;', filepath, 'ts')).not.toThrow();
	expect(() => parseOxc('<foo />;', filepath, 'ts')).not.toThrow();
});

test.each([
	['a `</`', 'bar = <T>baz</T>/g;'],
	['a `</` on an earlier line', "// </\n'foo'; bar = <T>baz</T>/g;"],
	[
		'a comment with `/>` after code',
		"qux; // />\n'foo'; bar = <T>baz</T>/g;",
	],
	[
		'a comment with `/>` after two spaces',
		"  // />\n'foo'; bar = <T>baz</T>/g;",
	],
	[
		'a comment with `/>` after a one-character line',
		"f\n// />\n'foo'; bar = <T>baz</T>/g;",
	],
	[
		'a comment with `/>` after two empty lines',
		"\n\n// />\n'foo'; bar = <T>baz</T>/g;",
	],
])('tries TypeScript with JSX first for code with %s', (_, input) => {
	const { program } = parseOxc(input, 'foo.vue', 'ts');
	const statement = (program.body as OxcNode[]).at(-1)!;
	const assignment = statement.expression as OxcNode;

	expect((assignment.right as OxcNode).left).toHaveProperty(
		'type',
		'JSXElement'
	);
});

test.each([
	['a `</` after a quote', "'foo'; bar = <T>baz</T>/g;"],
	[
		'a `</` after a quote on an earlier line',
		"// '</\n'foo'; bar = <T>baz</T>/g;",
	],
	['a comment with `/>`', "// />\n'foo'; bar = <T>baz</T>/g;"],
	[
		'a comment with `/>` after one space',
		" // />\n'foo'; bar = <T>baz</T>/g;",
	],
	[
		'a comment with `/>` after an empty line',
		"\n// />\n'foo'; bar = <T>baz</T>/g;",
	],
])('tries TypeScript without JSX first for code with %s', (_, input) => {
	const { program } = parseOxc(input, 'foo.vue', 'ts');
	const statement = (program.body as OxcNode[]).at(-1)!;
	const assignment = statement.expression as OxcNode;

	expect((assignment.right as OxcNode).left).toHaveProperty(
		'type',
		'TSTypeAssertion'
	);
});

test.each([
	'a.d.b/foo.ts',
	'a.d.b\\foo.ts',
	'foo.d.css.cts',
	'foo.d.css.mts',
	'foo.D.css.ts',
	'foo.d.TS',
	'foo.D.ts',
	'foo.D.TS',
	'foo.d/bar.ts',
])('parses `%s` as regular TypeScript', (filepath) => {
	expect(() => parseOxc('export const foo: string;', filepath, 'ts')).toThrow(
		SyntaxError
	);
});

test('tries every source type for one language before the next language', () => {
	const { program } = parseOxc(
		"'foo'; bar = <T>await</T>/g;",
		'foo.vue',
		'ts'
	);
	const statement = (program.body as OxcNode[]).at(-1)!;
	const assignment = statement.expression as OxcNode;

	expect(program.sourceType).toBe('commonjs');
	expect((assignment.right as OxcNode).left).toHaveProperty(
		'type',
		'TSTypeAssertion'
	);
});

test('rejects TypeScript parse attempts that read `<!--` or `-->` as a line comment', () => {
	expect(() =>
		parseOxc('foo = 1 <!-- bar\nbaz();', 'foo.cts', 'ts')
	).toThrowErrorMatchingInlineSnapshot(
		`[SyntaxError: [standard-config] Failed to parse TypeScript (1:9). The Oxc parser read \`<!--\` as a line comment where TypeScript expects operators]`
	);
	expect(() =>
		parseOxc('foo = bar\n--> baz', 'foo.cts', 'ts')
	).toThrowErrorMatchingInlineSnapshot(
		`[SyntaxError: [standard-config] Failed to parse TypeScript (2:1). The Oxc parser read \`-->\` as a line comment where TypeScript expects operators]`
	);
	expect(() =>
		parseOxc('if (foo <!--bar) {}', 'foo.cts', 'ts')
	).toThrowErrorMatchingInlineSnapshot(
		`[SyntaxError: [standard-config] Failed to parse TypeScript (1:9). The Oxc parser read \`<!--\` as a line comment where TypeScript expects operators]`
	);
});

test('reads `<!--` as operators in a TypeScript module', () => {
	const { comments, program } = parseOxc(
		'foo = 1 <!-- bar\nbaz();',
		undefined,
		'ts'
	);

	expect(program.sourceType).toBe('module');
	expect(comments).toStrictEqual([]);
});

test('reads `<!--` and line-leading `-->` as line comments in CommonJS JavaScript', () => {
	const { comments, program } = parseOxc(
		'foo = 1 <!-- bar\n--> baz\nqux();',
		'foo.cjs',
		'js'
	);

	expect(program.sourceType).toBe('commonjs');
	expect(comments).toStrictEqual([
		{ end: 16, start: 8, type: 'Line', value: ' bar' },
		{ end: 24, start: 17, type: 'Line', value: ' baz' },
	]);
});

test('accepts `return` outside of functions', () => {
	expect(parseOxc('return;', 'foo.mjs', 'js').program.sourceType).toBe(
		'module'
	);
});

test.each([
	{
		input: "import foo from 'foo';\nvar await;",
		language: 'js',
		start: { column: 5, line: 2 },
	},
	{
		input: 'var await;\nfoo = 1 <!-- bar',
		language: 'ts',
		start: { column: 5, line: 1 },
	},
] as const)(
	'reports the first attempt’s error location when every `$language` parse fails',
	({ input, language, start }) => {
		let result: unknown;

		try {
			parseOxc(input, undefined, language);
		} catch (error) {
			result = error;
		}

		expect(result).toBeInstanceOf(SyntaxError);
		expect(result).toHaveProperty('loc.start', start);
	}
);

test('converts errors into syntax errors located at their first label', () => {
	const error: OxcError = {
		code: null,
		codeframe: null,
		helpMessage: null,
		labels: [
			{ end: 9, message: null, start: 6 },
			{ end: 1, message: null, start: 0 },
		],
		message: 'Unexpected token\nAdditional detail from Oxc',
		severity: 'Error' as Severity,
	};

	const result = createSyntaxError(error, 'foo\nbarbaz');

	expect(result).toBeInstanceOf(SyntaxError);
	expect(result.message).toBe(
		'Unexpected token (2:3)\nAdditional detail from Oxc'
	);
	expect(result.cause).toBe(error);
	expect(result).toHaveProperty('loc', {
		end: { column: 6, line: 2 },
		start: { column: 3, line: 2 },
	});
});

test.each([
	['line feed', '\n'],
	['carriage return and line feed', '\r\n'],
	['carriage return', '\r'],
	['line separator', '\u2028'],
	['paragraph separator', '\u2029'],
])('counts a %s as a line break in error locations', (_, separator) => {
	const text = `foo${separator}barbaz`;
	const start = text.indexOf('baz');
	const error: OxcError = {
		code: null,
		codeframe: null,
		helpMessage: null,
		labels: [{ end: start + 3, message: null, start }],
		message: 'Unexpected token',
		severity: 'Error' as Severity,
	};

	const result = createSyntaxError(error, text);

	expect(result).toBeInstanceOf(SyntaxError);
	expect(result).toHaveProperty('loc.start', { column: 4, line: 2 });
});

test.each([
	['next line', '\u0085'],
	['vertical tab', '\v'],
	['form feed', '\f'],
])('doesn’t count a %s as a line break in error locations', (_, separator) => {
	const text = `foo${separator}barbaz`;
	const start = text.indexOf('baz');
	const error: OxcError = {
		code: null,
		codeframe: null,
		helpMessage: null,
		labels: [{ end: start + 3, message: null, start }],
		message: 'Unexpected token',
		severity: 'Error' as Severity,
	};

	const result = createSyntaxError(error, text);

	expect(result).toBeInstanceOf(SyntaxError);
	expect(result).toHaveProperty('loc.start', { column: 8, line: 1 });
});

test('converts errors without labels into syntax errors without a location', () => {
	const error: OxcError = {
		code: null,
		codeframe: null,
		helpMessage: null,
		labels: [],
		message: 'Unexpected token',
		severity: 'Error' as Severity,
	};

	const result = createSyntaxError(error, 'foo');

	expect(result).toBeInstanceOf(SyntaxError);
	expect(result.message).toBe('Unexpected token');
	expect(result.cause).toBe(error);
	expect(result).not.toHaveProperty('loc');
});
