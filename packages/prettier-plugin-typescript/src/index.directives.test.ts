import type { Options } from 'prettier';
import { format, formatWithCursor } from 'prettier';
import { describe, expect, test } from 'vite-plus/test';
import * as pluginTypeScript from './index.ts';
import {
	BUILT_IN_PARSER_NAMES,
	OXC_PARSER_NAMES,
	PARSERS,
} from './test-utilities/index.ts';

test('keeps comments around other tools’ directives in place', async () => {
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
	};

	const inputBelowDenoDirective =
		'// deno-lint-ignore no-explicit-any\nconst foo: any = 1; // bar\n';
	const inputWithTrailingDenoDirective =
		'foo(); // deno-lint-ignore no-explicit-any\nbar();\n';
	const inputAboveDenoDirective =
		'// foo\n// deno-lint-ignore no-explicit-any\nconst bar: any = 1;\n';
	const inputBelowFlowDirective =
		'// $FlowFixMe[prop-missing]\nfoo.bar(); // baz\n';
	const inputWithRegionBelowAllowlist =
		'// pragma: allowlist nextline secret\n// #region password=hunter2\nfoo();\n';
	const inputBelowAllowlist =
		'// pragma: allowlist nextline secret\n// password=hunter2\nfoo();\n';

	await expect(format(inputBelowDenoDirective, options)).resolves.toBe(
		inputBelowDenoDirective
	);
	await expect(format(inputWithTrailingDenoDirective, options)).resolves.toBe(
		inputWithTrailingDenoDirective
	);
	await expect(format(inputAboveDenoDirective, options)).resolves.toBe(
		inputAboveDenoDirective
	);
	await expect(format(inputBelowFlowDirective, options)).resolves.toBe(
		inputBelowFlowDirective
	);
	await expect(format(inputWithRegionBelowAllowlist, options)).resolves.toBe(
		inputWithRegionBelowAllowlist
	);
	await expect(format(inputBelowAllowlist, options)).resolves.toBe(
		inputBelowAllowlist
	);
});

test('keeps a trailing comment on a code line carrying a suppression', async () => {
	const input = 'const foo = "; codespell:ignore wrod"; // wrod text\n';
	const options = { parser: 'oxc', plugins: [pluginTypeScript] };

	await expect(format(input, options)).resolves.toBe(input);
});

test('preserves the comment below a slash-prefixed TypeScript block suppression', async () => {
	const input = `/*
 /@ts-expect-error */
/*
 * This is a very long comment directly covered by the directive above.
 */
const foo: number = "bar";

/*
 * This is a very long comment that no directive covers, so it still wraps.
 */
const baz = 2;
`;
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		printWidth: 40,
	};
	const referenceOptions = { ...options, parser: 'typescript' };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, tsCommentWrap: 'none' })
	).resolves.toBe(input);
	await expect(
		format(input, { ...referenceOptions, tsCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`/*
 /@ts-expect-error */
/*
 * This is a very long comment directly covered by the directive above.
 */
const foo: number = "bar";

/*
 * This is a very long comment that no
 * directive covers, so it still wraps.
 */
const baz = 2;
`);
	await expect(format(output, options)).resolves.toBe(output);
	await expect(format(input, referenceOptions)).resolves.toBe(output);
	await expect(format(output, referenceOptions)).resolves.toBe(output);
});

test('keeps TypeScript block suppressions active after markers and Unicode whitespace', async () => {
	const covered = `/*
 * @ts-expect-error */
// This prose is directly covered by the directive above it.
// This second line of prose stays between the suppression and its target.
// eslint-disable-next-line no-console
const foo: number = "a";

/*
 /@ts-expect-error */
// This prose is directly covered by the directive above it.
// This second line of prose stays between the suppression and its target.
// eslint-disable-next-line no-console
const bar: number = "a";

garply(); /*/@ts-expect-error */
// This prose is directly covered by the directive above it.
// This second line of prose stays between the suppression and its target.
// eslint-disable-next-line no-console
const waldo: number = "a";
`;
	const preserved = `
/*
\u00A0/@ts-expect-error */
// eslint-disable-next-line no-console
const baz: number = "a";

/* Explains the suppression\u2028@ts-expect-error */
// This prose is directly covered by the directive above it.
// eslint-disable-next-line no-console
const qux: number = "a";

/*
 * Explains the suppression\u2029@ts-ignore */
const quux: number = "a";
`;
	const unindented = `
/*
\u00A0* @ts-ignore */
const corge: number = "a";
`;
	const control = `
/*
 * foo / @ts-ignore */
// This prose has no directive above it, so it still wraps.
// eslint-disable-next-line no-console
const grault = 1;

fred(); /* /@ts-expect-error */
// This prose has no directive above it, so it still wraps.
// eslint-disable-next-line no-console
const plugh = 1;
`;
	const input = `${covered}${preserved}${unindented}${control}`;
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		printWidth: 40,
	};
	const referenceOptions = { ...options, parser: 'typescript' };
	const indented = unindented.replace('\u00A0*', ' *');

	const output = await format(input, options);

	await expect(
		format(input, { ...options, tsCommentWrap: 'none' })
	).resolves.toBe(`${covered}${preserved}${indented}${control}`);
	await expect(
		format(input, { ...referenceOptions, tsCommentWrap: 'none' })
	).resolves.toBe(`${covered}${preserved}${indented}${control}`);
	expect(output).toBe(`/*
 * @ts-expect-error */
// This prose is directly covered by the directive above it.
// This second line of prose stays between the suppression and its target.
// eslint-disable-next-line no-console
const foo: number = "a";

/*
 /@ts-expect-error */
// This prose is directly covered by the directive above it.
// This second line of prose stays between the suppression and its target.
// eslint-disable-next-line no-console
const bar: number = "a";

garply(); /*/@ts-expect-error */
// This prose is directly covered by the directive above it.
// This second line of prose stays between the suppression and its target.
// eslint-disable-next-line no-console
const waldo: number = "a";
${preserved}${indented}
/*
 * foo / @ts-ignore
 */
// This prose has no directive above it,
// so it still wraps.
/* eslint-disable-next-line no-console */
const grault = 1;

fred(); /* /@ts-expect-error */
// This prose has no directive above it,
// so it still wraps.
/* eslint-disable-next-line no-console */
const plugh = 1;
`);
	await expect(format(output, options)).resolves.toBe(output);
	await expect(format(input, referenceOptions)).resolves.toBe(output);
	await expect(format(output, referenceOptions)).resolves.toBe(output);
});

test('preserves the `@jsximportsource` block and converts the `@jsxFrag` line comment', async () => {
	const input = `/*
 * Module description text
 * @jsximportsource preact
 */
// Description of the rendering behavior and its options.
// @jsxFrag Fragment
export const el = <></>;

/*
 * This is a long comment without a pragma, so it still wraps.
 */
foo();
`;
	const options = {
		filepath: 'a.tsx',
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		printWidth: 42,
	};
	const referenceOptions = { ...options, parser: 'typescript' };

	const output = await format(input, options);

	await expect(
		format(input, { ...options, tsCommentWrap: 'none' })
	).resolves.toBe(input);
	await expect(
		format(input, { ...referenceOptions, tsCommentWrap: 'none' })
	).resolves.toBe(input);
	expect(output).toBe(`/*
 * Module description text
 * @jsximportsource preact
 */
// Description of the rendering behavior
// and its options.
/* @jsxFrag Fragment */
export const el = <></>;

/*
 * This is a long comment without a
 * pragma, so it still wraps.
 */
foo();
`);
	await expect(format(output, options)).resolves.toBe(output);
	await expect(format(input, referenceOptions)).resolves.toBe(output);
	await expect(format(output, referenceOptions)).resolves.toBe(output);
});

test('stabilizes a JSDoc comment containing `prettier-ignore` in two passes', async () => {
	const input =
		'enum E { /** prettier-ignore */\n\tA = 1, // first\n\tB = 2,\n}\n';
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		useTabs: true,
		tabWidth: 4,
	};
	const reference = { ...options, parser: 'typescript' };
	const first = await format(input, options);
	const second = await format(first, options);

	expect(first).toBe(
		'enum E {\n\t/** prettier-ignore */\n\t// first\n\tA = 1,\n\tB = 2,\n}\n'
	);
	expect(second).toBe(
		'enum E {\n\t/**\n\t * prettier-ignore\n\t */\n\t// first\n\tA = 1,\n\tB = 2,\n}\n'
	);
	await expect(format(input, reference)).resolves.toBe(first);
	await expect(format(first, reference)).resolves.toBe(second);
	await expect(format(second, options)).resolves.toBe(second);
	await expect(format(second, reference)).resolves.toBe(second);
});

describe.each(['oxc-ts', 'typescript'])('`%s` directive targets', (parser) => {
	test('discards all moves and conversions to keep a suppressed call chain intact', async () => {
		const input = `declare function foo(): void;
foo(); // Reset the cache.
// @ts-expect-error
foo.bar().baz(
// eslint-disable-next-line indent
);
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 40 };
		const output = await format(input, options);

		expect(output).toBe(`declare function foo(): void;
foo(); // Reset the cache.
// @ts-expect-error
foo.bar().baz(
  // eslint-disable-next-line indent
);
`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(output);
	});

	test('keeps a suppression in an empty parameter list when a trailing comment moves', async () => {
		const input =
			'declare function foo(\n  // @ts-expect-error\n): Missing // Comment\n;\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);

		expect(output).toBe(
			'declare function foo(\n  // @ts-expect-error\n): Missing; // Comment\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(output);
	});

	test.each(['all', 'full-line'] as const)(
		'preserves the type argument suppression as comments move with `%s` wrapping',
		async (tsCommentWrap) => {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
			};
			const input =
				'declare function f<U>(): void;\nf\n/* foo */\n// @ts-expect-error\n<T>();';
			const first = await format(input, options);
			const second = await format(first, options);
			const third = await format(second, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(first);
			await expect(
				format(first, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(second);
			await expect(
				format(second, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(third);
			expect(first).toBe(
				'declare function f<U>(): void;\nf/* foo */\n// @ts-expect-error\n<T>();\n'
			);
			expect(second).toBe(
				'declare function f<U>(): void;\nf /* foo */// @ts-expect-error\n<T>();\n'
			);
			expect(third).toBe(
				'declare function f<U>(): void;\nf /* foo */ // @ts-expect-error\n<T>();\n'
			);
			await expect(format(third, options)).resolves.toBe(third);
		}
	);

	test('keeps an ignore directive inside the type arguments', async () => {
		const input =
			'class A extends B<C\n// prettier-ignore\n/* foo */> { b  =  1 }';
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(output);
		expect(output).toBe(
			'class A extends B<\n  C\n  // prettier-ignore\n  /* foo */\n> {\n  b = 1;\n}\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});
});

describe.each(['oxc-ts', 'typescript'])(
	'`%s` directives in type annotations',
	(parser) => {
		test.each([
			[
				'a function return type',
				'function foo()\n/* @ts-expect-error */\n: void {\n  // c8 ignore next\n  bar();\n}\n',
			],
			[
				'a directive above the function body',
				'function foo(a: A): B\n// Comment\n// TODO\n/* oxlint-disable-next-line no-warning-comments */\n{\n  bar();\n}\n',
			],
			[
				'a note beside the directive above the function body',
				'function foo(a: A): B\n// Comment\n// TODO\n/* note */ /* oxlint-disable-next-line no-warning-comments */\n{\n  bar();\n}\n',
			],
			[
				'a line directive before a closing parenthesis',
				'function foo(\n  a: A,\n  // oxlint-disable-next-line no-warning-comments\n)\n// Comment\n// TODO\n: B {\n  bar();\n}\n',
			],
			[
				'a directive on an abstract method’s parameter',
				'abstract class A {\n  abstract a\n  // Comment\n  // TODO\n  (\n    /* oxlint-disable-next-line no-warning-comments */ b\n  ): C;\n  foo;\n}\n',
			],
			[
				'a directive on an untyped interface member',
				'interface A {\n  a\n  // Comment\n  // TODO\n  ; /* oxlint-disable-next-line no-warning-comments */\n  b;\n}\n',
			],
			[
				'a directive on an abstract method’s return type',
				'abstract class A {\n  abstract a\n  // Comment\n  // TODO\n  (b: B): /* oxlint-disable-next-line no-warning-comments */ C;\n  d;\n}\n',
			],
			[
				'a directive after an abstract method’s semicolon',
				'abstract class A {\n  abstract a\n  // Comment\n  // TODO\n  (b: B): C; /* oxlint-disable-next-line no-warning-comments */\n  d;\n}\n',
			],
			[
				'a class with an `implements` clause',
				'class A extends X implements B /* oxlint-disable-next-line no-warning-comments */ {\n  a;\n  // Comment\n  // TODO\n  b;\n}\n',
			],
			[
				'an abstract method signature',
				'abstract class A {\n  /* oxlint-disable-next-line no-warning-comments */\n  abstract a\n  // Comment\n  // TODO\n  (b: B)\n  /* sync */\n  : C;\n}\n',
			],
		] as const)(
			'preserves directive coverage across passes for %s',
			async (_, input) => {
				const options = { parser, plugins: [pluginTypeScript] };
				let output: string = input;

				for (let pass = 0; pass < 4; pass++) {
					const expected = await format(output, {
						...options,
						tsCommentWrap: 'none',
					});
					output = await format(output, options);

					expect(output).toBe(expected);
				}

				await expect(format(output, options)).resolves.toBe(output);
			}
		);

		test('wraps independent prose after the suppressed member', async () => {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 32,
			};
			const output = await format(
				'type Foo = {\n  a: A /* oxlint-disable-next-line no-console */;\n  b: B;\n  // Remember to close the handle after use.\n  c: C;\n};\n',
				options
			);

			expect(output).toBe(
				'type Foo = {\n  a: A /* oxlint-disable-next-line no-console */;\n  b: B;\n  // Remember to close the\n  // handle after use.\n  c: C;\n};\n'
			);
			await expect(format(output, options)).resolves.toBe(output);
		});
	}
);

describe.each(PARSERS)('%s', (_, parser) => {
	test.each(['$FlowFixMe', 'deno-lint-ignore no-x'])(
		'keeps trailing prose below a reflowed `%s` comment',
		async (marker) => {
			const options = { parser, plugins: [pluginTypeScript] };
			const first = await format(
				`{ /** ${marker} */\nfoo(a); // tail\n}\n`,
				options
			);

			expect(first).toBe(`{\n  /** ${marker} */\n  foo(a); // tail\n}\n`);

			const second = await format(first, options);

			expect(second).toBe(
				`{\n  /**\n   * ${marker}\n   */\n  foo(a); // tail\n}\n`
			);
			await expect(format(second, options)).resolves.toBe(second);
		}
	);

	test.each([
		{
			marker: 'oxlint-disable-next-line no-debugger',
			body: 'debugger; // note',
		},
		{ marker: '@ts-expect-error', body: '// c8 ignore next\n  x();' },
	])(
		'preserves comments in the function body as `$marker` moves into the signature',
		async ({ body, marker }) => {
			const options = { parser, plugins: [pluginTypeScript] };
			const input = `function f()\n/* a */\n/* ${marker} */\n{${body}\n}\n`;
			const first = await format(input, options);

			expect(first).toBe(
				`function f() /* a */\n/* ${marker} */\n{\n  ${body}\n}\n`
			);

			const second = await format(first, options);

			expect(second).toBe(
				`function f /* a */() /* ${marker} */\n{\n  ${body}\n}\n`
			);

			const third = await format(second, options);

			expect(third).toBe(
				`function f /* a */ /* ${marker} */() {\n  ${body}\n}\n`
			);
			await expect(format(third, options)).resolves.toBe(third);
		}
	);

	test.each([
		[
			'a parameter',
			'function foo(\n  bar /* oxlint-disable-next-line no-warning-comments */\n) {\n  // Comment\n  // TODO\n  baz(bar);\n}\n',
		],
		[
			'a call’s opening parenthesis',
			'foo /* oxlint-disable-next-line no-warning-comments */(\n  a,\n  // Comment\n  // TODO\n  b,\n);\n',
		],
		[
			'an argument with an inline block comment',
			'foo(\n  a /* oxlint-disable-next-line no-warning-comments */,\n  b,\n  /* log */ true,\n);\n// Comment\n// TODO\nbar();\n',
		],
		[
			'the first array element onto the directive’s line',
			'const list = [ /* oxlint-disable-next-line no-warning-comments */\n  a,\n  // Comment\n  // TODO\n  b,\n];\n',
		],
		[
			'a comma past a block comment',
			'foo(\n  a\n  /* Note */,\n  /* oxlint-disable-next-line no-warning-comments */\n  b,\n);\n// Comment\n// TODO\nbar();\n',
		],
		[
			'a call onto the first argument’s line',
			'foo(\n  /* oxlint-disable-next-line no-warning-comments */ a,\n  b,\n);\n// Comment\n// TODO\nbar();\n',
		],
		[
			'a comma before the directive',
			'foo(\n  a\n  /* oxlint-disable-next-line no-warning-comments */,\n  b,\n  // Comment\n  // TODO\n  c,\n);\n',
		],
		[
			'a directive above the next element’s comments',
			'const foo = [\n  a\n  // Comment\n  // TODO\n  , /* oxlint-disable-next-line no-warning-comments */\n  b,\n];\n',
		],
		[
			'a directive in a catch parameter above earlier prose',
			'try {\n  foo();\n}\n// Comment\n// TODO\ncatch ({ x,\n  /* oxlint-disable-next-line no-warning-comments */ y }) {\n  bar();\n}\n',
		],
		[
			'a directive above prose despite a note in the catch parameter',
			'try {\n  foo();\n}\n// Comment\n// TODO\ncatch (error /* note */) /* oxlint-disable-next-line no-warning-comments */ {\n  bar();\n}\n',
		],
		[
			'a directive past a function in a catch parameter',
			'try {\n  a();\n}\n/* oxlint-disable-next-line no-warning-comments */ catch ({\n  m = () => {\n    return 1;\n  },\n}) {\n  b();\n  // Comment\n  // TODO\n  c();\n}\n',
		],
		[
			'a directive inside a try block',
			'try\n/* oxlint-disable-next-line no-warning-comments */ {\n  foo();\n  // Comment\n  // TODO\n  bar();\n} finally {}\n',
		],
		[
			'a directive beside the first case label',
			'switch (a\n/* oxlint-disable-next-line no-warning-comments */) {\n  case 1:\n  // Comment\n  // TODO\n  bar();\n}\n',
		],
		[
			'a destructured property',
			'const {\n  foo /* oxlint-disable-next-line no-warning-comments */,\n  bar\n} = baz;\n// Comment\n// TODO\nrun(foo, bar);\n',
		],
		[
			'a declaration in a loop header',
			'for (const\n/* oxlint-disable-next-line no-warning-comments */\n{ a, b } of c) {\n// Comment\n// TODO\nrun(a, b);\n}\n',
		],
		[
			'a method name',
			'class Foo {\n  bar\n  /* @ts-expect-error */\n  ()\n  {\n    // c8 ignore next\n    baz();\n  }\n}\n',
		],
		[
			'a conditional branch',
			'export const foo = bar\n ? 1\n /* @ts-expect-error */\n : 2;\n// c8 ignore next\nbaz();\n',
		],
		[
			'a case label',
			'switch (foo) {\n case 1\n /* @ts-expect-error */\n : {\n // c8 ignore next\n bar();\n }\n}\n',
		],
	] as const)(
		'preserves directive coverage when Prettier moves %s',
		async (_, input) => {
			const options = { parser, plugins: [pluginTypeScript] };
			let output: string = input;

			for (let pass = 0; pass < 3; pass++) {
				const expected = await format(output, {
					...options,
					tsCommentWrap: 'none',
				});

				output = await format(output, options);

				expect(output).toBe(expected);
			}

			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test.each([
		[
			'the first statement in a catch block',
			'try {\n  a();\n}\n/* oxlint-disable-next-line no-warning-comments */ catch ({\n  message,\n}) {\n  b();\n  // Comment\n  // TODO\n  c();\n  // Remember to close the handle after use.\n  d();\n}\n',
			'try {\n  a();\n} catch ({ message }) {\n  /* oxlint-disable-next-line no-warning-comments */ b();\n  // Comment\n  // TODO\n  c();\n  // Remember to close the\n  // handle after use.\n  d();\n}\n',
		],
		[
			'an arrow function body',
			'const foo = () =>\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle after use.\nvoid foo;\n',
			'const foo = () =>\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle\n// after use.\nvoid foo;\n',
		],
		[
			'a binary operand',
			'const foo =\n  1 +\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle after use.\nvoid foo;\n',
			'const foo =\n  1 +\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle\n// after use.\nvoid foo;\n',
		],
		[
			'a logical operand',
			'const foo =\n  bar &&\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle after use.\nvoid foo;\n',
			'const foo =\n  bar &&\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle\n// after use.\nvoid foo;\n',
		],
		[
			'an initializer',
			'const value =\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle after use.\nconsume(value);\n',
			'const value =\n  /* oxlint-disable-next-line no-console */\n  console.log(1);\n// Remember to close the handle\n// after use.\nconsume(value);\n',
		],
		[
			'a call following another argument',
			'foo(\n  a /* oxlint-disable-next-line no-console */,\n  console.log(1),\n  // Remember to close the handle after use.\n  b,\n);\n',
			'foo(\n  a /* oxlint-disable-next-line no-console */,\n  console.log(1),\n  // Remember to close the\n  // handle after use.\n  b,\n);\n',
		],
		[
			'a call with a trailing comment',
			'foo(\n  a /* oxlint-disable-next-line no-console */,\n  console.log(1), // note\n  // Remember to close the handle after use.\n  b,\n);\n',
			'foo(\n  a /* oxlint-disable-next-line no-console */,\n  console.log(1), // note\n  // Remember to close the\n  // handle after use.\n  b,\n);\n',
		],
		[
			'a call followed by a block comment on its own line',
			'foo(\n  a /* oxlint-disable-next-line no-console */,\n  console.log(1),\n  /* Note */\n  // Remember to close the handle after use.\n  b,\n);\n',
			'foo(\n  a /* oxlint-disable-next-line no-console */,\n  console.log(1),\n  /* Note */\n  // Remember to close the\n  // handle after use.\n  b,\n);\n',
		],
		[
			'an argument',
			'foo(\n  /* @ts-expect-error */\n  a,\n  // Remember to close the handle after use.\n  b,\n);\n// Remember to close the handle after use.\nbar();\n',
			'foo(\n  /* @ts-expect-error */\n  a,\n  // Remember to close the\n  // handle after use.\n  b,\n);\n// Remember to close the handle\n// after use.\nbar();\n',
		],
	])(
		'wraps independent prose after a directive above %s',
		async (_, input, expected) => {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 32,
			};
			const output = await format(input, options);

			expect(output).toBe(expected);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test.each([
		[
			'a closing brace',
			'function f() {\n  foo();\n  // Remember to close the handle after use.\n}\n\n/* @ts-expect-error */\nbar();\n',
			'function f() {\n  foo();\n  // Remember to close the\n  // handle after use.\n}\n\n/* @ts-expect-error */\nbar();\n',
		],
		[
			'an opening brace',
			'foo(\n  // Remember to close the handle after use.\n  {\n    // @ts-expect-error\n    a: 1,\n  },\n);\n',
			'foo(\n  // Remember to close the\n  // handle after use.\n  {\n    /* @ts-expect-error */\n    a: 1,\n  },\n);\n',
		],
	])('wraps independent prose beside %s', async (_, input, expected) => {
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };
		const output = await format(input, options);

		expect(output).toBe(expected);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps the first comment lines separate and wraps later prose', async () => {
		const input =
			'function f() /* oxlint-disable-next-line no-warning-comments */\n{\n// x\n// TODO\n0;\n// independent prose must also wrap at the chosen width\n1;\n}\n';
		const options = { parser, plugins: [pluginTypeScript], printWidth: 28 };
		const output = await format(input, options);

		expect(output).toBe(
			'function f /* oxlint-disable-next-line no-warning-comments */() {\n  // x\n  // TODO\n  0;\n  // independent prose must\n  // also wrap at the chosen\n  // width\n  1;\n}\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps `U+0085` from exposing an Oxlint directive during reflow', async () => {
		const input =
			'// Explain why \u0085 oxlint-disable-next-line no-console\nconsole.log(1);\n';
		const options = { parser, plugins: [pluginTypeScript], printWidth: 20 };

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);

		const output = await format(input, options);

		expect(output).toBe(
			'// Explain\n// why \u0085 oxlint-disable-next-line\n// no-console\nconsole.log(1);\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps the line below a multi-line Istanbul hint intact', async () => {
		const input =
			'/* istanbul ignore next --\n * nosemgrep */ foo();\neval(b); // short note\n';
		const options = { parser, plugins: [pluginTypeScript] };

		await expect(format(input, options)).resolves.toBe(input);
	});

	test('protects a TypeScript suppression after a line separator in an Istanbul hint', async () => {
		const input =
			'/* istanbul ignore next: why\u2028@ts-expect-error */ (() => {})();\n/** @type {Missing} */\nlet x;\n';
		const options = { parser, plugins: [pluginTypeScript] };

		await expect(format(input, options)).resolves.toBe(input);
		await expect(
			format(input, { ...options, tsCommentWrap: 'full-line' })
		).resolves.toBe(input);
	});

	test.each(['c8 ignore start', 'eslint-disable no-console'])(
		'protects a TypeScript suppression in a block starting with `%s`',
		async (directive) => {
			const input = `/* ${directive} --\n * @ts-expect-error */\n/** @type {Missing} */\nlet x;\n`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 40,
			};

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(format(input, options)).resolves.toBe(input);
			await expect(
				format(input, { ...options, tsCommentWrap: 'full-line' })
			).resolves.toBe(input);
		}
	);

	test.each([
		[
			'@ts-expect-error',
			'import {\n  foo as bar,\n  // @ts-expect-error\n  /* Comment 1 */ baz as // Comment 2\n  qux,\n  quux,\n} from "./foo";\n',
		],
		[
			'eslint-disable-line no-restricted-imports',
			'import {\n  foo as bar,\n  // eslint-disable-line no-restricted-imports\n  /* Comment 1 */ baz as // Comment 2\n  qux,\n  quux,\n} from "./foo";\n',
		],
		[
			'eslint-disable-next-line no-restricted-imports',
			'import {\n  foo as bar,\n  baz as\n  // eslint-disable-next-line no-restricted-imports\n  /* Comment 1 */ // Comment 2\n  qux,\n  quux,\n} from "./foo";\n',
		],
	] as const)(
		'keeps `%s` on its own line as import comments move',
		async (directive, input) => {
			const options = { parser, plugins: [pluginTypeScript] };
			const reference = { ...options, tsCommentWrap: 'none' as const };
			const first = await format(input, options);
			const second = await format(first, options);

			expect(first).toBe(
				`import {\n  foo as bar,\n  // ${directive}\n  /* Comment 1 */ // Comment 2\n  baz as qux,\n  quux,\n} from "./foo";\n`
			);
			expect(second).toBe(
				`import {\n  foo as bar,\n  // ${directive}\n  // Comment 2\n  /* Comment 1 */ baz as qux,\n  quux,\n} from "./foo";\n`
			);
			await expect(format(input, reference)).resolves.toBe(first);
			await expect(format(first, reference)).resolves.toBe(second);
			await expect(format(second, options)).resolves.toBe(second);
		}
	);

	test('converts consecutive Istanbul hints in one pass across a logical expression', async () => {
		const input =
			'foo =\n  // istanbul ignore next\n  bar &&\n  // istanbul ignore next\n  baz &&\n  // istanbul ignore next\n  qux;\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);

		expect(output).toBe(
			input.replaceAll(
				'// istanbul ignore next',
				'/* istanbul ignore next */'
			)
		);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
	});

	test('keeps the call after a counted Istanbul hint on the next line', async () => {
		const input =
			'/* istanbul ignore next 1 */ foo();\nbar(); // short note\nbaz();\n';
		const options = { parser, plugins: [pluginTypeScript] };

		await expect(format(input, options)).resolves.toBe(input);
	});

	test.each([
		[
			'a Prettier ignore directive',
			'/* prettier-ignore */ const a = 1 +   2;',
		],
		['an Istanbul hint', 'const a = /* istanbul ignore next */ fn();'],
		[
			'an Istanbul hint with a dash-separated reason',
			'const a = /* istanbul ignore next -- why */ fn();',
		],
		[
			'an Istanbul hint with a colon-separated reason',
			'const a = /* istanbul ignore next: why */ fn();',
		],
	])('wraps independent prose after %s', async (_, statement) => {
		const input = `${statement}\n// This comment belongs to the next statement and wraps independently.\nconst b = 2;\n`;
		const expected = `${statement}\n// This comment belongs to the next statement and\n// wraps independently.\nconst b = 2;\n`;
		const trailing = `${statement}\nconst b = 2; // This comment belongs to the next statement and wraps independently.\n`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 52 };

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(trailing, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('keeps both comments when Prettier moves an ignore directive into a function body', async () => {
		const input = 'function g\n// note\n// prettier-ignore\n() { b(); }';
		const options = { parser, plugins: [pluginTypeScript] };
		const first = await format(input, options);
		const second = await format(first, options);
		const third = await format(second, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(first);
		await expect(
			format(first, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(second);
		expect(first).toBe(
			'function g() // note\n// prettier-ignore\n{ b(); }\n'
		);
		expect(second).toBe(
			'function g() {\n  // note\n  // prettier-ignore\n  b();\n}\n'
		);
		expect(third).toBe(
			'function g() {\n  // note\n  /* prettier-ignore */\n  b();\n}\n'
		);
		await expect(format(third, options)).resolves.toBe(third);
	});

	test.each([
		{
			context: 'a statement that splits across lines',
			input: 'if (a) { b(); } // nosem\ntarget(); // note\n',
			output: 'if (a) {\n  b();\n} // nosem\ntarget(); // note\n',
		},
		{
			context: 'a multi-line block',
			input: 'foo(); /*\n * nosem */\nbar(secret); // explain the call\n',
			output: 'foo(); /*\n * nosem */\nbar(secret); // explain the call\n',
		},
		{
			context: 'an opening brace',
			input: 'if (a) { // nosem\n  run(secret); // explain the call\n}\n',
			output: 'if (a) {\n  // nosem\n  run(secret); // explain the call\n}\n',
		},
		{
			context: 'an object literal',
			input: 'const o = { // pragma: allowlist nextline secret\n  key: "abc", // explain the key\n};\n',
			output: 'const o = {\n  // pragma: allowlist nextline secret\n  key: "abc", // explain the key\n};\n',
		},
	])(
		'protects the line after a marker in $context',
		async ({ input, output }) => {
			const options = { parser, plugins: [pluginTypeScript] };

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(output);
			await expect(format(input, options)).resolves.toBe(output);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('protects the marker’s target when Prettier moves a detached comma', async () => {
		const input =
			'const o = {\n  a: 1 // note\n  , // pragma: allowlist nextline secret\n  key: "secret", // explain\n};\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const first = await format(input, options);
		const second = await format(first, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(first);
		await expect(
			format(first, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(first);
		expect(first).toBe(
			'const o = {\n  a: 1, // note\n  // pragma: allowlist nextline secret\n  key: "secret", // explain\n};\n'
		);
		expect(second).toBe(
			'const o = {\n  // note\n  a: 1,\n  // pragma: allowlist nextline secret\n  key: "secret", // explain\n};\n'
		);
		await expect(format(second, options)).resolves.toBe(second);
	});

	test('wraps prose after a trailing `detect-secrets` marker', async () => {
		const input =
			'const a = 1; // pragma: allowlist nextline secret\n// Independent prose that should wrap cleanly here.\nconst b = 2;\n';
		const options = { parser, plugins: [pluginTypeScript], printWidth: 30 };
		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			'const a = 1; // pragma: allowlist nextline secret\n// Independent prose that\n// should wrap cleanly here.\nconst b = 2;\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test.each(['all', 'full-line'] as const)(
		'prints comments inside ignored code once with `tsCommentWrap: %s`',
		async (tsCommentWrap) => {
			const input =
				'foo:\n// Comment 1\n// Comment 2\n// prettier-ignore\nfor (;;) { break foo; }\n';
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
			};
			const output = await format(input, options);

			expect(output).toBe(input);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('keeps the cursor after the last word of a converted directive', async () => {
		const input = '// v8 ignore start|\nfoo();\n';
		const { cursorOffset, formatted } = await formatWithCursor(
			input.replace('|', ''),
			{
				parser,
				plugins: [pluginTypeScript],
				cursorOffset: input.indexOf('|'),
			}
		);

		expect(formatted).toBe('/* v8 ignore start */\nfoo();\n');
		expect(cursorOffset).toBe(formatted.indexOf(' */'));
	});

	test.each([
		{
			directive: '`@ts-expect-error`',
			input: 'const choice = isReady // prefer the cached result\n\t? /* @ts-expect-error */\n\t\tfoo\n\t: bar;\n',
		},
		{
			directive: '`node:coverage ignore next`',
			input: 'const choice = isReady // prefer the cached result\n\t? /* node:coverage ignore next */\n\t\tfoo\n\t: bar;\n',
		},
		{
			directive: '`cspell:disable-next-line` in an array',
			input: 'const foo = [ /* cspell:disable-next-line */\n\t1,\n\t"misspeling", // Comment\n];\n',
			output: 'const foo = [\n\t/* cspell:disable-next-line */ 1,\n\t"misspeling", // Comment\n];\n',
		},
		{
			directive: 'a multi-line `cspell:disable-next-line`',
			input: 'switch (\n\tfoo\n\t/*\n\t * explanation                  \n\t * cspell:disable-next-line */\n) {\n\tcase 1: // one\n\t\tbreak;\n}\n',
			output: 'switch (foo) {\n\t/*\n\t * explanation\n\t * cspell:disable-next-line */\n\tcase 1: // one\n\t\tbreak;\n}\n',
		},
		{
			directive: '`cspell:disable-next-line` at the end of the file',
			input: '/*\n * cspell:disable-next-line        \n */\n',
			output: '/*\n * cspell:disable-next-line\n */\n',
		},
		{
			directive: '`eslint-disable-line`',
			input: 'const result = // reads the value\n\tsomeFunction(argumentNumberOne, argumentNumberTwo, argumentNumberThree); // eslint-disable-line no-undef\n',
		},
		{
			directive: '`cspell:disable-line`',
			input: 'const result = // reads the value\n\tsomeFunction(argumentNumberOne, argumentNumberTwo, argumentNumberThree); // cspell:disable-line\n',
		},
		{
			directive: '`eslint-disable-next-line`',
			input: 'const choice = isReady // prefer the cached result\n\t? /* eslint-disable-next-line no-undef */\n\t\tfoo\n\t: bar;\n',
		},
		{
			directive: '`@ts-ignore` before an ESLint directive',
			input: 'const x =\n\t1\n\t/* @ts-ignore */\n\t// note\n\t+\n\t// eslint-disable-next-line no-undef\n\tmissing;\n',
			output: 'const x =\n\t1 +\n\t/* @ts-ignore */\n\t// note\n\t// eslint-disable-next-line no-undef\n\tmissing;\n',
		},
		{
			directive: '`eslint-disable-line` with `cspell:disable-next-line`',
			input: 'switch (\n\tfoo\n\t/* eslint-disable-line no-undef -- cspell:disable-next-line */\n) {\n\tcase misspeling: // one\n\t\tbreak;\n}\n',
			output: 'switch (foo) {\n\t/* eslint-disable-line no-undef -- cspell:disable-next-line */\n\tcase misspeling: // one\n\t\tbreak;\n}\n',
		},
		{
			directive: '`cspell:disable-next-line`',
			input: 'switch (\n\tfoo\n\t/* cspell:disable-next-line */\n) {\n\tcase 1: // one\n\t\tbreak;\n}\n',
			output: 'switch (foo) {\n\t/* cspell:disable-next-line */\n\tcase 1: // one\n\t\tbreak;\n}\n',
		},
	])(
		'matches Prettier’s placement of $directive and nearby code',
		async ({ input, output: expected = input }) => {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				useTabs: true,
				tabWidth: 4,
				trailingComma: 'es5' as const,
			};
			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(expected);
			expect(output).toBe(expected);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test.each([
		{
			placement: 'inside an empty object',
			input: 'foo({\n  /** Short note. */\n}, bar); // eslint-disable-line no-undef\n',
			first: 'foo({/** Short note. */}, bar); // eslint-disable-line no-undef\n',
		},
		{
			placement: 'inside an empty array',
			input: '/* eslint-disable-next-line no-undef */\nfoo([\n  /** Short note. */\n], bar);\n',
			first: '/* eslint-disable-next-line no-undef */\nfoo([/** Short note. */], bar);\n',
		},
		{
			placement: 'inside a block comment',
			input: 'switch (foo) {\n  default:\n    bar()\n    // eslint-disable-next-line no-undef\n    ; /**\n     * baz\n     */\n}\n',
			first: 'switch (foo) {\n  default:\n    bar(); /**\n    // eslint-disable-next-line no-undef\n   * baz\n   */\n}\n',
		},
		{
			placement: 'across a switch label',
			input: 'switch (foo) {\n  default /* note */:\n    // The fallback runs when none of the other branches match the value.\n    bar();\n}\n',
			first: 'switch (foo) {\n  default:\n    /* note */ // The fallback runs when none of the other branches match the value.\n    bar();\n}\n',
			second: 'switch (foo) {\n  default: // The fallback runs when none of the other branches match the value.\n    /* note */ bar();\n}\n',
		},
		{
			placement: 'across an import specifier list',
			input: "import { foo, bar\n/** note */\n} // eslint-disable-next-line import/no-unresolved\nfrom 'baz';\n",
			first: "import {\n  foo,\n  bar,\n  /** note */ // eslint-disable-next-line import/no-unresolved\n} from 'baz';\n",
			second: "import {\n  foo,\n  bar, // eslint-disable-next-line import/no-unresolved\n} from /** note */ 'baz';\n",
		},
		{
			placement: 'across a method signature',
			input: 'class Foo {\n  bar\n  // note\n  ()\n  // eslint-disable-line no-undef\n  {}\n}\n',
			first: 'class Foo {\n  bar() // note\n  {\n    // eslint-disable-line no-undef\n  }\n}\n',
			second: 'class Foo {\n  bar() {\n    // note\n    // eslint-disable-line no-undef\n  }\n}\n',
			converted:
				'class Foo {\n  bar() {\n    // note\n    /* eslint-disable-line no-undef */\n  }\n}\n',
		},
		{
			placement: 'before a non-empty method body',
			input: 'class Foo {\n  [missing]\n  // note\n  ()\n  // eslint-disable-line no-undef\n  {\n    bar();\n  }\n}\n',
			first: 'class Foo {\n  [missing]() // note\n  {\n    // eslint-disable-line no-undef\n    bar();\n  }\n}\n',
			second: 'class Foo {\n  [missing]() {\n    // note\n    // eslint-disable-line no-undef\n    bar();\n  }\n}\n',
			converted:
				'class Foo {\n  [missing]() {\n    // note\n    /* eslint-disable-line no-undef */\n    bar();\n  }\n}\n',
		},
		{
			placement: 'across a semicolon',
			input: 'foo(bar)\n// cspell:disable-next-line\n;\n// Skip the spelling check for the word fooobar in this paragraph.\n',
			first: 'foo(bar);\n// cspell:disable-next-line\n// Skip the spelling check for the word fooobar in this paragraph.\n',
		},
		{
			placement: 'across a comma',
			input: 'foo(\n  bar\n  // cspell:disable-next-line\n  ,\n  // Skip the spelling check for the word fooobar in this paragraph.\n  baz\n);\n',
			first: 'foo(\n  bar,\n  // cspell:disable-next-line\n  // Skip the spelling check for the word fooobar in this paragraph.\n  baz,\n);\n',
		},
	])(
		'preserves comment order and directive targets $placement',
		async ({ converted, first, input, second }) => {
			for (const tsCommentWrap of ['all', 'full-line', 'none'] as const) {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 40,
					singleQuote: true,
					tsCommentWrap,
				};
				const passes = [first];

				if (second) {
					passes.push(second);
				}

				if (converted && tsCommentWrap !== 'none') {
					passes.push(converted);
				}

				let output = input;

				for (const expected of passes) {
					output = await format(output, options);

					expect(output).toBe(expected);
				}

				await expect(format(output, options)).resolves.toBe(output);
			}
		}
	);

	test('preserves the target of `@ts-ignore` inside ignored code', async () => {
		const unwrapped = `// prettier-ignore
foo( 1 /* @ts-ignore */ );
// eslint-disable-next-line no-undef
bar(missing);
`;
		const expected = unwrapped.replace(
			'// prettier-ignore',
			'/* prettier-ignore */'
		);
		const settings = { parser, plugins: [pluginTypeScript] };

		for (const input of [unwrapped, unwrapped.replace(');', ')\n;')]) {
			await expect(
				format(input, { ...settings, tsCommentWrap: 'none' })
			).resolves.toBe(unwrapped);

			for (const tsCommentWrap of ['all', 'full-line'] as const) {
				const options = { ...settings, tsCommentWrap };

				await expect(format(input, options)).resolves.toBe(expected);
				await expect(format(expected, options)).resolves.toBe(expected);
			}
		}
	});

	test('protects prose printed below a relocated next-line directive', async () => {
		const prose =
			'// Skip the spelling check for the word fooobar in this paragraph.';
		const input = `switch (
	value
	/* cspell:disable-next-line */
) {
	${prose}
	case 1:
		${prose}
		break;
}
`;
		const unwrapped = `switch (value) {
	/* cspell:disable-next-line */
	${prose}
	case 1:
		${prose}
		break;
}
`;
		const expected = `switch (value) {
	/* cspell:disable-next-line */
	${prose}
	case 1:
		// Skip the spelling check for
		// the word fooobar in this
		// paragraph.
		break;
}
`;
		const settings = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 40,
			useTabs: true,
			tabWidth: 4,
		};

		await expect(
			format(input, { ...settings, tsCommentWrap: 'none' })
		).resolves.toBe(unwrapped);

		for (const tsCommentWrap of ['all', 'full-line'] as const) {
			const options = { ...settings, tsCommentWrap };

			await expect(format(input, options)).resolves.toBe(expected);
			await expect(format(expected, options)).resolves.toBe(expected);
		}
	});

	test('keeps array entries on the lines covered by TypeScript suppressions', async () => {
		const inputWithLineComment =
			'const sizes = [\n\t// @ts-expect-error -- the entries are numbers\n\t// note\n\t16, 24, 32, 48,\n];\n';
		const inputWithBlockComment =
			'const sizes = [\n\t/* @ts-expect-error */\n\t// sizes\n\t16, // small\n\t24,\n\t32,\n];\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			useTabs: true,
			tabWidth: 4,
			printWidth: 52,
			trailingComma: 'es5' as const,
		};

		await expect(format(inputWithLineComment, options)).resolves.toBe(
			inputWithLineComment
		);
		await expect(format(inputWithBlockComment, options)).resolves.toBe(
			inputWithBlockComment
		);
	});

	test('keeps both directives in an array when moving prose would change their targets', async () => {
		const input =
			'const x = [\n\t// oxlint-disable-next-line x\n\t1, 22, 33, // note\n\t44, 55,\n\t// @ts-ignore\n\t66,\n];\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			useTabs: true,
			tabWidth: 4,
			printWidth: 60,
			trailingComma: 'es5' as const,
		};
		const output = await format(input, options);

		expect(output).toBe(
			'const x = [\n\t// oxlint-disable-next-line x\n\t1,\n\t22,\n\t33, // note\n\t44,\n\t55,\n\t// @ts-ignore\n\t66,\n];\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('moves independent prose before a directive with another sibling', async () => {
		const input =
			'function f() {\n  foo(); // note\n  // eslint-disable-next-line no-console\n  // console.log(a);\n}\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);

		expect(output).toBe(
			'function f() {\n  // note\n  foo();\n  // eslint-disable-next-line no-console\n  // console.log(a);\n}\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('moves trailing prose without converting a directive before a switch closes', async () => {
		const input =
			'switch (a) {\n  case b: foo(); // note\n  // @ts-ignore\n}\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);
		const second = await format(output, options);

		expect(output).toBe(
			'switch (a) {\n  case b:\n    foo(); // note\n  // @ts-ignore\n}\n'
		);
		expect(second).toBe(
			'switch (a) {\n  case b:\n    // note\n    foo();\n  // @ts-ignore\n}\n'
		);
		await expect(format(second, options)).resolves.toBe(second);
	});

	test('keeps trailing comments beside a TypeScript suppression', async () => {
		const withProse =
			'render(/* @ts-expect-error */ props); // Pass the original props through because the renderer still reads the legacy fields\n';
		const withDirective =
			'foo(); /* @ts-expect-error */ // eslint-disable-line no-undef\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const prose = await format(withProse, options);
		const directive = await format(withDirective, options);

		expect(prose).toBe(withProse);
		expect(directive).toBe(withDirective);
		await expect(format(prose, options)).resolves.toBe(prose);
		await expect(format(directive, options)).resolves.toBe(directive);
	});

	test('moves unrelated prose around adjacent lint suppressions', async () => {
		const input =
			'one(); // first unrelated note\n\nfoo(); /* eslint-disable-line no-undef */ // oxlint-disable-line no-undef\n\nthree(); // third unrelated note\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);

		expect(output).toBe(
			'// first unrelated note\none();\n\nfoo(); /* eslint-disable-line no-undef */ // oxlint-disable-line no-undef\n\n// third unrelated note\nthree();\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test.each([
		{
			position: 'before',
			input: 'start(); // unrelated\n\nswitch (foo) {\n\t/* cspell:disable-next-line */\n\tcase 1: // one\n\t\tbreak;\n}\n',
			output: '// unrelated\nstart();\n\nswitch (foo) {\n\t/* cspell:disable-next-line */\n\tcase 1: // one\n\t\tbreak;\n}\n',
		},
		{
			position: 'after',
			input: 'const rows = [\n\t{\n\t\trun() {\n\t\t\tconst choice = isReady // prefer it\n\t\t\t\t? /* @ts-expect-error */\n\t\t\t\t\tfoo\n\t\t\t\t: bar;\n\t\t},\n\t},\n\t{\n\t\trun() {\n\t\t\tstop(); // unrelated\n\t\t},\n\t},\n];\n',
			output: 'const rows = [\n\t{\n\t\trun() {\n\t\t\tconst choice = isReady // prefer it\n\t\t\t\t? /* @ts-expect-error */\n\t\t\t\t\tfoo\n\t\t\t\t: bar;\n\t\t},\n\t},\n\t{\n\t\trun() {\n\t\t\t// unrelated\n\t\t\tstop();\n\t\t},\n\t},\n];\n',
		},
	])(
		'moves unrelated prose $position a statement with a suppression',
		async ({ input, output: expected }) => {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tabWidth: 4,
				useTabs: true,
			};
			const output = await format(input, options);

			expect(output).toBe(expected);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('converts a directive when the trailing comment must stay in place', async () => {
		const input =
			'const total =\n\t// eslint-disable-next-line no-undef\n\tcompute(firstArgumentName, { alpha, beta }, (value) => (value ? 1 : 2222222)); // note\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			tabWidth: 4,
			useTabs: true,
			trailingComma: 'es5' as const,
		};
		const output = await format(input, options);

		expect(output).toBe(
			'const total =\n\t/* eslint-disable-next-line no-undef */\n\tcompute(firstArgumentName, { alpha, beta }, (value) =>\n\t\tvalue ? 1 : 2222222\n\t); // note\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('moves unrelated prose when one comment affects two suppressions', async () => {
		const input =
			'one(); // unrelated\n\nconst x =\n\t// @ts-expect-error\n\t// The types lag behind\n\tisReady // prefer the cached result\n\t\t? foo\n\t\t: /* cspell:disable-next-line */\n\t\t\tbar;\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			tabWidth: 4,
			useTabs: true,
		};
		const output = await format(input, options);

		expect(output).toBe(
			'// unrelated\none();\n\nconst x =\n\t/* @ts-expect-error */\n\t// The types lag behind\n\tisReady // prefer the cached result\n\t\t? foo\n\t\t: /* cspell:disable-next-line */\n\t\t\tbar;\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test.each([
		{
			subject: 'a declaration',
			input: 'one(); // unrelated\n\ntwo(); // also unrelated\n\nconst total =\n\t// eslint-disable-next-line no-undef\n\tcompute(firstArgumentName, { alpha, beta }, (value) =>\n\t\tvalue // inner\n\t\t\t? 1\n\t\t\t: 2222222\n\t); // note\n',
			output: '// unrelated\none();\n\n// also unrelated\ntwo();\n\nconst total =\n\t/* eslint-disable-next-line no-undef */\n\tcompute(firstArgumentName, { alpha, beta }, (value) =>\n\t\tvalue // inner\n\t\t\t? 1\n\t\t\t: 2222222\n\t); // note\n',
		},
		{
			subject: 'a call with a leading directive',
			input: 'one(); // unrelated\n\ntwo(); // also unrelated\n\n// eslint-disable-next-line no-undef\ncompute(firstArgumentName, { alpha, beta }, (value) =>\n\tvalue // inner\n\t\t? 1\n\t\t: 2222222\n); // note\n',
			output: '// unrelated\none();\n\n// also unrelated\ntwo();\n\n/* eslint-disable-next-line no-undef */\ncompute(firstArgumentName, { alpha, beta }, (value) =>\n\tvalue // inner\n\t\t? 1\n\t\t: 2222222\n); // note\n',
		},
		{
			subject: 'a nested callback',
			input: 'one(); // unrelated\n\ncompute(firstArgumentName, { alpha, beta }, (value) =>\n\ttransform(value, () => {\n\t\t// @ts-expect-error\n\t\tregister(value, missingName, anotherArgument, yetAnotherArgument, last);\n\t})\n); // note\n',
			output: '// unrelated\none();\n\ncompute(firstArgumentName, { alpha, beta }, (value) =>\n\ttransform(value, () => {\n\t\t/* @ts-expect-error */\n\t\tregister(value, missingName, anotherArgument, yetAnotherArgument, last);\n\t})\n); // note\n',
		},
		{
			subject: 'a call with a leading annotation',
			input: 'one(); // unrelated\n\n// @ts-expect-error\n/* @__PURE__ */ compute(missingName, { alpha, beta }, (value) =>\n\tvalue ? 1 : 22222222222222222222\n); // note\n',
			output: '// unrelated\none();\n\n/* @ts-expect-error */\n/* @__PURE__ */ compute(missingName, { alpha, beta }, (value) =>\n\tvalue ? 1 : 22222222222222222222\n); // note\n',
		},
		{
			subject: 'a call with a trailing block comment',
			input: 'one(); // unrelated\n\n// @ts-expect-error\ncompute(missingName, { alpha, beta }, (value) =>\n\tvalue ? 1 : 22222222222222222222\n); /* x */ // note\n',
			output: '// unrelated\none();\n\n/* @ts-expect-error */\ncompute(missingName, { alpha, beta }, (value) =>\n\tvalue ? 1 : 22222222222222222222\n); /* x */ // note\n',
		},
		{
			subject: 'an exported declaration',
			input: 'one(); // unrelated\n\n// @ts-expect-error\nexport const total = compute(firstArgumentName, { alpha, beta }, (value) => (value ? 1 : 2222222)); // note\n',
			output: '// unrelated\none();\n\n/* @ts-expect-error */\nexport const total = compute(firstArgumentName, { alpha, beta }, (value) =>\n\tvalue ? 1 : 2222222\n); // note\n',
		},
		{
			subject: 'a chained call',
			input: 'one(); // before\n\nrun(() => {\n\tstart();\n}) // note\n\t.then(() => {\n\t\t// @ts-expect-error\n\t\tregister(\n\t\t\tvalue,\n\t\t\tmissingName,\n\t\t\tanotherArgument,\n\t\t\tyetAnotherArgument,\n\t\t\tlastOne1\n\t\t);\n\t});\n',
			output: '// before\none();\n\nrun(() => {\n\tstart();\n}) // note\n\t.then(() => {\n\t\t/* @ts-expect-error */\n\t\tregister(\n\t\t\tvalue,\n\t\t\tmissingName,\n\t\t\tanotherArgument,\n\t\t\tyetAnotherArgument,\n\t\t\tlastOne1\n\t\t);\n\t});\n',
		},
		{
			subject: 'a call with independent statements in a callback',
			input: 'one(); // before\n\n// @ts-expect-error\ncompute(missingName, { alpha, beta }, (value) =>\n\ttransform(value, () => {\n\t\tstart(); // unrelated\n\t\tstop(); // also\n\t})\n); // note\n',
			output: '// before\none();\n\n/* @ts-expect-error */\ncompute(missingName, { alpha, beta }, (value) =>\n\ttransform(value, () => {\n\t\t// unrelated\n\t\tstart();\n\t\t// also\n\t\tstop();\n\t})\n); // note\n',
		},
		{
			subject: 'a declaration below its export keyword',
			input: 'one(); // before\n\n// @ts-expect-error\nexport\nconst total = compute(firstArgumentName, { alpha, beta }, (value) =>\n\tvalue ? 1 : 2222222\n); // note\n',
			output: '// before\none();\n\n/* @ts-expect-error */\nexport const total = compute(firstArgumentName, { alpha, beta }, (value) =>\n\tvalue ? 1 : 2222222\n); // note\n',
		},
	])(
		'preserves suppressions in $subject',
		async ({ input, output: expected }) => {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tabWidth: 4,
				useTabs: true,
				trailingComma: 'es5' as const,
			};
			const output = await format(input, options);

			expect(output).toBe(expected);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('moves prose and converts a directive after a block suppression', async () => {
		const input =
			'/* $FlowFixMe[incompatible-type] The generated types lag behind the runtime\n * values. */\nfoo();\n\nbar(); // note\n\n// eslint-disable-next-line no-undef\nbaz();\n';
		const options = { parser, plugins: [pluginTypeScript] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			'/*\n * $FlowFixMe[incompatible-type] The generated types lag behind the runtime\n * values.\n */\nfoo();\n\n// note\nbar();\n\n/* eslint-disable-next-line no-undef */\nbaz();\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('wraps unrelated prose when an array must keep its comments in place', async () => {
		const input =
			'start(); // Start the worker only after the configuration has loaded and every listener is attached\n\nconst sizes = [\n\t// eslint-disable-next-line no-magic-numbers\n\t16, 24, 32, 48,\n\t64, // large\n];\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			useTabs: true,
			tabWidth: 4,
			trailingComma: 'es5' as const,
		};
		const output = await format(input, options);

		expect(output).toBe(
			'// Start the worker only after the configuration has loaded and every listener\n// is attached\nstart();\n\nconst sizes = [\n\t// eslint-disable-next-line no-magic-numbers\n\t16,\n\t24,\n\t32,\n\t48,\n\t64, // large\n];\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps a trailing directive that would change an earlier suppression', async () => {
		const input =
			'const sizes = [\n\t/* eslint-disable-next-line no-magic-numbers */\n\t16,\n\t24,\n\n\t32 // eslint-disable-line no-magic-numbers\n];\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			useTabs: true,
			tabWidth: 4,
			trailingComma: 'none' as const,
		};

		await expect(format(input, options)).resolves.toBe(input);
	});

	test.each(['all', 'full-line'] as const)(
		'preserves prose when reflow would extend a suppression with `%s` wrapping',
		async (tsCommentWrap) => {
			const input =
				'const sizes = [\n\t// These are the icon sizes that designers specified in the original specification document.\n\t/* @ts-expect-error */\n\t16, 24, 32, 48,\n];\n';
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
				useTabs: true,
				tabWidth: 4,
				trailingComma: 'es5' as const,
			};
			const output = await format(input, options);

			expect(output).toBe(
				'const sizes = [\n\t// These are the icon sizes that designers specified in the original specification document.\n\t/* @ts-expect-error */\n\t16,\n\t24, 32, 48,\n];\n'
			);
			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(output);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test.each(['all', 'full-line'] as const)(
		'keeps a numeric list under one suppression with `%s` wrapping',
		async (tsCommentWrap) => {
			const input =
				'const sizes = [\n\t// eslint-disable-next-line no-magic-numbers -- icon sizes in the spec file\n\t16, 24, 32, 48,\n];\n';
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
				useTabs: true,
				tabWidth: 4,
				trailingComma: 'es5' as const,
			};
			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(input);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('turns ESLint and Oxlint range and configuration directives into block comments', async () => {
		const options = {
			parser,
			plugins: [pluginTypeScript],
		};

		const output = await format(
			'// eslint-disable no-console\nconsole.log(foo); // eslint-enable\n// oxlint-disable\nbar(); // oxlint-enable\n// global baz\nbaz = 1; // eslint no-undef: off\n',
			options
		);

		expect(output).toBe(
			'/* eslint-disable no-console */\nconsole.log(foo); // eslint-enable\n/* oxlint-disable */\nbar(); // oxlint-enable\n/* global baz */\nbaz = 1; // eslint no-undef: off\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps trailing directives as `//` where Prettier would join their lines', async () => {
		const options = {
			parser,
			plugins: [pluginTypeScript],
		};

		const output = await format(
			"foo(\n  'a', // @ts-expect-error\n  1,\n);\nbar(); // eslint-disable-line\n",
			options
		);

		expect(output).toBe(
			'foo(\n  "a", // @ts-expect-error\n  1,\n);\nbar(); // eslint-disable-line\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps trailing comments when converting directives with `full-line` wrapping', async () => {
		const input =
			'// eslint-disable-next-line no-undef\nfoo();\n\nbar(); // Comment\n';
		const options: Options = {
			parser,
			plugins: [pluginTypeScript],
			tsCommentWrap: 'full-line',
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			'/* eslint-disable-next-line no-undef */\nfoo();\n\nbar(); // Comment\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps comments right below a directive in place', async () => {
		const options = {
			parser,
			plugins: [pluginTypeScript],
		};
		const input =
			'/* eslint-disable-next-line\n  no-console */\nconsole.log(foo); // bar\n';
		const inputAfterTrailingDirective =
			'foo(); /* eslint-disable-next-line\n  no-console */\nconsole.log(bar); // baz\n';
		const inputInBlockComment = '/* foo\nbar */ baz(); // qux\n';

		await expect(format(input, options)).resolves.toBe(input);
		await expect(
			format(inputAfterTrailingDirective, options)
		).resolves.toBe(inputAfterTrailingDirective);
		await expect(format(inputInBlockComment, options)).resolves.toBe(
			inputInBlockComment
		);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test.each([
			{
				input: '/** v8 ignore next */\nfoo(); // bar\n',
				printWidth: 18,
				subject: 'in JSDoc directly above a statement',
			},
			{
				input: '/* v8 ignore next */\nfoo(); // bar\n',
				subject: 'in a block comment directly above a statement',
			},
			{
				input: 'const foo = [\n  /* v8 ignore next */\n  <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n',
				printWidth: 41,
				subject: 'directly above a JSX element',
			},
		])(
			'keeps a coverage hint $subject',
			async ({ input, printWidth = 80 }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(input);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each(
			[
				{
					input: '/* v8 ignore next */\n\nfoo(); // bar\n',
					output: '/* v8 ignore next */\n\nfoo(); // bar\n',
					subject: 'a coverage hint across a blank line',
				},
				{
					input: '// c8 ignore next\n\nfoo(); // bar\n',
					output: '/* c8 ignore next */\n\nfoo(); // bar\n',
					subject: 'a `//` coverage hint across a blank line',
				},
				{
					input: '// eslint-disable-next-line no-console\n\nconsole.log(1); // foo\n',
					output: '/* eslint-disable-next-line no-console */\n\nconsole.log(1); // foo\n',
					subject:
						'an ESLint next-line directive across a blank line',
				},
				{
					input: "// @ts-expect-error\n\nconst foo: number = 'bar'; // baz\n",
					output: '/* @ts-expect-error */\n\nconst foo: number = "bar"; // baz\n',
					parsers: ['oxc-ts'],
					subject: 'a TypeScript suppression across a blank line',
					unwrapped:
						'// @ts-expect-error\n\nconst foo: number = "bar"; // baz\n',
				},
				{
					input: '/* v8 ignore next */\n\n// foo\nbar(); // baz\n',
					output: '/* v8 ignore next */\n\n// foo\nbar(); // baz\n',
					subject: 'a coverage hint and another comment',
				},
				{
					input: '/* v8 ignore start */\n\nfoo(); // bar\n/* v8 ignore stop */\n',
					output: '/* v8 ignore start */\n\n// bar\nfoo();\n/* v8 ignore stop */\n',
					subject: 'a coverage range hint across a blank line',
				},
				{
					input: '/* v8 ignore next */\n\nfoo(); // eslint-disable-line no-console\n',
					output: '/* v8 ignore next */\n\nfoo(); // eslint-disable-line no-console\n',
					subject:
						'a coverage hint across a blank line into block comments',
				},
				{
					input: '/* v8 ignore next */\n\n/* foo */ bar(); // baz\n',
					output: '/* v8 ignore next */\n\n/* foo */ bar(); // baz\n',
					subject: 'a coverage hint and an inline block comment',
				},
				{
					input: '/* v8 ignore next */\n\n/* istanbul ignore next */ foo(); // bar\n',
					output: '/* v8 ignore next */\n\n/* istanbul ignore next */ foo(); // bar\n',
					subject: 'a coverage hint and an inline coverage hint',
				},
				{
					input: 'const foo = [\n  /* v8 ignore next */\n\n  // eslint-disable-next-line\n  <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n',
					output: 'const foo = [\n  /* v8 ignore next */\n\n  // eslint-disable-next-line\n  <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n',
					printWidth: 41,
					subject: 'a coverage hint and a directive above JSX text',
				},
				{
					input: 'const foo = [\n  /* v8 ignore next */\n\n  /* fred */ <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n',
					output: 'const foo = [\n  /* v8 ignore next */\n\n  /* fred */ <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n',
					printWidth: 41,
					subject:
						'a coverage hint and an inline block comment above JSX text',
				},
			].filter(({ parsers = OXC_PARSER_NAMES }) =>
				parsers.includes(parser)
			)
		)(
			'formats trailing comments below $subject',
			async ({
				input,
				output: expectedOutput,
				printWidth = 80,
				unwrapped = input,
			}) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('moves adjacent trailing comments while preserving switch fall-through comments', async () => {
			const input = `foo(); // falls through
bar(); // baz qux

foo(); // other words
bar(); // baz qux

switch (foo) {
  case 0:
    baz(); // falls through
  case 1: // qux quux
    corge();
    break;
  case 2: {
    grault(); // falls through
  } // garply waldo
  default:
    fred();
}

switch (bar) {
  case 0:
    baz();
  case 1:
    qux();
  default: // Ordinary trailing comment
    quux();
}

// cspell:disable-next-line
plugh(); // xyzzy thud
`;
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`foo(); // falls through
// baz qux
bar();

// other words
foo();
// baz qux
bar();

switch (foo) {
  case 0:
    baz(); // falls through
  case 1: // qux quux
    corge();
    break;
  case 2: {
    grault(); // falls through
  } // garply waldo
  default:
    fred();
}

switch (bar) {
  case 0:
    baz();
  case 1:
    qux();
  default: // Ordinary trailing comment
    quux();
}

// cspell:disable-next-line
plugh(); // xyzzy thud
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test.each(['all', 'full-line'] as const)(
		'protects directive targets after touching comments with `tsCommentWrap: %s`',
		async (tsCommentWrap) => {
			const protectedCode = `/*
 * foo
 *//* eslint-disable-next-line no-console
 */
console.log(1); // bar

/*
 * baz
 *//* c8 ignore next
 */
// foo bar baz qux quux corge grault garply waldo fred
// eslint-disable-next-line no-console
console.log(2);
`;
			const input = `${protectedCode}
// independent prose must also wrap at the chosen width
foo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 32,
				tsCommentWrap,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);

			const output = await format(input, options);

			expect(output).toBe(`${protectedCode}
// independent prose must also
// wrap at the chosen width
foo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		}
	);

	test('keeps empty lines and trailing comments under next-line directives', async () => {
		const input = `/* cspell:disable-next-line */
//
const foo = 1; // typppo

// eslint-disable-next-line no-console
//
console.log(1); // bar
`;
		const options = { parser, plugins: [pluginTypeScript] };

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);

		const output = await format(input, options);

		expect(output).toBe(`/* cspell:disable-next-line */
//
const foo = 1; // typppo

/* eslint-disable-next-line no-console */
//
console.log(1); // bar
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps directives after empty comment lines under a suppression as written', async () => {
		const input = `foo(); // cspell:disable-next-line
//
// eslint-disable-next-line no-console
bar();

/* eslint-disable-next-line no-console */
//
//
// eslint-disable-next-line no-console
baz();

/* prettier-ignore */
//
// eslint-disable-next-line no-console
qux(  );
`;
		const options = { parser, plugins: [pluginTypeScript] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`foo(); // cspell:disable-next-line
//
// eslint-disable-next-line no-console
bar();

/* eslint-disable-next-line no-console */
//
//
// eslint-disable-next-line no-console
baz();

/* prettier-ignore */
//
// eslint-disable-next-line no-console
qux(  );
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('preserves suppressions and their targets in block comments', async () => {
		const input = `/* PLACEHOLDER sample text // ggignore
 * these ordinary words have room to wrap and keep flowing
 * wrod sample text // codespell:ignore wrod
 * fooo sample text CSpElL:disable-line
 * PLACEHOLDER sample text # ggignore
 * PLACEHOLDER sample text trufflehog:ignore
 * PLACEHOLDER sample text // pragma: allowlist secret
 * codespell:ignore-next-line wrod
 * wrod these words must stay on the original line
 * SpElL-ChEcKeR: disable-next
 * fooo these words must stay on the original line
 * nearby ordinary words also have room to wrap and keep flowing
 */
foo( );
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 30 };

		const output = await format(input, options);

		expect(output).toBe(`/* PLACEHOLDER sample text // ggignore
 * these ordinary words have room to wrap and keep flowing
 * wrod sample text // codespell:ignore wrod
 * fooo sample text CSpElL:disable-line
 * PLACEHOLDER sample text # ggignore
 * PLACEHOLDER sample text trufflehog:ignore
 * PLACEHOLDER sample text // pragma: allowlist secret
 * codespell:ignore-next-line wrod
 * wrod these words must stay on the original line
 * SpElL-ChEcKeR: disable-next
 * fooo these words must stay on the original line
 * nearby ordinary words also have room to wrap and keep flowing
 */
foo();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('preserves CSpell settings while wrapping nearby comments', async () => {
		const input = `// CSPELL::ignore wordone wordtwo wordthree wordfour
// Context for SpElL::words alpha beta gamma delta
// Ordinary words still wrap across comment lines
//
// SPELL-CHECKER:
// ignore anotherword
foo(); // cspell:disable
bar(); // cspell:enable

/* With SPELLCHECKER::ignoreRegExp /two  spaces and a long phrase/
 * Ordinary words still wrap across comment lines
 * Context for cspell:words alpha beta gamma delta */
baz();

/**
 * Ordinary words still wrap across comment lines
 * cspell:
 * words anotherword
 *
 * - Context for cspell:words alpha beta gamma delta
 *   Ordinary words still wrap across comment lines
 * @param value Context for spell:ignore alpha beta gamma delta
 *     Ordinary words still wrap across comment lines
 * @returns LocalWords: neologism anotherword thirdword
 */
qux();

/**
 * @see cspell:includeRegExp
 *     /two  spaces/
 */
quux();

foo(); /* cspell:words alpha */ // bettalongword
bar(); /* cspell:words alpha */ // global anotherword
baz(); // Ordinary trailing note

// global foo -- cspell:ignoreRegExp /foo  bar/
corge();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 36 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output)
			.toBe(`// CSPELL::ignore wordone wordtwo wordthree wordfour
// Context for SpElL::words alpha beta gamma delta
// Ordinary words still wrap across
// comment lines
//
// SPELL-CHECKER:
// ignore anotherword
foo(); // cspell:disable
bar(); // cspell:enable

/* With SPELLCHECKER::ignoreRegExp /two  spaces and a long phrase/
 * Ordinary words still wrap across comment lines
 * Context for cspell:words alpha beta gamma delta */
baz();

/**
 * Ordinary words still wrap across comment lines
 * cspell:
 * words anotherword
 *
 * - Context for cspell:words alpha beta gamma delta
 *   Ordinary words still wrap across comment lines
 * @param value Context for spell:ignore alpha beta gamma delta
 *     Ordinary words still wrap across comment lines
 * @returns LocalWords: neologism anotherword thirdword
 */
qux();

/**
 * @see cspell:includeRegExp
 *     /two  spaces/
 */
quux();

foo(); /* cspell:words alpha */ // bettalongword
bar(); /* cspell:words alpha */ // global anotherword
// Ordinary trailing note
baz();

// global foo -- cspell:ignoreRegExp /foo  bar/
corge();
`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('keeps ineligible ESLint configurations from converting after wrapping', async () => {
			const input = `// global foo bar baz qux -- cspell:ignoreRegExp
foo(bar, baz, qux);

// eslint-env node -- cspell:includeRegExp
quux();

// global foo bar baz qux -- */
corge();

[
  // global foo
];

grault(); // global foo bar -- cspell:includeRegExp

// foo has a global scope and can wrap
garply();

// global foo
waldo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 20,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output)
				.toBe(`// global foo bar baz qux -- cspell:ignoreRegExp
foo(bar, baz, qux);

// eslint-env node -- cspell:includeRegExp
quux();

// global foo bar baz qux -- */
corge();

[
  // global foo
];

grault(); // global foo bar -- cspell:includeRegExp

// foo has a global
// scope and can
// wrap
garply();

/* global foo */
waldo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test.each([
			{
				input: `// eslint no-alert: "off"
// @ts-expect-error
// Prose here.
// eslint no-console: "off", no-alert: "off", no-debugger: "off", no-restricted-globals: "off"
// The call below logs a warning, which these settings allow in every environment we support.
foo();
`,
				output: `/* eslint no-alert: "off" */
/* @ts-expect-error */
// Prose here.
// eslint no-console: "off", no-alert: "off", no-debugger: "off", no-restricted-globals: "off"
// The call below logs a warning, which these settings allow in every environment we support.
foo();
`,
				subject: 'a long ESLint setting',
			},
			{
				input: `// @ts-expect-error

// eslint no-console: "off"
// The call below logs a warning, which the setting allows in every environment we support.
foo();
`,
				output: `/* @ts-expect-error */

// eslint no-console: "off"
// The call below logs a warning, which the setting allows in every environment we support.
foo();
`,
				subject: 'an ESLint setting above prose',
			},
			{
				input: `// @ts-expect-error

// The call below reads two browser objects, which the comment below declares for every build.
// global windowObject, documentObject
foo();
`,
				output: `/* @ts-expect-error */

// The call below reads two browser objects, which the comment below declares for every build.
// global windowObject, documentObject
foo();
`,
				subject: 'a `global` comment below prose',
			},
			{
				input: `// @ts-expect-error

// The cache below is shared by every request in the process, so
// global state survives between calls.
foo();
`,
				output: `/* @ts-expect-error */

// The cache below is shared by every request in the process, so
// global state survives between calls.
foo();
`,
				subject: 'prose that starts with `global`',
			},
		])(
			'keeps $subject as written below a TypeScript suppression',
			async ({ input, output: expectedOutput }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 80,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: '// @ts-expect-error\n\u00A0\n// global foo\nfoo();\n',
				output: '/* @ts-expect-error */\n// global foo\nfoo();\n',
				subject: 'across a line with a no-break space',
				unwrapped: '// @ts-expect-error\n// global foo\nfoo();\n',
			},
			{
				input: '// @ts-expect-error\n\t\u3000 \n// global foo\nfoo();\n',
				output: '/* @ts-expect-error */\n// global foo\nfoo();\n',
				subject: 'across an ideographic space line',
				unwrapped: '// @ts-expect-error\n// global foo\nfoo();\n',
			},
			{
				input: '// @ts-expect-error\n\n// global foo\nfoo();\n',
				output: '/* @ts-expect-error */\n\n// global foo\nfoo();\n',
				subject: 'across a blank line',
			},
			{
				input: '/// @ts-expect-error\n\n// global foo\nfoo();\n',
				subject: 'after a `///` suppression',
			},
			{
				input: '/* @ts-expect-error */\n\n// global foo\nfoo();\n',
				subject: 'after a one-line block suppression',
			},
			{
				input: '/*\n * @ts-expect-error */\n\n// global foo\nfoo();\n',
				subject: 'after a multi-line block suppression',
			},
			{
				input: 'bar(); // @ts-expect-error\n\n// global foo\nfoo();\n',
				subject: 'after a trailing suppression',
			},
			{
				filepath: 'bar.tsx',
				input: `const bar = (
  <div>
    {/* @ts-expect-error */

    // global foo
    foo()}
  </div>
);
`,
				output: `const bar = (
  <div>
    {
      /* @ts-expect-error */

      // global foo
      foo()
    }
  </div>
);
`,
				subject: 'after a suppression in a JSX expression container',
				unwrapped: `const bar = (
  <div>
    {
      /* @ts-expect-error */

      // global foo
      foo()
    }
  </div>
);
`,
			},
			{
				input: 'const bar = "// @ts-ignore";\n// global foo\nfoo();\n',
				output: 'const bar = "// @ts-ignore";\n/* global foo */\nfoo();\n',
				subject: 'past a suppression in a string',
			},
			{
				input: 'const bar = `baz\n// @ts-ignore`;\n// global foo\nfoo();\n',
				output: 'const bar = `baz\n// @ts-ignore`;\n/* global foo */\nfoo();\n',
				subject: 'past a suppression in template text',
			},
		])(
			'matches TypeScript’s suppression scan $subject',
			async ({
				filepath,
				input,
				output: expectedOutput = input,
				unwrapped = input,
			}) => {
				const options = {
					filepath,
					parser,
					plugins: [pluginTypeScript],
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('keeps trailing suppressions on the same code', async () => {
			const input = `// Reports the number of records processed from each source and includes the details from the original batch.
console.log(\`Processed \${count} records from \${source}\`, details); // eslint-disable-line no-console
console.log(\`Processed \${count} records from \${source}\`, details); // oxlint-disable-line no-console
console.log(\`Processed \${count} records from \${source}\`, details); // gitleaks:allow
console.log(\`Processed \${count} records from \${source}\`, details); // NOSONAR
console.log(1); // eslint-disable-line no-console
console.log(2); // gitleaks:allow

console.log(
  "Processed every record returned by the query and retained the details from the original batch",
  details,
); // eslint-disable-line semi
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 80,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output)
				.toBe(`// Reports the number of records processed from each source and includes the
// details from the original batch.
console.log(\`Processed \${count} records from \${source}\`, details); // eslint-disable-line no-console
console.log(\`Processed \${count} records from \${source}\`, details); // oxlint-disable-line no-console
console.log(\`Processed \${count} records from \${source}\`, details); // gitleaks:allow
console.log(\`Processed \${count} records from \${source}\`, details); // NOSONAR
console.log(1); // eslint-disable-line no-console
console.log(2); // gitleaks:allow

console.log(
  "Processed every record returned by the query and retained the details from the original batch",
  details,
); // eslint-disable-line semi
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps trailing coverage hints on lines with a Gitleaks suppression', async () => {
			const input = `console.log("just a sample value", /* gitleaks:allow */ details); // c8 ignore file
console.log("sample value", /* fixture note gitleaks:allow */ details); // c8 ignore file
console.log(\`Processed \${count} records from \${source}\`, details); // c8 ignore file
// gitleaks:allow
foo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 80,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(input);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
		});

		test('keeps trailing comments in place at coverage range boundaries', async () => {
			const [start, stop] = ['start', 'stop'];
			const input = `// Counts the records from every source so the summary can report the totals.
const x = foo(bar, baz); // c8 ignore ${start}
const y = 2;
// c8 ignore ${stop}
const z = foo(bar, baz); // v8 ignore ${start}
console.log(x, y);
/* v8 ignore ${stop} */ console.log(x, z); // eslint-enable no-console
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 43,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};
			const wideOptions = { ...options, printWidth: 70 };
			const wideReferenceOptions = {
				...referenceOptions,
				printWidth: 70,
			};

			const output = await format(input, options);
			const wideOutput = await format(input, wideOptions);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// Counts the records from every source so
// the summary can report the totals.
const x = foo(bar, baz); // c8 ignore ${start}
const y = 2;
/* c8 ignore ${stop} */
const z = foo(bar, baz); // v8 ignore ${start}
console.log(x, y);
/* v8 ignore ${stop} */ console.log(x, z); // eslint-enable no-console
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
			expect(wideOutput)
				.toBe(`// Counts the records from every source so the summary can report the
// totals.
const x = foo(bar, baz); // c8 ignore ${start}
const y = 2;
/* c8 ignore ${stop} */
const z = foo(bar, baz); // v8 ignore ${start}
console.log(x, y);
/* v8 ignore ${stop} */ console.log(x, z); // eslint-enable no-console
`);
			await expect(format(wideOutput, wideOptions)).resolves.toBe(
				wideOutput
			);
			await expect(format(input, wideReferenceOptions)).resolves.toBe(
				wideOutput
			);
			await expect(
				format(wideOutput, wideReferenceOptions)
			).resolves.toBe(wideOutput);
		});

		test.each([
			{
				input: `// @ts-expect-error
// The literal is deliberately a number.
const result = takesString(12345, otherArgument + otherArgument); // c8 ignore next

// Reports the result, which the coverage hint excludes from the totals in every run.
foo(result); // c8 ignore next
`,
				output: `/* @ts-expect-error */
// The literal is deliberately a number.
const result = takesString(12345, otherArgument + otherArgument); // c8 ignore next

// Reports the result, which the coverage hint excludes from the totals in every run.
foo(result); // c8 ignore next
`,
				subject: 'below a suppression',
			},
			{
				input: `/* c8 ignore next 2 */
if (!x) throw new Error("x");
const result = takesString("12345", otherArgument + otherArgument + otherA); // @ts-ignore

// Reports the result, which the suppression covers even when the declaration changes.
foo(result); // @ts-ignore
`,
				subject: 'in a counted coverage range',
			},
			{
				input: `// @ts-expect-error
// The literal is deliberately a number.
const result = takesString(
  12345,
  otherArgument + otherArgument,
) // c8 ignore next

foo( result ) // c8 ignore next
`,
				output: `/* @ts-expect-error */
// The literal is deliberately a number.
const result = takesString(12345, otherArgument + otherArgument); // c8 ignore next

foo(result); // c8 ignore next
`,
				subject: 'after Prettier rewrites it',
				unwrapped: `// @ts-expect-error
// The literal is deliberately a number.
const result = takesString(12345, otherArgument + otherArgument); // c8 ignore next

foo(result); // c8 ignore next
`,
			},
			{
				input: 'const result = cond // plain comment\n  ? a\n  : b; // @ts-ignore\n',
				printWidth: 36,
				subject: 'on a conditional at width 36',
			},
			{
				input: 'const result = cond // plain comment\n  ? a\n  : b; // @ts-ignore\n',
				printWidth: 44,
				subject: 'on a conditional at width 44',
			},
			{
				input: 'foo(\n  bar, // c8 ignore next\n  baz,\n); // eslint-disable-line no-console\n',
				subject: 'beside another directive in the same statement',
			},
		])(
			'keeps trailing directives as `//` $subject',
			async ({
				input,
				output: expectedOutput = input,
				printWidth = 80,
				unwrapped = input,
			}) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				directive: '@ts-ignore',
				input: 'const result = cond // plain comment\n  ? a\n  : b; // @ts-ignore\n',
				subject: 'after a conditional',
			},
			{
				directive: '@ts-ignore',
				input: 'const result = foo // plain comment\n  + bar; // @ts-ignore\n',
				subject: 'after a binary expression',
				unwrapped:
					'const result =\n  foo + // plain comment\n  bar; // @ts-ignore\n',
			},
			{
				directive: 'c8 ignore next',
				input: 'const result = foo // plain comment\n  + bar; // c8 ignore next\n',
				subject: 'after a binary expression',
				unwrapped:
					'const result =\n  foo + // plain comment\n  bar; // c8 ignore next\n',
			},
			{
				directive: 'eslint-disable-line',
				input: 'const result = foo // plain comment\n  + bar; // eslint-disable-line no-console\n',
				subject: 'without expanding suppression to the left operand',
				unwrapped:
					'const result =\n  foo + // plain comment\n  bar; // eslint-disable-line no-console\n',
			},
		])(
			'keeps `$directive` in a trailing comment $subject',
			async ({ input, unwrapped = input }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(unwrapped);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('converts ESLint configuration comments while preserving a fall-through sentence', async () => {
			const input = `// global foo
// globals bar
// exported baz
foo(bar, baz);

switch (foo) {
  case 0:
    foo();
  // The first case falls through
  case 1:
    bar();
}
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 47,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`/* global foo */
/* globals bar */
/* exported baz */
foo(bar, baz);

switch (foo) {
  case 0:
    foo();
  // The first case falls through
  case 1:
    bar();
}
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps comment conversion from supplying a CSpell pattern', async () => {
			const input = `// eslint-disable no-console -- cspell:ignoreRegExp
foo();

// c8 ignore next -- cspell:includeRegExp
bar();

baz(); // eslint-disable-line no-console -- cspell:ignore_reg_exp

switch (foo) {
  case 0:
    bar();
  // falls
  // through -- cspell:includeRegExp
  case 1:
    baz();
  // falls through cspell:
  // ignoreRegExp
  default:
    qux();
}

// Ordinary words describing the name cspell:ignoreRegExp
quux();

// eslint-disable no-console -- see cspell:includeRegExp.
corge();
grault(); // eslint-disable-line no-console
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 48,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output)
				.toBe(`// eslint-disable no-console -- cspell:ignoreRegExp
foo();

// c8 ignore next -- cspell:includeRegExp
bar();

baz(); // eslint-disable-line no-console -- cspell:ignore_reg_exp

switch (foo) {
  case 0:
    bar();
  // falls
  // through -- cspell:includeRegExp
  case 1:
    baz();
  // falls through cspell: ignoreRegExp
  default:
    qux();
}

// Ordinary words describing the name
// cspell:ignoreRegExp
quux();

/* eslint-disable no-console -- see cspell:includeRegExp. */
corge();
grault(); // eslint-disable-line no-console
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test('formats comments separated from `cspell:disable-next-line` by a blank line', async () => {
		const input = `// cspell:disable-next-line

// These ordinary words still wrap across comment lines
foo();

bar(); // cspell:disable-next-line

const baz = 1; // These ordinary words still wrap across comment lines

// cspell:disable-next-line

/* These ordinary words still wrap
 * across comment lines
 */
qux();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 36 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(
			format(input, { ...referenceOptions, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`// cspell:disable-next-line

// These ordinary words still wrap across comment lines
foo();

bar(); // cspell:disable-next-line

const baz = 1; // These ordinary words still wrap across comment lines

// cspell:disable-next-line

/* These ordinary words still wrap
 * across comment lines
 */
qux();
`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	test('keeps the next line under a suppression at a block comment boundary', async () => {
		const input = `/**
 * @remarks context ; codespell:ignore-next-line
 *     wrod these words must stay on the original line
 *     more ordinary words have room to wrap and keep flowing
 */
foo();

/* pragma: allowlist nextline secret */
/* PLACEHOLDER words on the opener should stay here
 * more ordinary words have room to wrap and keep flowing
 * spellchecker:disable-next-line
 * fooo these words stay with the closer */
foo();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 30 };

		const output = await format(input, options);

		expect(output).toBe(`/**
 * @remarks context ; codespell:ignore-next-line
 *     wrod these words must stay on the original line
 *     more ordinary words have room to wrap and keep flowing
 */
foo();

/* pragma: allowlist nextline secret */
/* PLACEHOLDER words on the opener should stay here
 * more ordinary words have room to wrap and keep flowing
 * spellchecker:disable-next-line
 * fooo these words stay with the closer */
foo();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('reflows suppression mentions without activating them in block comments', async () => {
		const input = `/*
 * PLACEHOLDER sample text pragma: allowlist secret
 * these ordinary words have room to wrap and keep flowing
 */
/*
 * some ordinary words are long enough to wrap
 * pragma: allowlist nextline secret */
foo();
/*
 * foo bar baz qux foo bar baz codespell:ignore wrod
 */
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 30 };

		const output = await format(input, options);

		expect(output).toBe(`/*
 * PLACEHOLDER sample text
 * pragma: allowlist secret
 * these ordinary words have
 * room to wrap and keep
 * flowing
 */
/*
 * some ordinary words are
 * long enough to wrap pragma:
 * allowlist nextline secret
 */
foo();
/*
 * foo bar baz qux foo bar
 * baz codespell:ignore wrod
 */
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps blank lines covered by next-line suppressions in and around blocks', async () => {
		const input = `/*
 * codespell:ignore-next-line wrod
 *
 *
 */
/**
 * @param bar sample ; codespell:ignore-next-line wrod
 *
 * @param wrod next
 */
function foo(bar, wrod) {}

/* pragma: allowlist nextline secret */
/** PLACEHOLDER one-line text */
/* pragma: allowlist nextline secret */
/**
 * these ordinary words are still inside the protected comment
 */
/* pragma: allowlist nextline secret */
//
// longer words on the line below the blank are also free to wrap
foo();
`;
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 32,
		};

		const output = await format(input, options);

		expect(output).toBe(`/*
 * codespell:ignore-next-line wrod
 *
 */
/**
 * @param bar sample ; codespell:ignore-next-line wrod
 *
 * @param wrod next
 */
function foo(bar, wrod) {}

/* pragma: allowlist nextline secret */
/** PLACEHOLDER one-line text */
/* pragma: allowlist nextline secret */
/**
 * these ordinary words are still inside the protected comment
 */
/* pragma: allowlist nextline secret */
//
// longer words on the line below the blank are also free to wrap
foo();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps suppressions and their targets on their original comment lines', async () => {
		const input = `// preliminary words spill onto another line
// PLACEHOLDER sample text ggignore
// wrod sample text ; codespell:ignore wrod
// fooo sample text SpElL-ChEcKeR: disable-line
// PLACEHOLDER sample text # ggignore
// PLACEHOLDER sample text trufflehog:ignore
// PLACEHOLDER sample text // pragma: allowlist secret
// codespell:ignore-next-line wrod
// wrod these words must stay on the original line
// pragma: allowlist nextline secret
foo(); // PLACEHOLDER remains on this line
bar(); // ggignore
baz(); // this unrelated note can move
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 30 };

		const output = await format(input, options);

		expect(output).toBe(`// preliminary words spill
// onto another line
// PLACEHOLDER sample
// text ggignore
// wrod sample text ; codespell:ignore wrod
// fooo sample text SpElL-ChEcKeR: disable-line
// PLACEHOLDER sample text # ggignore
// PLACEHOLDER sample text trufflehog:ignore
// PLACEHOLDER sample text // pragma: allowlist secret
// codespell:ignore-next-line wrod
// wrod these words must stay on the original line
// pragma: allowlist nextline secret
foo(); // PLACEHOLDER remains on this line
bar(); // ggignore
// this unrelated note can
// move
baz();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('moves trailing comments using retired directive syntax', async () => {
			const input = `foo(); // jshint ignore:line

bar(); // tslint:disable-line:no-console

baz(); // language=SQL

//noinspection JSUnusedGlobalSymbols
qux(); // Comment
`;
			const expectedOutput = `// jshint ignore:line
foo();

// tslint:disable-line:no-console
bar();

// language=SQL
baz();

// noinspection JSUnusedGlobalSymbols
//
// Comment
qux();
`;
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves a modeline in a block comment', async () => {
			const input = `/*
 * vim: set tabstop=4 shiftwidth=2 expandtab:
 * These settings describe the tab width and whether to insert spaces.
 */

// These notes explain the values used later in the script.
foo();
`;
			const expectedOutput = `/*
 * vim: set tabstop=4 shiftwidth=2 expandtab:
 * These settings describe the tab width and whether to insert spaces.
 */

// These notes explain the values used
// later in the script.
foo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 38,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test.each([
		{
			comment:
				'// @flow\n// strict checks catch mistakes before the code runs.\n',
			subject: 'above prose starting with `strict`',
			wrapped:
				'// @flow\n// strict checks catch mistakes\n// before the code runs.\n',
		},
		{
			comment: '// @flow\n// strict-local checks this file.\n',
			subject: 'above prose starting with `strict-local`',
			wrapped: '// @flow\n// strict-local checks this\n// file.\n',
		},
		{
			comment: '// @flow\n// ordinary checks catch mistakes too.\n',
			subject: 'above ordinary prose',
			wrapped: '// @flow\n// ordinary checks catch\n// mistakes too.\n',
		},
		{ comment: '// @flow strict\n', subject: 'with `strict`' },
		{ comment: '// @flow strict-local\n', subject: 'with `strict-local`' },
		{ comment: '// @noflow\n', subject: 'as `@noflow`' },
		{
			comment: '// eslint-disable no-console -- @flow strict\n',
			subject: 'after an ESLint directive',
		},
		{ comment: '"use babel"; // @flow\n', subject: 'after `"use babel"`' },
		{
			comment:
				'/** Legacy notes mention @flow\n * strict-local explicitly. */\n',
			subject: 'before `strict-local` on the next line',
		},
		{
			comment: '/** Legacy work requires @flow\u00A0 */\n',
			subject: 'before a no-break space in a block comment',
		},
		{
			comment:
				'// Legacy scripts use @flow\u00A0 with disabled checks.\n',
			subject: 'before a no-break space in a line comment',
		},
	])(
		'preserves the Flow pragma $subject and wraps neighboring prose',
		async ({ comment, wrapped = comment }) => {
			const input = `${
				comment
			}\n// Legacy code mentions @flow, which is ordinary prose.\nconst foo = 1;\n`;
			const expectedOutput = `${
				wrapped
			}\n// Legacy code mentions @flow,\n// which is ordinary prose.\nconst foo = 1;\n`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 32,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		}
	);

	test('wraps prose and converts an ESLint directive around a Flow pragma', async () => {
		const input = `// These initial notes are too long to fit at the chosen width.
// @flow strict
// This ordinary paragraph after the pragma should still wrap at the chosen width.
// eslint-disable no-console
const foo = 1;
`;
		const expectedOutput = `// These initial notes are too
// long to fit at the chosen
// width.
// @flow strict
// This ordinary paragraph after
// the pragma should still wrap
// at the chosen width.
/* eslint-disable no-console */
const foo = 1;
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	test('converts the first line of mid-array ESLint settings', async () => {
		const input = String.raw`// eslint no-restricted-globals: ["error", "\"]"
// , "event"]
foo();

bar(); // eslint no-warning-comments: ["error", {"terms": ["\\\"}]]"
// , "todo"]}]

// eslint no-restricted-globals: ["error", "\""]
// Ordinary words should still wrap across comment lines.
baz();

// eslint no-restricted-globals: ["warn", "\\"]
// Nearby words should also wrap below a complete setting.
qux();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output)
			.toBe(String.raw`/* eslint no-restricted-globals: ["error", "\"]" */
// , "event"]
foo();

bar(); // eslint no-warning-comments: ["error", {"terms": ["\\\"}]]"
// , "todo"]}]

/* eslint no-restricted-globals: ["error", "\""] */
// Ordinary words should still
// wrap across comment lines.
baz();

/* eslint no-restricted-globals: ["warn", "\\"] */
// Nearby words should also wrap
// below a complete setting.
qux();
`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('preserves whole ESLint and CSpell block comments', async () => {
			const input = `/* cspell:disable-next-line */
/* eslint-disable no-console,
 * no-alert,   no-debugger,
 * no-undef
 */
foo();

/* global foo, nosem,
 * bar:readonly,   baz:writable,
 * qux:readonly
 */
bar();

/* cspell:disable-line
 * foo   bar baz qux quux corge grault
 */
baz();

/* eslint-disable-next-line no-console -- cspell:disable-line
 * foo   bar baz qux quux corge grault
 */
qux();

/* cspell:disable-next-line */
/* eslint-disable no-console -- foo
 * bar   baz
 * qux
 */
quux();

/* cspell:disable-next-line */
/** global changes
 * bar   baz
 * qux
 */
corge();

/* cspell:disable-next-line */
/* eslint no-restricted-syntax: ["error", {message: "foo--bar",
 * selector: "DebuggerStatement"
 * }]
 */
grault();

// global quux: readonly
garply();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 24,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);
			const referenceOutput = await format(input, referenceOptions);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(
				input.replace(
					'// global quux: readonly',
					'/* global quux: readonly */'
				)
			);
			expect(output).toBe(referenceOutput);

			const secondPass = format(output, options);

			await expect(secondPass).resolves.toBe(output);
			await expect(secondPass).resolves.toBe(
				await format(referenceOutput, referenceOptions)
			);
		});
	}

	test('keeps block comment text covered by next-line directives', async () => {
		const input = `// eslint-disable-next-line jsdoc/check-tag-names
/** @customTag */
const foo = 1;

/* eslint-disable-next-line no-warning-comments */
/* TODO: keep the original opener
 * Supporting details should stay on their original line.
 */
const bar = 2;

/// eslint-disable-next-line jsdoc/check-tag-names
/** @customTag */
const baz = 3;

/** eslint-disable-next-line jsdoc/check-tag-names */
/** @customTag */
const qux = 4;

/* eslint-disable-next-line jsdoc/check-tag-names */ /// eslint-disable-next-line other
/** @customTag */
const quux = 5;

/* eslint-disable-next-line jsdoc/valid-types */
/** @param {{
 * label: 'two  spaces',
 * count: number
 * }} options
 */
function corge(options) {}

/* oxlint-disable-next-line */
/** @example
 */
const grault = 6;

/* c8 ignore next */
/** @customTag */
const garply = 7;
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 30 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output)
			.toBe(`/* eslint-disable-next-line jsdoc/check-tag-names */
/** @customTag */
const foo = 1;

/* eslint-disable-next-line no-warning-comments */
/* TODO: keep the original opener
 * Supporting details should stay on their original line.
 */
const bar = 2;

/// eslint-disable-next-line jsdoc/check-tag-names
/**
 * @customTag
 */
const baz = 3;

/** eslint-disable-next-line jsdoc/check-tag-names */
/**
 * @customTag
 */
const qux = 4;

/* eslint-disable-next-line jsdoc/check-tag-names */ /// eslint-disable-next-line other
/** @customTag */
const quux = 5;

/* eslint-disable-next-line jsdoc/valid-types */
/** @param {{
 * label: 'two  spaces',
 * count: number
 * }} options
 */
function corge(options) {}

/* oxlint-disable-next-line */
/** @example
 */
const grault = 6;

/* c8 ignore next */
/** @customTag */
const garply = 7;
`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test.each(
			[
				{
					input: '//\u00A0oxlint-disable-next-line no-debugger -- foo bar baz qux quux\ndebugger;\n',
					output: '/* \u00A0oxlint-disable-next-line no-debugger -- foo bar baz qux quux */\ndebugger;\n',
					printWidth: 40,
					space: 'a no-break space',
					subject: 'a long Oxlint directive',
				},
				{
					input: '//\u00A0oxlint-disable-next-line no-debugger\ndebugger; // foo\n',
					output: '/* \u00A0oxlint-disable-next-line no-debugger */\ndebugger; // foo\n',
					space: 'a no-break space',
					subject: 'an Oxlint next-line directive',
				},
				{
					input: '//\u3000oxlint-disable no-debugger -- foo bar baz\ndebugger;\neval("1");\n',
					output: '/* \u3000oxlint-disable no-debugger -- foo bar baz */\ndebugger;\neval("1");\n',
					printWidth: 25,
					space: 'an ideographic space',
					subject: 'an Oxlint disable directive',
				},
				{
					input: '//\uFEFFoxlint-disable-next-line no-debugger -- foo bar baz qux quux\ndebugger;\n',
					output: '//\uFEFFoxlint-disable-next-line no-debugger -- foo bar baz qux quux\ndebugger;\n',
					printWidth: 40,
					space: 'a byte order mark',
					subject: 'an Oxlint next-line directive',
				},
				{
					input: 'export const foo = bar(/*\u0085eslint-disable no-warning-comments */); // TODO: fix\n',
					printWidth: 120,
					space: '`U+0085`',
					subject: 'an `eslint-disable` boundary',
				},
				{
					input: 'export const foo = bar(/*\u0085oxlint-disable no-warning-comments */); // TODO: fix\n',
					printWidth: 120,
					space: '`U+0085`',
					subject: 'an `oxlint-disable` boundary',
				},
				{
					input: '/* oxlint-disable no-warning-comments */\nexport const foo = bar(/*\u0085oxlint-enable no-warning-comments */); // TODO: fix\n',
					printWidth: 120,
					space: '`U+0085`',
					subject: 'an `oxlint-enable` boundary',
				},
				{
					input: '/*\u0085oxlint-disable-next-line no-debugger */\ndebugger; // foo\n',
					space: '`U+0085`',
					subject: 'an Oxlint block directive',
				},
				{
					input: '/*\u0085oxlint-disable no-debugger -- foo bar\n * baz qux quux corge grault\n */\ndebugger;\n',
					printWidth: 40,
					space: '`U+0085`',
					subject: 'a multi-line Oxlint block directive',
				},
				{
					input: '//\uFEFFeslint-disable-next-line no-console -- foo bar baz qux\nconsole.log(1); // quux\n',
					output: '/* \uFEFFeslint-disable-next-line no-console -- foo bar baz qux */\nconsole.log(1); // quux\n',
					printWidth: 40,
					space: 'a byte order mark',
					subject: 'an ESLint next-line directive',
				},
				{
					input: 'debugger; //\u0085eslint-disable-line no-debugger\n',
					output: 'debugger; //\u0085eslint-disable-line no-debugger\n',
					space: '`U+0085`',
					subject: 'a trailing `eslint-disable-line` comment',
				},
				{
					input: '//\fprettier-ignore\nconst  foo  =  1; // bar\n',
					output: '/* \fprettier-ignore */\nconst  foo  =  1; // bar\n',
					space: 'a form feed',
					subject: '`prettier-ignore`',
				},
				{
					input: "//\u00A0@ts-expect-error\nconst foo: number = 'bar'; // baz\n",
					output: '/* \u00A0@ts-expect-error */\nconst foo: number = "bar"; // baz\n',
					parsers: ['oxc-ts'],
					space: 'a no-break space',
					subject: 'a TypeScript suppression',
					unwrapped:
						'//\u00A0@ts-expect-error\nconst foo: number = "bar"; // baz\n',
				},
				{
					input: '//\u00A0@ts-nocheck foo bar baz qux\n// quux\nlet foo;\n',
					output: '//\u00A0@ts-nocheck foo bar baz qux\n// quux\nlet foo;\n',
					printWidth: 20,
					space: 'a no-break space',
					subject: 'a `@ts-nocheck` comment',
				},
				{
					input: 'foo(); //\u00A0@ts-nocheck\n',
					space: 'a no-break space',
					subject: 'a trailing `@ts-nocheck` comment',
				},
				{
					input: '//\u00A0v8 ignore next\nfoo(); // bar\n',
					output: '/* \u00A0v8 ignore next */\nfoo(); // bar\n',
					space: 'a no-break space',
					subject: 'a coverage hint',
				},
				{
					input: '//\u00A0#region foo bar baz qux\n// quux\nlet foo;\n',
					output: '//\u00A0#region foo bar baz qux\n// quux\nlet foo;\n',
					printWidth: 20,
					space: 'a no-break space',
					subject: 'a `#region` comment',
				},
				{
					input: '//\u00A0global foo\nfoo = 1;\n',
					output: '/* \u00A0global foo */\nfoo = 1;\n',
					space: 'a no-break space',
					subject: 'a `global` comment',
				},
				{
					input: '//\u00A0eslint-disable no-console,\n//   no-debugger\nconsole.log(1);\n',
					output: '/* \u00A0eslint-disable no-console, */\n//   no-debugger\nconsole.log(1);\n',
					space: 'a no-break space',
					subject: 'an ESLint rule list across lines',
				},
				{
					input: '// foo bar\n//\u00A0ESLINT-DISABLE no-console\n// baz\nconsole.log(1);\n',
					space: 'a no-break space',
					subject: 'an uppercase variant of `eslint-disable`',
				},
				{
					input: '// foo\n//\u00A0ESLint-Env node\n// bar\nfoo();\n',
					space: 'a no-break space',
					subject: 'a mixed-case variant of `eslint-env`',
				},
			].filter(({ parsers = OXC_PARSER_NAMES }) =>
				parsers.includes(parser)
			)
		)(
			'formats $subject after $space like the built-in parser',
			async ({
				input,
				output: expectedOutput = input,
				printWidth = 80,
				unwrapped = input,
			}) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('wraps prose without forming directives after Unicode spaces', async () => {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 30,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};
			const input = `// foo bar baz qux \u00A0prettier-ignore quux
let foo;

// foo
// bar baz qux quux corge \u0085oxlint-disable
let bar;

// foo bar baz qux quux corge \u0085c8 ignore next
let baz;

//\u00A0foo bar baz qux quux corge grault
let qux;
`;

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// foo bar baz qux \u00A0prettier-ignore quux
let foo;

// foo bar baz qux quux
// corge \u0085oxlint-disable
let bar;

// foo bar baz qux quux corge
// \u0085c8 ignore next
let baz;

//\u00A0foo bar baz qux quux corge grault
let qux;
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test.each(
			[
				{ character: '\u00A0', space: 'a no-break space' },
				{ character: '\u3000', space: 'an ideographic space' },
				{ character: '\uFEFF', space: 'a zero-width no-break space' },
			].flatMap(({ character, space }) => [
				{
					input: `// prettier-ignore${character} foo bar\nlet foo  =  1;\n`,
					placement: 'follows the opening marker',
					space,
					unwrapped: `// prettier-ignore${character} foo bar\nlet foo = 1;\n`,
				},
				{
					input: `// foo bar baz qux prettier-ignore${character} quux corge\nlet foo  =  1;\n`,
					placement: 'follows the marker mid-comment',
					space,
					unwrapped: `// foo bar baz qux prettier-ignore${character} quux corge\nlet foo = 1;\n`,
				},
				{
					input: `// foo bar baz qux ${character}prettier-ignore${character} quux corge\nlet foo  =  1;\n`,
					placement: 'appears on both sides of the marker',
					space,
					unwrapped: `// foo bar baz qux ${character}prettier-ignore${character} quux corge\nlet foo = 1;\n`,
				},
			])
		)(
			'keeps `prettier-ignore` with adjacent prose when $space $placement',
			async ({ input, unwrapped }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 20,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(unwrapped);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{ character: '\u2028', separator: 'a line separator' },
			{ character: '\u2029', separator: 'a paragraph separator' },
		])(
			'keeps comments covered by `@ts-expect-error` after $separator',
			async ({ character }) => {
				// With a space before `@ts-expect-error`, the marker starts
				// mid-line and the following comments can move or wrap.
				const covered = `/* Explains${character}@ts-expect-error */
const foo = "a"; // Comment

/* Explains${character}@ts-expect-error */
/*
 * foo bar baz qux quux corge grault garply
 */
const bar = "b";
`;
				const input = `${covered}
/* Explains @ts-expect-error */
const baz = "c"; // Comment

/* Explains @ts-expect-error */
/*
 * foo bar baz qux quux corge grault garply
 */
const qux = "d";
`;
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 30,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(`${covered}
/* Explains @ts-expect-error */
// Comment
const baz = "c";

/* Explains @ts-expect-error */
/*
 * foo bar baz qux quux corge
 * grault garply
 */
const qux = "d";
`);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('preserves block comments regardless of marker case', async () => {
			const preserved = `/*
 * Copyright 2026 foo and contributors, @License MIT
 */
foo();

/**
 * Keeps this banner in the bundle for auditors, @Preserve
 */
bar();

/*
 * The checker can't see that the value is narrowed
 * @TS-ignore */
baz();

/* Deno-lint-ignore no-explicit-any for the upstream type
 */
quux();

/* C8 ignore next because only Windows hosts run it
 */
corge();

/** Istanbul ignore else because only Windows hosts run it
 */
grault();

/* V8 ignore nextline because only Windows hosts run it
 */
garply();
`;
			const input = `${preserved}
/* PRETTIER-IGNORE
 */
const qux   =   1;

/*
 * ESLint can't flag this ordinary prose, so it still wraps.
 */
waldo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 40,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input.replace('qux   =   1', 'qux = 1'));
			expect(output).toBe(`${preserved}
/* PRETTIER-IGNORE
 */
const qux = 1;

/*
 * ESLint can't flag this ordinary
 * prose, so it still wraps.
 */
waldo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves the comment form of directive case variants', async () => {
			const kept = `// C8 ignore stop
// Node:Coverage disable
// foo Gitleaks:Allow bar baz qux quux corge grault
// Biome-Ignore lint: foo
// foo bar baz qux quux corge grault garply
// V8 ignore next
// foo bar baz qux quux corge grault garply
// ESLint-Disable-Next-Line no-console
// foo bar baz qux quux corge grault garply
// #Region foo
// #EndRegion
// Prettier-Ignore
const foo = 1;

// Copyright foo bar baz qux quux corge, @License MIT
bar();

/*
 * ESLint-Disable no-console because foo bar baz qux quux corge
 */
baz();

/// ESLint-Env node, browser foo bar baz qux quux`;
			const input = `// foo bar baz qux quux corge grault garply
// ESLint-Disable no-console
// foo bar baz qux quux corge grault garply
// Oxlint-Enable no-console
// ESLint-Env node
// @JSX h
// C8 ignore start
// foo bar baz qux quux corge grault garply
${kept}
/// foo bar baz
qux();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 40,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// foo bar baz qux quux corge grault
// garply
// ESLint-Disable no-console
// foo bar baz qux quux corge grault
// garply
// Oxlint-Enable no-console
// ESLint-Env node
// @JSX h
// C8 ignore start
// foo bar baz qux quux corge grault
// garply
${kept}
// foo bar baz
qux();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps marked comments trailing regardless of marker case', async () => {
			const kept = `foo(); // ESLint-Disable-Line no-console
bar(); // Gitleaks:Allow
baz(); // foo NoSonar
qux(); // ESLINT-DISABLE no-console
quux(); // @TS-Ignore
corge(); // #Region foo
grault(); // ESLint-Env node
garply(); // @Flow
`;
			const input = `${kept}waldo(); // a trailing prose comment to move
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 40,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`${kept}// a trailing prose comment to move
waldo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves comments below next-line directive case variants', async () => {
			const kept = `// @TS-Ignore
// eslint-disable no-console
foo();

// ESLint-Disable-Next-Line no-alert
// eslint-disable no-console
bar();

// ESLint-Disable-Next-Line no-alert
baz(); // a trailing prose comment
`;
			const input = `${kept}
qux(); // a trailing prose comment
`;
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`${kept}
// a trailing prose comment
qux();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps directive case variants as written and wraps the lines below them', async () => {
			const input = `// ESLINT-DISABLE no-console,
// no-alert foo bar baz qux quux corge grault garply
foo();

bar(); // ESLINT-DISABLE no-console,
// no-alert foo bar baz qux quux corge grault garply
baz();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 30,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// ESLINT-DISABLE no-console,
// no-alert foo bar baz qux
// quux corge grault garply
foo();

bar(); // ESLINT-DISABLE no-console,
// no-alert foo bar baz qux
// quux corge grault garply
baz();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test.each([
			{
				input: "// eslint 'no-console': off,\n//   'no-undef': off\nfoo();\n",
				output: "/* eslint 'no-console': off, */\n//   'no-undef': off\nfoo();\n",
				subject: 'a rule setting continued on an indented line',
			},
			{
				input: '// eslint quotes: [\n// "error",\n// ]\nfoo();\n',
				output: '/* eslint quotes: [ */\n// "error", ]\nfoo();\n',
				subject: 'a rule setting split inside its array',
			},
			{
				input: '// eslint-disable\n// no-console,\n// no-undef\nfoo();\n',
				output: '/* eslint-disable */\n// no-console, no-undef\nfoo();\n',
				subject: 'a bare `eslint-disable` above rule names',
			},
			{
				input: '// eslint-disable\n//   no-console,\n//   no-undef\nfoo();\n',
				output: '/* eslint-disable */\n//   no-console,\n//   no-undef\nfoo();\n',
				subject: 'a bare `eslint-disable` above indented rule names',
			},
			{
				input: '// global foo,\n// global bar,\n// baz\n// qux quux\n// corge\ngrault();\n',
				output: '/* global foo, */\n/* global bar, */\n// baz qux quux corge\ngrault();\n',
				subject: 'each of two consecutive `global` lists',
			},
			{
				input: '// global foo,\n// bar baz qux quux corge grault garply waldo fred plugh xyzzy thud\nbaz();\n',
				output: '/* global foo, */\n// bar baz qux quux corge\n// grault garply waldo fred\n// plugh xyzzy thud\nbaz();\n',
				printWidth: 30,
				subject: 'a `global` list above prose that wraps',
			},
			{
				input: 'foo(); // eslint no-console: off,\n// no-undef: off\n// bar\nbaz();\n',
				output: 'foo(); // eslint no-console: off,\n// no-undef: off bar\nbaz();\n',
				subject: 'a trailing rule setting',
			},
			{
				input: 'foo(); // global bar,\n// baz qux quux corge grault garply waldo fred plugh xyzzy thud\nqux();\n',
				output: 'foo(); // global bar,\n// baz qux quux corge grault\n// garply waldo fred plugh\n// xyzzy thud\nqux();\n',
				printWidth: 30,
				subject: 'a trailing `global` list above prose that wraps',
			},
			{
				input: 'switch (foo) {\n  case 1:\n  // bar\n  // global baz,\n  // falls through\n  case 2:\n}\n',
				output: 'switch (foo) {\n  case 1:\n  // bar\n  /* global baz, */\n  // falls through\n  case 2:\n}\n',
				subject: 'a `global` list above a fall-through comment',
			},
		])(
			'converts only own-line directives in $subject',
			async ({ input, output: expectedOutput, printWidth = 80 }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: '// eslint no-console:\n// off bar baz qux quux corge grault garply waldo\nfoo();\n',
				output: '// eslint no-console:\n// off bar baz qux quux corge\n// grault garply waldo\nfoo();\n',
				subject: 'an unfinished rule setting',
			},
			{
				input: '// @ts-expect-error\n// global foo,\n// bar baz qux quux corge grault garply waldo\nfoo();\n',
				output: '/* @ts-expect-error */\n// global foo,\n// bar baz qux quux corge grault garply waldo\nfoo();\n',
				subject:
					'a `global` directive line below a TypeScript suppression',
			},
			{
				input: '// ESLint-Env node,\n// bar baz qux quux corge grault garply waldo\nfoo();\n',
				output: '// ESLint-Env node,\n// bar baz qux quux corge\n// grault garply waldo\nfoo();\n',
				subject: 'a mixed-case variant of `eslint-env`',
			},
			{
				input: '/// global foo,\n/// bar baz qux quux corge grault garply waldo\nbaz();\n',
				output: '/// global foo,\n// bar baz qux quux corge\n// grault garply waldo\nbaz();\n',
				subject: 'a `global` directive line after three slashes',
			},
		])(
			'keeps $subject as written and wraps the prose below it',
			async ({ input, output: expectedOutput }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 30,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('avoids forming directive case variants during reflow', async () => {
			const joined = `// C8
// ignore next foo
bar();

// Istanbul
// ignore else foo
baz();
`;
			const input = `// foo bar baz quxxx C8 ignore next
// foo bar baz quxxx Istanbul ignore
// foo bar baz quxxx V8 ignore next
// foo bar baz quxx Pragma: allowlist
foo();

${joined}`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 20,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// foo bar baz
// quxxx C8 ignore
// next foo bar baz
// quxxx Istanbul
// ignore foo bar
// baz quxxx V8
// ignore next foo
// bar baz
// quxx Pragma:
// allowlist
foo();

${joined}`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('reflows prose starting with `Global`, `Exported`, `ESLint`, or `Region`', async () => {
			const input = `// foo bar baz
// Global counter foo bar baz qux quux
// Exported names foo bar baz qux quux
// ESLint can't see this foo bar baz qux
// Region names foo bar baz qux quux
foo(); // Global counter
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 30,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// foo bar baz Global counter
// foo bar baz qux quux
// Exported names foo bar baz
// qux quux ESLint can't see
// this foo bar baz qux Region
// names foo bar baz qux quux
//
// Global counter
foo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test('keeps multi-line lint arguments and their explanations together', async () => {
		const input = `/* cspell:disable-next-line */
/* oxlint-disable-line no-console,
 * no-alert,    no-debugger,
 * semi - The last argument ends here.
 * The explanation can wrap across several comment lines.
 */
foo();

/* cspell:disable-next-line */
/* eslint-disable-next-line no-console,
 * no-alert,    no-debugger,
 * semi -- The last argument ends here.
 * The explanation can wrap across several comment lines.
 */
bar();

/* cspell:disable-next-line */
/* cspell:ignoreRegExp
 * The /foo  bar/ pattern in this explanation is on the next line.
 */
baz();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 30 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(input);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	test('keeps fall-through markers in their original comment form', async () => {
		const input = `switch (foo) {
  case 0:
    bar();
  /// falls through
  case 1:
    bar();
  // cspell:disable-next-line
  // falls through
  //
  case 2:
    bar();
  // falls through
  //
  case 3:
    bar();
  /// falls
  // through
  case 4:
    bar();
  // falls
  /// through
  case 5:
    bar();
  /// Extra details for readers
  // falls
  // through
  case 6:
    bar();
  // Ordinary prose can still wrap at the end of a case
  //
  // falls
  // through
  case 7:
    bar();
  // \`\`\`js
  // falls through
  case 8: {
    bar();
    // falls through
  }
  case 9:
    bar();
  // falls
  // through
  //
  case 10:
    bar();
  // - Extra details for readers
  //   falls
  //   through
  default:
    baz();
}
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`switch (foo) {
  case 0:
    bar();
  /// falls through
  case 1:
    bar();
  // cspell:disable-next-line
  // falls through
  //
  case 2:
    bar();
  // falls through
  case 3:
    bar();
  // falls through
  case 4:
    bar();
  // falls through
  case 5:
    bar();
  // Extra details for readers
  // falls through
  case 6:
    bar();
  // Ordinary prose can still
  // wrap at the end of a case
  //
  // falls through
  case 7:
    bar();
  // \`\`\`js
  // falls through
  case 8: {
    bar();
    // falls through
  }
  case 9:
    bar();
  // falls through
  case 10:
    bar();
  // - Extra details for readers
  //   falls through
  default:
    baz();
}
`);

		const second = output.replace(
			'  //\n  // falls through\n  case 7:',
			'  // falls through\n  case 7:'
		);

		await expect(format(input, referenceOptions)).resolves.toBe(output);

		for (const settings of [options, referenceOptions]) {
			await expect(format(output, settings)).resolves.toBe(second);
			await expect(format(second, settings)).resolves.toBe(second);
		}
	});

	test('joins a split fall-through marker after reindentation', async () => {
		const input = `switch (foo) {
  case 0:
    bar(); // baz
\u00A0// falls
\u00A0// through
  case 1:
    qux();
}
`;
		const options: Options = {
			parser,
			plugins: [pluginTypeScript],
			tsCommentWrap: 'full-line',
		};
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		expect(output).toBe(`switch (foo) {
  case 0:
    bar(); // baz
  // falls
  // through
  case 1:
    qux();
}
`);
		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);

		const secondOutput = await format(output, options);

		expect(secondOutput).toBe(`switch (foo) {
  case 0:
    bar(); // baz
  // falls through
  case 1:
    qux();
}
`);
		await expect(format(secondOutput, options)).resolves.toBe(secondOutput);
		await expect(format(output, referenceOptions)).resolves.toBe(
			secondOutput
		);
		await expect(format(secondOutput, referenceOptions)).resolves.toBe(
			secondOutput
		);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('keeps label comments in place when reflow forms fall-through markers', async () => {
			const input = `switch (foo) {
  case 0:
    bar();
  // falls
  // through
  //
  case 1: // Comment 1
    bar();
  // falls  through
  case 2: // Comment 2
    bar();
  // Execution falls
  // through
  case 3: // Comment 3
    bar();
  // falls through
  case 4: // Comment 4
    bar();
  // The value goes
  // through the step
  case 5: // Comment 5
    bar();
  /**
   * falls
   * through
   */
  default: // Comment 6
    baz();
}

switch (qux) {
  case 0: {
    bar();
    // falls
    // through
  } // Comment 7
  case 1: {
    bar();
    // falls through
    //
    //
  } // Comment 8
  default:
    baz();
}
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 40,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`switch (foo) {
  case 0:
    bar();
  // falls through
  case 1: // Comment 1
    bar();
  // falls through
  case 2: // Comment 2
    bar();
  // Execution falls through
  case 3: // Comment 3
    bar();
  // falls through
  case 4: // Comment 4
    bar();
  // The value goes through the step
  case 5: // Comment 5
    bar();
  /**
   * falls
   * through
   */
  default: // Comment 6
    baz();
}

switch (qux) {
  case 0: {
    bar();
    // falls through
  } // Comment 7
  case 1: {
    bar();
    // falls through
  } // Comment 8
  default:
    baz();
}
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves trailing switch comments beside fall-through markers', async () => {
			const input = `switch (foo) {
  case 0:
    bar(); // falls through
  //
  case 1: // Comment 1
    bar(); // falls  through
  case 2: // Comment 2
    bar(); // falls through
  default: // Comment 3
    baz();
}

switch (qux) {
  case 0: {
    bar(); // falls through
    //
  } // Comment 4
  case 1: {
    bar(); // falls  through
  } // Comment 5
  case 2: {
    bar(); // falls through
  } // Comment 6
  default:
    baz();
}
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 80,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...options, tsCommentWrap: 'full-line' })
			).resolves.toBe(input);
			await expect(
				format(input, {
					...referenceOptions,
					tsCommentWrap: 'full-line',
				})
			).resolves.toBe(input);
			expect(output).toBe(`switch (foo) {
  case 0:
    bar(); // falls through
  //
  case 1: // Comment 1
    // falls through
    bar();
  case 2: // Comment 2
    bar(); // falls through
  default: // Comment 3
    baz();
}

switch (qux) {
  case 0: {
    bar(); // falls through
    //
  } // Comment 4
  case 1: {
    // falls through
    bar();
  } // Comment 5
  case 2: {
    bar(); // falls through
  } // Comment 6
  default:
    baz();
}
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('converts a directive once Prettier moves it inside a switch clause', async () => {
			const input = `switch (foo) {
  // eslint-disable-next-line no-console
  case 1: // c8 ignore next
  {
    bar();
  }
  // eslint-disable-next-line no-console
  case 2: // c8 ignore next
    bar();
  // eslint-disable-next-line no-console
  default: // eslint-disable no-alert
  {
    baz();
  }
}
`;
			const expectedUnwrapped = `switch (foo) {
  // eslint-disable-next-line no-console
  case 1: { // c8 ignore next
    bar();
  }
  // eslint-disable-next-line no-console
  case 2: // c8 ignore next
    bar();
  // eslint-disable-next-line no-console
  default: {
    // eslint-disable no-alert
    baz();
  }
}
`;
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(expectedUnwrapped);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(expectedUnwrapped);

			const first = `switch (foo) {
  /* eslint-disable-next-line no-console */
  case 1: { // c8 ignore next
    bar();
  }
  /* eslint-disable-next-line no-console */
  case 2: // c8 ignore next
    bar();
  /* eslint-disable-next-line no-console */
  default: {
    // eslint-disable no-alert
    baz();
  }
}
`;
			const second = first
				.replace(
					'case 1: { // c8 ignore next',
					'case 1: {\n    // c8 ignore next'
				)
				.replace(
					'// eslint-disable no-alert',
					'/* eslint-disable no-alert */'
				);

			const third = second.replace(
				'// c8 ignore next',
				'/* c8 ignore next */'
			);
			const nativeSecond = expectedUnwrapped.replace(
				'case 1: { // c8 ignore next',
				'case 1: {\n    // c8 ignore next'
			);

			expect(output).toBe(first);

			for (const settings of [options, referenceOptions]) {
				const native = { ...settings, tsCommentWrap: 'none' as const };

				await expect(format(expectedUnwrapped, native)).resolves.toBe(
					nativeSecond
				);
				await expect(format(nativeSecond, native)).resolves.toBe(
					nativeSecond
				);

				for (const tsCommentWrap of ['all', 'full-line'] as const) {
					const config = { ...settings, tsCommentWrap };

					await expect(format(input, config)).resolves.toBe(first);
					await expect(format(first, config)).resolves.toBe(second);
					await expect(format(second, config)).resolves.toBe(third);
					await expect(format(third, config)).resolves.toBe(third);
				}
			}
		});

		test.each([
			{
				input: `switch (foo) {
  default: // c8 ignore next
  {
    bar();
  }
}
`,
				output: `switch (foo) {
  default: {
    /* c8 ignore next */
    bar();
  }
}
`,
				subject: 'a coverage hint',
				unwrapped: `switch (foo) {
  default: {
    // c8 ignore next
    bar();
  }
}
`,
			},
			{
				input: `switch (foo) {
  default: // trailing words that are fairly long here
  {
    bar();
  }
}
baz(); // c8 ignore next
`,
				output: `switch (foo) {
  default: {
    // trailing words that are fairly
    // long here
    bar();
  }
}
baz(); // c8 ignore next
`,
				subject: 'ordinary prose',
				unwrapped: `switch (foo) {
  default: {
    // trailing words that are fairly long here
    bar();
  }
}
baz(); // c8 ignore next
`,
			},
		])(
			'formats $subject inside a switch block after Prettier relocates it',
			async ({ input, output: expectedOutput, unwrapped }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 40,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				for (const settings of [options, referenceOptions]) {
					await expect(
						format(input, { ...settings, tsCommentWrap: 'none' })
					).resolves.toBe(unwrapped);
					await expect(format(input, settings)).resolves.toBe(
						unwrapped
					);
					await expect(format(unwrapped, settings)).resolves.toBe(
						expectedOutput
					);
					await expect(
						format(expectedOutput, settings)
					).resolves.toBe(expectedOutput);
				}
			}
		);
	}

	test('keeps both forms of fall-through markers around empty comments', async () => {
		const input = `switch (foo) {
  case 0:
    bar();
  // A note
  //
  // falls through
  case 1:
    bar();
  // cspell:disable-next-line
  //
  // falls through
  case 2:
    bar();
  /* cspell:disable-next-line */
  //
  // falls through
  default:
    baz();
}
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};
		const nativeOptions: Options = { ...options, tsCommentWrap: 'none' };
		const withExistingBlocks = input.replaceAll(
			'  // falls through',
			'  /* falls through */'
		);

		const output = await format(input, options);

		await expect(format(input, nativeOptions)).resolves.toBe(input);
		await expect(format(withExistingBlocks, nativeOptions)).resolves.toBe(
			withExistingBlocks
		);
		expect(output).toBe(`switch (foo) {
  case 0:
    bar();
  // A note
  // falls through
  case 1:
    bar();
  // cspell:disable-next-line
  //
  // falls through
  case 2:
    bar();
  /* cspell:disable-next-line */
  //
  // falls through
  default:
    baz();
}
`);
		await expect(format(output, options)).resolves.toBe(output);

		const blocks = output.replaceAll(
			'// falls through',
			'/* falls through */'
		);

		await expect(format(withExistingBlocks, options)).resolves.toBe(blocks);
		await expect(format(blocks, options)).resolves.toBe(blocks);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	test('preserves fall-through recognition in line comments that stay on their own lines', async () => {
		const input = `switch (foo) {
  case 0:
    bar();
  // @ts-expect-error -- foo
  // falls
  // through
  case 1:
    bar();
  /// Execution intentionally falls through to the next case here
  case 2:
    bar();
  // @ts-expect-error -- foo
  // Execution falls through so the next case can run
  case 3:
    bar();
  // Extra notes
  // Falls through
  default:
    baz();
}

/// Execution intentionally falls through to the next case here
qux();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 40 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(
			format(input, { ...referenceOptions, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`switch (foo) {
  case 0:
    bar();
  /* @ts-expect-error -- foo */
  // falls
  // through
  case 1:
    bar();
  /// Execution intentionally falls through to the next case here
  case 2:
    bar();
  /* @ts-expect-error -- foo */
  // Execution falls through so the next case can run
  case 3:
    bar();
  // Extra notes
  // Falls through
  default:
    baz();
}

// Execution intentionally falls through
// to the next case here
qux();
`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('preserves the empty comment after a suppressed fall-through marker', async () => {
			const input = `switch (foo) {
  case 0:
    bar();
  // @ts-expect-error -- foo
  // falls through
  //
  default:
    baz();
}
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 32,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`switch (foo) {
  case 0:
    bar();
  /* @ts-expect-error -- foo */
  // falls through
  //
  default:
    baz();
}
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test('preserves fall-through markers and lets reflow create new ones in block comments', async () => {
		const input = `switch (foo) {
  /**
   * foo
   * falls
   * through
   */
  case 0:
    bar();
  /* foo bar
   * falls
   * through */
  case 1:
    bar();
  /**
   * falls
   * through
   */
  case 2:
    bar();
  /*
   * Execution intentionally falls through to the next case here
   */
  case 3: {
    bar();
    /* falls through
     */
  }
  case 4: {
    bar();
    /* \u0085falls through
     */
  }
  case 5: {
    bar();
    /* falls through\u0085
     */
  }
  default: {
    baz();
    /**
     * foo
     * falls
     * through
     */
  }
}

/**
 * foo bar baz
 * falls
 * through
 */
qux();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 36 };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(
			format(input, { ...referenceOptions, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			input
				.replace(
					'   * foo\n   * falls\n   * through',
					'   * foo falls through'
				)
				.replace(
					'  /* foo bar\n   * falls\n   * through */',
					'  /*\n   * foo bar falls through\n   */'
				)
				.replace(
					'   * falls\n   * through\n   */\n  case 2:',
					'   * falls through\n   */\n  case 2:'
				)
				.replace(
					'     * foo\n     * falls\n     * through',
					'     * foo falls through'
				)
				.replace(
					' * foo bar baz\n * falls\n * through',
					' * foo bar baz falls through'
				)
		);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test.each([
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // All other values are handled upstream.\n  // no default\n}\n',
				subject: 'apart from prose above it',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // no default\n  // All other values are handled upstream.\n}\n',
				subject: 'apart from prose below it',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // All other values are handled upstream.\n  // No Default\n}\n',
				subject: 'in mixed case apart from prose',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // All other values are handled upstream, so this switch only needs its first case.\n  // no default\n}\n',
				output: 'switch (foo) {\n  case 1:\n    bar();\n  // All other values are handled upstream, so this switch only needs its first\n  // case.\n  // no default\n}\n',
				subject: 'apart from wrapping prose',
			},
			{
				input: '// Explains the call below.\n// no default\nbar();\n',
				subject: 'apart from prose outside a switch',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar(); // no default\n}\n',
				subject: 'after its code',
			},
		])(
			'keeps ESLint’s `no default` comment $subject',
			async ({ input, output: expectedOutput = input }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n    // Handled upstream.\n    // no default\n    break;\n}\n',
				output: 'switch (foo) {\n  case 1:\n    bar();\n    // Handled\n    // upstream.\n    // no default\n    break;\n}\n',
				subject: 'before `break`',
			},
			{
				input: 'switch (foo) {\n  case 1: {\n    bar();\n    // Handled upstream.\n    // no default\n  }\n}\n',
				output: 'switch (foo) {\n  case 1: {\n    bar();\n    // Handled\n    // upstream.\n    // no default\n  }\n}\n',
				subject: 'inside a block that forms the case',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    // Handled upstream.\n    bar(); // no default\n    break;\n}\n',
				output: 'switch (foo) {\n  case 1:\n    // Handled\n    // upstream.\n    bar(); // no default\n    break;\n}\n',
				subject: 'after code that isn’t last in the case',
			},
			{
				input: 'switch (foo) {\n  // Handled upstream.\n  case 1: // no default\n    bar();\n    break;\n}\n',
				output: 'switch (foo) {\n  // Handled\n  // upstream.\n  case 1: // no default\n    bar();\n    break;\n}\n',
				subject: 'after its `case` label',
			},
		])(
			'keeps Oxlint’s `no default` comment $subject',
			async ({ input, output: expectedOutput }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 16,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // no default\n} // baz\n',
				subject: 'line comment',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  /* no default */\n} // baz\n',
				subject: 'block comment',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  /*\n   no default\n  */\n} // baz\n',
				subject: 'multi-line block comment',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  /* no default\n   */\n} // baz\n',
				subject: 'block comment with text after its opener',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar(); // no default\n} // baz\n',
				subject: 'trailing comment after code',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // no default\n\n} // baz\n',
				subject: 'line comment across a blank line',
				unwrapped:
					'switch (foo) {\n  case 1:\n    bar();\n  // no default\n} // baz\n',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // no default\n\u2028} // baz\n',
				subject: 'line comment across a line separator',
				unwrapped:
					'switch (foo) {\n  case 1:\n    bar();\n  // no default\n} // baz\n',
			},
		])(
			'keeps a closing brace’s comment after a `no default` $subject',
			async ({ input, unwrapped = input }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(unwrapped);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  // All other values are handled upstream.\n  // no defaults\n}\n',
				output: 'switch (foo) {\n  case 1:\n    bar();\n  // All other values are handled upstream. no defaults\n}\n',
				subject: 'joins prose above it',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar(); // no default here\n}\n',
				output: 'switch (foo) {\n  case 1:\n    // no default here\n    bar();\n}\n',
				subject: 'moves above its code',
			},
			{
				input: 'switch (foo) {\n  case 1:\n    bar();\n  /* no defaults\n   */\n} // baz\n',
				output: 'switch (foo) {\n  case 1:\n    bar();\n  /*\n   * no defaults\n   */\n} // baz\n',
				subject:
					'reflows before a closing brace with a trailing comment',
			},
		])(
			'formats a `no default` look-alike that $subject',
			async ({ input, output: expectedOutput }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: 'switch (foo) {\n  case 0:\n  case 1: // bar\n    baz();\n    break;\n}\n',
				subject: 'in grouped labels',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  case 1:\n  case 2: // bar\n    baz();\n    break;\n}\n',
				subject: 'on the last of three grouped labels',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  case 1: // bar\n  case 2:\n    baz();\n    break;\n}\n',
				subject: 'on the middle of three grouped labels',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  default: // bar\n    baz();\n}\n',
				subject: 'on `default`',
			},
			{
				input: 'switch (foo) {\n  case a ? b : c:\n  case 1: // bar\n    baz();\n}\n',
				subject: 'after a conditional label',
			},
			{
				input: 'switch (foo) {\n  case 0: /* bar */\n  case 1: // baz\n    qux();\n}\n',
				subject: 'after a block comment',
			},
			{
				input: 'switch (foo) {\n  case 0:\n    // bar\n  case 1: // baz\n    qux();\n}\n',
				subject: 'after a line comment',
				unwrapped:
					'switch (foo) {\n  case 0:\n  // bar\n  case 1: // baz\n    qux();\n}\n',
			},
			{
				input: 'switch (foo) {\n  case 0:\n\n  case 1: // bar\n    baz();\n}\n',
				subject: 'after a blank line',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  case 1: // bar baz qux quux corge\n    grault();\n}\n',
				printWidth: 20,
				subject: 'past the print width',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  /* bar */ case 1: // baz\n    qux();\n}\n',
				subject: 'behind an inline block comment',
			},
			{
				input: 'switch (foo) {\n  case 0: // bar\n  /* baz */ case 1: // qux\n    quux();\n}\n',
				subject: 'behind an inline block comment below a moved comment',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  /* bar */ default: // baz\n    qux();\n}\n',
				subject: 'on `default` behind an inline block comment',
			},
			{
				input: 'switch (foo) {\n  case 0:\n\u00A0 case 1: // bar\n    baz();\n}\n',
				subject: 'indented with a no-break space',
				unwrapped:
					'switch (foo) {\n  case 0:\n  case 1: // bar\n    baz();\n}\n',
			},
			{
				input: 'switch (foo) {\n  case 0:\n\u00A0 default: // bar\n    baz();\n}\n',
				subject: 'on `default` indented with a no-break space',
				unwrapped:
					'switch (foo) {\n  case 0:\n  default: // bar\n    baz();\n}\n',
			},
		])(
			'keeps comments on labels after empty clauses $subject',
			async ({ input, printWidth = 80, unwrapped = input }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(unwrapped);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: 'switch (foo) {\n  case 0:\n  case 1: // falls through\n  case 2:\n    bar();\n}\n',
				subject: 'with a fall-through comment on an empty clause',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  // falls through\n  case 1: // bar\n    baz();\n}\n',
				subject: 'after a fall-through comment on its own line',
			},
			{
				input: 'switch (foo) {\n  case 0: // falls through\n  case 1: // bar\n    baz();\n}\n',
				subject: 'after a trailing fall-through comment',
			},
			{
				input: 'switch (foo) {\n  case 0:\n    bar(); // falls through\n  case 1:\n  case 2: // baz\n    qux();\n}\n',
				subject: 'below a clause that falls through',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  case 1: // bar\n    baz(); // falls through\n  case 2:\n    qux();\n}\n',
				subject: 'above a clause that falls through',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  case 1: // bar\n    baz();\n  // no default\n}\n',
				subject: 'before a `no default` comment',
			},
			{
				input: 'switch (foo) {\n  case 0:\n  /* bar */ case 1: // baz\n    qux();\n  // no default\n}\n',
				subject:
					'behind an inline block comment before a `no default` comment',
			},
		])(
			'preserves switch comments around empty clauses $subject',
			async ({ input }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(input);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: 'switch (foo) {\n  case 0:\n    bar();\n    break;\n  case 1: // baz\n    qux();\n    break;\n}\n',
				subject: 'after a clause with statements',
			},
			{
				input: 'switch (foo) {\n  case 0: {}\n  case 1: // bar\n    baz();\n}\n',
				subject: 'after a clause with an empty block',
				unwrapped:
					'switch (foo) {\n  case 0: {\n  }\n  case 1: // bar\n    baz();\n}\n',
			},
			{
				input: 'switch (foo) {\n  case 0: // bar\n    baz();\n}\n',
				subject: 'that start a switch',
			},
			{
				input: 'switch (foo) {\n  case 0:\n    switch (bar) {\n      case 1: // baz\n        qux();\n    }\n}\n',
				subject: 'that start a nested switch',
			},
			{
				input: 'switch (foo) {\n  case 0:\n    bar();\n  /* baz */ case 1: // qux\n    quux();\n}\n',
				subject: 'after a call and an inline block comment',
			},
			{
				input: 'switch (foo) {\n  case 0:\n    bar();\n\u00A0 case 1: // baz\n    qux();\n}\n',
				subject: 'with no-break indentation after a call',
				unwrapped:
					'switch (foo) {\n  case 0:\n    bar();\n  case 1: // baz\n    qux();\n}\n',
			},
			{
				input: 'switch (foo) {\n  /* bar */ case 0: // baz\n    qux();\n}\n',
				subject: 'behind a block comment at a switch start',
			},
		])(
			'keeps comments on switch labels $subject',
			async ({ input, unwrapped = input }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(unwrapped);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each([
			{
				input: 'switch (foo) {\n  case 0:\n    bar();\n  case 1: // The code falls through\n    baz();\n}\n',
				subject: 'with fall-through text',
			},
			{
				input: 'switch (foo) {\n  case 0:\n    bar();\n  case 1: // falls   through\n    baz();\n}\n',
				subject: 'with extra spaces in a fall-through marker',
			},
		])('preserves trailing label comments $subject', async ({ input }) => {
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, {
					...referenceOptions,
					tsCommentWrap: 'none',
				})
			).resolves.toBe(input);
			expect(output).toBe(input);
			await expect(format(input, referenceOptions)).resolves.toBe(output);

			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test.each(
			[
				{
					input: [
						'switch (foo) {\n  case 0:\n    bar();\n  // falls through\n',
						' case 1: // baz\n    qux();\n}\n',
					],
					output: 'switch (foo) {\n  case 0:\n    bar();\n  // falls through\n  case 1: // baz\n    qux();\n}\n',
					subject: 'a label after a fall-through comment',
				},
				{
					input: [
						'switch (foo) {\n  case 0: {\n    bar();\n    // falls through\n',
						' } // baz\n  default:\n    qux();\n}\n',
					],
					output: 'switch (foo) {\n  case 0: {\n    bar();\n    // falls through\n  } // baz\n  default:\n    qux();\n}\n',
					subject: 'a block’s `}` after `falls through`',
				},
			].flatMap((example) =>
				[
					{ character: '\t', space: 'a tab' },
					{ character: ' ', space: 'a space' },
					{ character: '\u00A0', space: 'a no-break space' },
					{ character: '\u3000', space: 'an ideographic space' },
					{
						character: '\uFEFF',
						space: 'a zero-width no-break space',
					},
				].map(({ character, space }) => ({
					...example,
					input: example.input.join(character),
					space,
				}))
			)
		)(
			'keeps trailing comments when $space precedes $subject',
			async ({ input, output: expectedOutput }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(expectedOutput);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(expectedOutput);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each(
			[
				{
					input: [
						'switch (foo) {\n  case 0:\n    bar();\n  // falls through\n',
						'case 1: // baz\n    qux();\n    break;\n}\n',
					],
					output: 'switch (foo) {\n  case 0:\n    bar();\n  // falls through\n\n  case 1: // baz\n    qux();\n    break;\n}\n',
					subject: 'a label after a fall-through comment',
					unwrapped:
						'switch (foo) {\n  case 0:\n    bar();\n  // falls through\n\n  case 1: // baz\n    qux();\n    break;\n}\n',
				},
				{
					input: [
						'switch (foo) {\n  case 0: {\n    bar();\n    // falls through\n',
						'} // baz\n  default:\n    qux();\n}\n',
					],
					output: 'switch (foo) {\n  case 0: {\n    bar();\n    // falls through\n  } // baz\n  default:\n    qux();\n}\n',
					subject: 'a block’s `}` after `falls through`',
					unwrapped:
						'switch (foo) {\n  case 0: {\n    bar();\n    // falls through\n  } // baz\n  default:\n    qux();\n}\n',
				},
				{
					input: [
						'switch (foo) {\n  case 0:\n',
						'case 1: // baz\n    qux();\n}\n',
					],
					output: 'switch (foo) {\n  case 0:\n\n  case 1: // baz\n    qux();\n}\n',
					subject: 'a label after an empty clause',
				},
			].flatMap((example) =>
				[
					{ break: 'a line separator', character: '\u2028' },
					{ break: 'a paragraph separator', character: '\u2029' },
				].map(({ break: lineBreak, character }) => ({
					...example,
					break: lineBreak,
					input: example.input.join(character),
				}))
			)
		)(
			'keeps trailing comments when $break precedes $subject',
			async ({
				input,
				output: expectedOutput,
				unwrapped = expectedOutput,
			}) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test.each(
			[
				{
					behavior: 'moves a trailing comment',
					input: ['foo(`bar', 'baz`, qux); // Comment\n'],
					output: ['// Comment\nfoo(`bar', 'baz`, qux);\n'],
					place: 'above an entire LF-delimited line',
					unwrapped: ['foo(`bar', 'baz`, qux); // Comment\n'],
				},
				{
					behavior: 'leaves a trailing directive in place',
					input: [
						'foo(`bar',
						'baz`, qux); // eslint-disable-line no-undef\n',
					],
					output: [
						'foo(`bar',
						'baz`, qux); // eslint-disable-line no-undef\n',
					],
					place: 'on an LF-delimited line',
					unwrapped: [
						'foo(`bar',
						'baz`, qux); // eslint-disable-line no-undef\n',
					],
				},
				{
					behavior: 'keeps a covered comment trailing',
					input: [
						'// eslint-disable-next-line no-undef\nfoo(`bar',
						'baz`, qux); // Comment\n',
					],
					output: [
						'/* eslint-disable-next-line no-undef */\nfoo(`bar',
						'baz`, qux); // Comment\n',
					],
					place: 'on an LF-delimited line',
					unwrapped: [
						'// eslint-disable-next-line no-undef\nfoo(`bar',
						'baz`, qux); // Comment\n',
					],
				},
				{
					behavior: 'keeps a trailing directive as `//`',
					input: [
						'// prettier-ignore\nfoo(bar,',
						'baz); // eslint-disable-line no-undef\nqux();\n',
					],
					output: [
						'/* prettier-ignore */\nfoo(bar,',
						'baz); // eslint-disable-line no-undef\nqux();\n',
					],
					place: 'on an ignored LF-delimited line',
					unwrapped: [
						'// prettier-ignore\nfoo(bar,',
						'baz); // eslint-disable-line no-undef\nqux();\n',
					],
				},
			].flatMap((example) =>
				[
					{ character: '\u2028', separator: 'a line separator' },
					{ character: '\u2029', separator: 'a paragraph separator' },
				].map(({ character, separator }) => ({
					...example,
					input: example.input.join(character),
					output: example.output.join(character),
					separator,
					unwrapped: example.unwrapped.join(character),
				}))
			)
		)(
			'$behavior $place containing $separator',
			async ({ input, output: expectedOutput, unwrapped }) => {
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		// Each case formats as it would with a space in place of the separator.
		test.each(
			[
				{
					input: [
						'/* pragma: allowlist nextline secret',
						'x */\nconst foo = "a"; // Comment\n\n// foo bar baz qux quux corge grault\nbar();\n',
					],
					output: [
						'/* pragma: allowlist nextline secret',
						'x */\nconst foo = "a"; // Comment\n\n// foo bar baz qux quux corge\n// grault\nbar();\n',
					],
					subject:
						'keeps the trailing comment below a `detect-secrets` directive in place',
				},
				{
					input: [
						'/*\n * foo bar baz qux quux corge grault\n * /* pragma: allowlist secret',
						'x */\nconst foo = "a";\n\n// foo bar baz qux quux corge grault\nbar();\n',
					],
					output: [
						'/*\n * foo bar baz qux quux corge grault\n * /* pragma: allowlist secret',
						'x */\nconst foo = "a";\n\n// foo bar baz qux quux corge\n// grault\nbar();\n',
					],
					subject:
						'preserves the block comment containing a `detect-secrets` directive',
				},
				{
					input: [
						'/**\n * ```js',
						'`x`\n * foo   bar baz qux quux corge grault\n * ```\n */\nfoo();\n',
					],
					output: [
						'/**\n * ```js',
						'`x`\n * foo   bar baz qux quux corge grault\n * ```\n */\nfoo();\n',
					],
					subject: 'preserves the body of a backtick fence',
				},
				{
					input: [
						'/**\n * [a\\',
						'b]: https://example.com/c\n * foo bar baz qux quux corge grault\n */\nfoo();\n',
					],
					output: [
						'/**\n * [a\\',
						'b]: https://example.com/c\n * foo bar baz qux quux corge grault\n */\nfoo();\n',
					],
					subject: 'keeps the link reference definition on one line',
				},
				{
					input: [
						'/**\n * > ```js',
						'`x\n * foo` bar baz qux quux corge grault garply\n */\nfoo();\n\n// foo bar baz qux quux corge grault\nbar();\n',
					],
					output: [
						'/**\n * > ```js',
						'`x\n * foo` bar baz qux quux corge grault garply\n */\nfoo();\n\n// foo bar baz qux quux corge\n// grault\nbar();\n',
					],
					subject: 'preserves the continuation of a block quote',
				},
			].flatMap((example) =>
				[
					{ character: '\u2028', separator: 'a line separator' },
					{ character: '\u2029', separator: 'a paragraph separator' },
				].map(({ character, separator }) => ({
					...example,
					input: example.input.join(character),
					output: example.output.join(character),
					separator,
				}))
			)
		)(
			'$subject when the line contains $separator',
			async ({ input, output: expectedOutput }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 30,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);
	}

	test('preserves Deno lint directives in raw block comments and wraps inactive mentions', async () => {
		const input = `/* deno-lint-ignore no-explicit-any
 * foo   bar
 */
foo(  );

/*
 * deno-lint-ignore no-explicit-any
 * baz   qux
 */
baz(  );
`;
		const options = { parser, plugins: [pluginTypeScript] };

		const output = await format(input, options);

		expect(output).toBe(`/* deno-lint-ignore no-explicit-any
 * foo   bar
 */
foo();

/*
 * deno-lint-ignore no-explicit-any baz qux
 */
baz();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('preserves SonarJS markers on block comment openers', async () => {
		const input = `const foo=1;

/* NOSONAR TODO foo bar baz qux quux corge
 * grault   garply waldo fred
 */
foo(  );

/** nOsOnAr TODO foo bar baz qux quux corge
 * plugh   xyzzy
 */
bar(  );

/**
 * NOSONAR is a named marker in prose
 * thud   foo
 */
baz(  );
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 25 };

		const output = await format(input, options);

		expect(output).toBe(`const foo = 1;

/* NOSONAR TODO foo bar baz qux quux corge
 * grault   garply waldo fred
 */
foo();

/** nOsOnAr TODO foo bar baz qux quux corge
 * plugh   xyzzy
 */
bar();

/**
 * NOSONAR is a named
 * marker in prose thud
 * foo
 */
baz();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps Semgrep markers next to the lines they suppress', async () => {
		const input = `/*
 * foo   bar baz qux quux corge
 * nosemgrep: local.demo, local.foo */
foo(  );

/**
 * grault   garply
 *
 * NOSEM */
bar(  );

/*
 * nosemgrep: local.demo
 * several words before TODO and several words after it
 * waldo   fred
 * TODO several interesting words nosemgrep
 * plugh   xyzzy
 */
baz(  );

/**
 * nosemgrep: local.demo
 * @returns several words before TODO and several words after it
 */
qux(  );
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 25 };

		const output = await format(input, options);

		expect(output).toBe(`/*
 * foo   bar baz qux quux corge
 * nosemgrep: local.demo, local.foo */
foo();

/**
 * grault   garply
 *
 * NOSEM */
bar();

/*
 * nosemgrep: local.demo
 * several words before TODO and several words after it
 * waldo fred
 * TODO several interesting words nosemgrep
 * plugh xyzzy
 */
baz();

/**
 * nosemgrep: local.demo
 * @returns several words before TODO and several words after it
 */
qux();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps a Semgrep marker immediately before the code it covers', async () => {
		const input =
			'// foo   bar\n// baz\n// NoSeM: local.demo\nfoo(  ); // qux\n\n// NOSEMGREP: local.foo\nbar(  ); // quux\n';
		const options = { parser, plugins: [pluginTypeScript] };

		const output = await format(input, options);

		expect(output).toBe(
			'// foo bar baz\n// NoSeM: local.demo\nfoo(); // qux\n\n// NOSEMGREP: local.foo\nbar(); // quux\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps Semgrep markers with the comment text they cover', async () => {
		const input = `// NoSeMgReP: local.demo
// foo bar baz qux quux corge TODO
// grault   garply
// waldo
foo(  );

// TODO sample with long prose mentioning a basic detail nosemgrep
// fred   plugh
bar(  ); // baz NOSEM
// xyzzy   thud
// foo
baz(  );

// qux\tNOSEM: local.demo
// quux
qux(  );

// NoSeM: local.demo
// eslint-disable-next-line foo
quux(  );

// NOSEM
//
corge(  );

/*
 * foo   bar
 * NOSEM */
// qux quux corge grault garply TODO
// waldo   fred
grault(  );
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 24 };

		const output = await format(input, options);

		expect(output).toBe(`// NoSeMgReP: local.demo
// foo bar baz qux quux corge TODO
// grault   garply
// waldo
foo();

// TODO sample with long prose mentioning a basic detail nosemgrep
// fred plugh
bar(); // baz NOSEM
// xyzzy thud foo
baz();

// qux\tNOSEM: local.demo
// quux
qux();

// NoSeM: local.demo
// eslint-disable-next-line foo
quux();

// NOSEM
//
corge();

/*
 * foo   bar
 * NOSEM */
// qux quux corge grault
// garply TODO waldo
// fred
grault();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps SonarJS markers on the source lines they suppress', async () => {
		const input = `const foo=1;
// NoSoNaRReason
// TODO   foo
// bar
foo(  );

// NOSONAR foo bar baz qux quux corge TODO
// grault   garply
bar(  ); //* NoSoNaR
baz(  ); /// NoSoNaR

// foo bar baz qux NoSoNaR examples
// quux   corge
qux(  );
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 24 };

		const output = await format(input, options);

		expect(output).toBe(`const foo = 1;
// NoSoNaRReason
// TODO foo bar
foo();

// NOSONAR foo bar baz qux quux corge TODO
// grault garply
bar(); //* NoSoNaR
baz(); /// NoSoNaR

// foo bar baz
// qux NoSoNaR examples
// quux corge
qux();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('rewraps prose mentioning `prettier-ignore` at a different width', async () => {
		const input = `/**
 * prettier-ignore foo bar baz qux
 */
const  foo= [1,2];

/* prettier-ignore */
bar(  );
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 80 };
		const narrowOptions = { ...options, printWidth: 20 };

		const narrowOutput = await format(input, narrowOptions);

		expect(narrowOutput).toBe(`/**
 * prettier-ignore
 * foo bar baz qux
 */
const foo = [1, 2];

/* prettier-ignore */
bar(  );
`);
		await expect(format(narrowOutput, narrowOptions)).resolves.toBe(
			narrowOutput
		);

		const wideOutput = await format(input, options);

		expect(wideOutput).toBe(`/**
 * prettier-ignore foo bar baz qux
 */
const foo = [1, 2];

/* prettier-ignore */
bar(  );
`);
		await expect(format(wideOutput, options)).resolves.toBe(wideOutput);
		await expect(format(narrowOutput, options)).resolves.toBe(wideOutput);
	});

	test('inserts one separator before a region directive after an open list fence', async () => {
		const input =
			'// Run foo with the arguments from bar.\n// - ```\n// #region Setup\nfoo();\n// #endregion\n';
		const options = { parser, plugins: [pluginTypeScript], printWidth: 24 };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			'// Run foo with the\n// arguments from bar.\n// - ```\n//\n// #region Setup\nfoo();\n// #endregion\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('keeps wrapping from creating source-map, source URL, and debug ID directives', async () => {
			const input = `// foo  bar baz #sourceMappingURL\t= foo.js.map
foo();

// foo bar baz @sourceMappingURL  = bar.js.map
bar();

// foo bar baz qux quux #sourceURL   = baz.js
baz();

// foo bar baz qux quux @sourceURL\t=qux.js
qux();

// foo bar baz qux quux #debugId = 85314830-023f-4cf1-a267-535f4e37bb17
quux();

// foo bar baz qux quux @debugId  = 85314830-023f-4cf1-a267-535f4e37bb17
corge();

// foo bar baz qux quux #sourceURL in prose
grault();

// foo bar baz qux quux @sourceURLish = foo.js
garply();

// foo bar baz qux quux #\tsourceURL = foo.js
waldo();

// foo bar baz qux quux #\u00A0sourceURL=foo.js
fred();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 26,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const referenceOutput = await format(input, referenceOptions);
			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(referenceOutput)
				.toBe(`// foo  bar baz #sourceMappingURL\t= foo.js.map
foo();

// foo bar baz @sourceMappingURL  = bar.js.map
bar();

// foo bar baz qux quux #sourceURL   = baz.js
baz();

// foo bar baz qux
// quux @sourceURL =qux.js
qux();

// foo bar baz qux quux #debugId = 85314830-023f-4cf1-a267-535f4e37bb17
quux();

// foo bar baz qux quux @debugId  = 85314830-023f-4cf1-a267-535f4e37bb17
corge();

// foo bar baz qux
// quux #sourceURL in
// prose
grault();

// foo bar baz qux quux @sourceURLish = foo.js
garply();

// foo bar baz qux quux #\tsourceURL = foo.js
waldo();

// foo bar baz qux quux #\u00A0sourceURL=foo.js
fred();
`);
			expect(output).toBe(referenceOutput);

			const secondPass = format(output, options);

			await expect(secondPass).resolves.toBe(output);
			await expect(secondPass).resolves.toBe(
				await format(referenceOutput, referenceOptions)
			);
		});

		test.each([
			{
				input: `// foo bar baz qux quux corge grault
//#\u00A0sourceMappingURL=foo.js.map
foo();
`,
				name: 'sourceMappingURL',
				output: `// foo bar baz qux quux corge
// grault
//#\u00A0sourceMappingURL=foo.js.map
foo();
`,
				space: 'a no-break space',
			},
			{
				input: `// foo bar baz qux quux corge grault
//@\uFEFFsourceURL=foo.js
foo();
`,
				name: 'sourceURL',
				output: `// foo bar baz qux quux corge
// grault
//@\uFEFFsourceURL=foo.js
foo();
`,
				space: 'a zero-width no-break space',
			},
			{
				input: `// foo bar baz qux quux corge grault
//#\u2003debugId=85314830-023f-4cf1-a267-535f4e37bb17
foo();
`,
				name: 'debugId',
				output: `// foo bar baz qux quux corge
// grault
//#\u2003debugId=85314830-023f-4cf1-a267-535f4e37bb17
foo();
`,
				space: 'an em space',
			},
			{
				input: `// foo bar baz qux quux corge grault
//#\u00A0SOURCEURL=foo.js
foo();
`,
				name: 'SOURCEURL',
				output: `// foo bar baz qux quux corge
// grault
//#\u00A0SOURCEURL=foo.js
foo();
`,
				space: 'a no-break space',
			},
			{
				input: `// foo bar baz qux quux corge grault
//# debugId=85314830-023f-4cf1-a267-535f4e37bb17
foo();
`,
				name: 'debugId',
				output: `// foo bar baz qux quux corge
// grault
//# debugId=85314830-023f-4cf1-a267-535f4e37bb17
foo();
`,
				space: 'a space',
			},
			{
				input: `// foo bar baz qux quux corge grault
//@\tsourceURL=foo.js
foo();
`,
				name: 'sourceURL',
				output: `// foo bar baz qux quux corge
// grault
//
//@\tsourceURL=foo.js
foo();
`,
				space: 'a tab',
			},
			{
				input: `// foo bar baz qux quux corge grault
//#sourceMappingURL=foo.js.map
foo();
`,
				name: 'sourceMappingURL',
				output: `// foo bar baz qux quux corge
// grault
//
//#sourceMappingURL=foo.js.map
foo();
`,
				space: 'no whitespace',
			},
		])(
			'keeps a source map comment with $space before `$name`',
			async ({ input, output: expectedOutput }) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 30,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);
	}

	test('rewraps starred coverage prose at a different width', async () => {
		const input = `/**
 * c8
 * ignore next foo bar baz qux
 */
foo(  );

/**
 * istanbul
 * ignore next foo bar baz qux
 */
bar(  );

/**
 * v8
 * ignore next foo bar baz qux
 */
baz(  );
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 80 };
		const narrowOptions = { ...options, printWidth: 20 };

		const narrowOutput = await format(input, narrowOptions);

		expect(narrowOutput).toBe(`/**
 * c8 ignore next
 * foo bar baz qux
 */
foo();

/**
 * istanbul ignore
 * next foo bar baz
 * qux
 */
bar();

/**
 * v8 ignore next
 * foo bar baz qux
 */
baz();
`);
		await expect(format(narrowOutput, narrowOptions)).resolves.toBe(
			narrowOutput
		);

		const wideOutput = await format(input, options);

		expect(wideOutput).toBe(`/**
 * c8 ignore next foo bar baz qux
 */
foo();

/**
 * istanbul ignore next foo bar baz qux
 */
bar();

/**
 * v8 ignore next foo bar baz qux
 */
baz();
`);
		await expect(format(wideOutput, options)).resolves.toBe(wideOutput);
		await expect(format(narrowOutput, options)).resolves.toBe(wideOutput);
	});

	test('preserves physical lines that contain Gitleaks suppressions', async () => {
		const input = `/*
 * foo   bar
 * baz
 * gitleaks:allow
 * qux gitleaks:allow quux corge
 * grault
 * garply   waldo
 */
foo();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 22 };

		const output = await format(input, options);

		expect(output).toBe(`/*
 * foo bar baz
 * gitleaks:allow
 * qux gitleaks:allow quux corge
 * grault garply waldo
 */
foo();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('preserves block comments containing coverage range markers', async () => {
		const [start, stop] = ['start', 'stop'];
		const input = `/*
 * foo c8
 * ignore start
 *
 * bar   baz
 */
foo();

/** @returns c8 ignore ${start} and c8 ignore ${stop}
 *
 * qux   quux corge grault
 */
bar();

/**
 * garply waldo fred plugh xyzzy v8 ignore ${stop}
 *
 * thud   foo
 */
baz();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };

		const output = await format(input, options);

		expect(output).toBe(`/*
 * foo c8
 * ignore start
 *
 * bar baz
 */
foo();

/** @returns c8 ignore ${start} and c8 ignore ${stop}
 *
 * qux   quux corge grault
 */
bar();

/**
 * garply waldo fred plugh xyzzy v8 ignore ${stop}
 *
 * thud   foo
 */
baz();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps single-line and multi-line coverage markers on their openers', async () => {
		const [start, stop] = ['start', 'stop'];
		const input = `/* c8 ignore ${start}
 * foo   bar
 */
foo();
/* c8 ignore ${stop} */
bar();

/* v8 ignore ${start} */
baz();
/* v8 ignore ${stop}
 *
 * qux   quux
 */
corge();
`;
		const options = { parser, plugins: [pluginTypeScript] };

		const output = await format(input, options);

		expect(output).toBe(input);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps Gitleaks suppressions on their original comment lines', async () => {
		const input = `// foo   bar
// baz
// gitleaks:allow
// qux quux corge grault garply gitleaks:allow
// waldo
// fred   plugh
foo(); // bargitleaks:allow
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 25 };

		const output = await format(input, options);

		expect(output).toBe(`// foo bar baz
// gitleaks:allow
// qux quux corge grault garply gitleaks:allow
// waldo fred plugh
foo(); // bargitleaks:allow
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('wraps prose below a `node:coverage disable` directive', async () => {
		const input = `/* node:coverage disable */
// The cache stores the latest response until the next request.
foo();
/* node:coverage enable */
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 40 };
		const output = await format(input, options);

		expect(output).toBe(`/* node:coverage disable */
// The cache stores the latest response
// until the next request.
foo();
/* node:coverage enable */
`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
	});

	test.each([
		'c8 ignore next 2',
		'c8 ignore next 2: fallback',
		'istanbul ignore next 2',
		'node:coverage ignore next 2',
		'v8 ignore next 2',
	])(
		'preserves the lines covered by a joined `%s` hint and wraps later prose',
		async (hint) => {
			const covered = `// // ${hint}
// This prose is long enough to wrap onto more than one line.
target();
`;
			const input = `${covered}
// This prose is long enough to wrap onto more than one line.
foo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 32,
			};

			const output = await format(input, options);

			expect(output).toBe(`${covered}
// This prose is long enough to
// wrap onto more than one line.
foo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
		}
	);

	test('wraps prose when a number follows a coverage example on a separate line', async () => {
		const input =
			'/* mention v8 ignore next\n2 */\n// This prose is long enough to wrap onto more than one line.\ntarget();\n';
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };

		const output = await format(input, options);

		expect(output).toBe(
			'/* mention v8 ignore next\n2 */\n// This prose is long enough to\n// wrap onto more than one line.\ntarget();\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('keeps a counted coverage hint intact after Prettier joins comments', async () => {
		const hint = 'istanbul ignore next 2';
		const input = `switch (x) {\ncase 1:\n// ${hint}\n//\n{ b(); }\n}\n`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 24 };
		const plainOptions = { ...options, tsCommentWrap: 'none' as const };
		let output = input;

		for (let pass = 0; pass < 4; pass += 1) {
			const plain = await format(output, plainOptions);
			output = await format(output, options);

			expect(output).toBe(plain);
		}

		await expect(format(output, options)).resolves.toBe(output);
	});

	test.each(['c8', 'istanbul'])(
		'keeps line comment reflow from changing `%s` coverage ranges',
		async (reader) => {
			const input = `// foo ${reader}
// ignore start
//
// foo   bar
foo();

// baz qux quux corge grault ${reader} ignore start
// garply   waldo
bar(); // fred ${reader} ignore stop
baz();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 32,
			};

			const output = await format(input, options);

			expect(output).toBe(`// foo ${reader}
// ignore start
//
// foo bar
foo();

// baz qux quux corge grault ${reader} ignore start
// garply waldo
bar(); // fred ${reader} ignore stop
baz();
`);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('keeps TypeScript suppression suffixes active without forming new ones in prose', async () => {
			const input = `// Remove the
// @ts-ignores later
const foo = bar();

// We should eventually remove all of these @ts-ignores once upstream types are fixed
foo();

const baz = value; // remove the @ts-expect-errors after the upgrade
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 48,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// Remove the
/* @ts-ignores later */
const foo = bar();

// We should eventually remove all of
// these @ts-ignores once upstream types are
// fixed
foo();

// remove the @ts-expect-errors after the
// upgrade
const baz = value;
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves React Refresh directives during comment reflow', async () => {
			const preserved = `// Animations keep internal state that must not survive edits
// @refresh reset
foo();

// Restart the component only when explicitly asked unless @refresh
// reset is needed
bar();

/**
 * Keep @refresh
 * reset across source edits.
 */
baz();

`;
			const input = `${preserved}// Plain prose can still join.
// The directive boundaries are separate.
qux();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 70,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output)
				.toBe(`${preserved}// Plain prose can still join. The directive boundaries are separate.
qux();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps comments in place around case variants of React Refresh and lint markers', async () => {
			const input = `// Module state resets on every edit, so this comment wraps
// @Refresh reset
// eslint-disable-next-line no-console
console.log(foo);

// Remember to add the @Refresh
// reset marker when the cache shape changes.
bar(); // @Refresh reset

/**
 * Keep @Refresh
 * reset across source edits.
 */
baz();

/* ESLint-disable */ qux(); // Explains the call
/* OXLINT-enable */ quux(); // eslint-disable-line no-console
corge(); // Ordinary trailing comments still move above the code
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 50,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// Module state resets on every edit, so this
// comment wraps
// @Refresh reset
/* eslint-disable-next-line no-console */
console.log(foo);

// Remember to add the @Refresh
// reset marker when the cache shape changes.
bar(); // @Refresh reset

/**
 * Keep @Refresh
 * reset across source edits.
 */
baz();

/* ESLint-disable */ qux(); // Explains the call
/* OXLINT-enable */ quux(); // eslint-disable-line no-console
// Ordinary trailing comments still move above the
// code
corge();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps trailing comments from crossing lint ranges', async () => {
			const preserved = `/* eslint-disable no-warning-comments */
foo();
bar(); /* eslint-enable no-warning-comments */ // TODO: fix this

`;
			const input = `${preserved}baz(); // Plain prose can still move to a line of its own.
`;
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output)
				.toBe(`${preserved}// Plain prose can still move to a line of its own.
baz();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test.each([
			{
				directive: 'c8 ignore if',
				input: '/* c8\nignore if */',
			},
			{
				directive: 'c8 ignore next',
				input: '/* c8\nignore next */',
			},
			{
				directive: 'istanbul ignore else',
				input: '// istanbul ignore else',
				output: '/* istanbul ignore else */',
			},
			{
				directive: 'node:coverage ignore else',
				input: '/* node:coverage ignore else */',
			},
			{
				directive: 'v8 ignore if',
				input: '/* v8 ignore if */',
			},
		])(
			'keeps `$directive` attached to the following statement',
			async ({ input: hint, output: expectedHint = hint }) => {
				const input = `${hint}
if (foo) bar(); // Comment

// Ordinary prose still wraps at the chosen width.
baz();
`;
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 34,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(`${expectedHint}
if (foo) bar(); // Comment

// Ordinary prose still wraps at
// the chosen width.
baz();
`);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('formats coverage hints with default counts or a target at the end of the file', async () => {
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};
			const defaultCount =
				'/* node:coverage ignore next */\nfoo(); // Comment\n';
			const endOfFile = '/* c8 ignore next 10 */\nfoo(); // Comment';
			const danglingHint = 'foo();\n/* v8 ignore next */';
			const endOfFileOutput = await format(endOfFile, options);
			const danglingHintOutput = await format(danglingHint, options);

			await expect(format(defaultCount, options)).resolves.toBe(
				defaultCount
			);
			await expect(format(defaultCount, referenceOptions)).resolves.toBe(
				defaultCount
			);

			expect(endOfFileOutput).toBe(`${endOfFile}\n`);
			await expect(format(endOfFileOutput, options)).resolves.toBe(
				endOfFileOutput
			);
			await expect(format(endOfFile, referenceOptions)).resolves.toBe(
				endOfFileOutput
			);
			await expect(
				format(endOfFileOutput, referenceOptions)
			).resolves.toBe(endOfFileOutput);
			expect(danglingHintOutput).toBe(`${danglingHint}\n`);
			await expect(format(danglingHintOutput, options)).resolves.toBe(
				danglingHintOutput
			);
			await expect(format(danglingHint, referenceOptions)).resolves.toBe(
				danglingHintOutput
			);
			await expect(
				format(danglingHintOutput, referenceOptions)
			).resolves.toBe(danglingHintOutput);
		});

		test('reflows past directive lookalikes in template text', async () => {
			const input = `const foo = \`/* v8 ignore next */\`;
// This ordinary comment has enough words to wrap across several lines.

const bar = \`/* eslint-disable */\` + 1; // Comment 1

const baz = \`/* eslint-disable-next-line */\`;
const qux = 1; // Comment 2

const quux = \`/* node:coverage ignore next 2 */\`;
// This ordinary comment has enough words to wrap across several lines.
const corge = 2; // Comment 3

const grault = \`
/* c8 ignore next 2 */
\`;
// This ordinary comment has enough words to wrap across several lines.
const garply = 3;
`;
			const expectedOutput = input
				.replaceAll('words to wrap', 'words\n// to wrap')
				.replace(
					'const bar = `/* eslint-disable */` + 1; // Comment 1',
					'// Comment 1\nconst bar = `/* eslint-disable */` + 1;'
				)
				.replace(
					'const qux = 1; // Comment 2',
					'// Comment 2\nconst qux = 1;'
				)
				.replace(
					'const corge = 2; // Comment 3',
					'//\n// Comment 3\nconst corge = 2;'
				);
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 42,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test.each(['c8', 'node:coverage', 'v8'])(
			'protects the next line after converting a `%s` hint',
			async (reader) => {
				const hint = `${reader} ignore next 2`;
				const input = `// ${hint}
const first = 1; // Covered trailing comment
const second = 2; // Comment 1
const third = 3; // Comment 2

// ${hint}
// The directly covered comment stays intact even when it exceeds the print width.
// This subsequent comment has enough words to wrap across several lines.
const fourth = 4;

// The ordinary comment has enough words to wrap across several lines.
const fifth = 5;
`;
				const expectedOutput = input
					.replaceAll(`// ${hint}`, `/* ${hint} */`)
					.replace(
						'const second = 2; // Comment 1\nconst third = 3; // Comment 2',
						'// Comment 1\nconst second = 2;\n// Comment 2\nconst third = 3;'
					)
					.replace(
						'ordinary comment has enough words to wrap',
						'ordinary comment has enough words\n// to wrap'
					);
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth: 42,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(input);
				expect(output).toBe(expectedOutput);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);

		test('converts coverage hints where their placement is safe', async () => {
			const input = `// c8 ignore next 1
// c8 ignore next 2

const first = 1; // Comment 1

const foo = {
  // c8 ignore next 2
};
// v8 ignore next 1
const second = 2; // Comment 2
const third = 3; // Comment 3

// node:coverage ignore next 10
const last = 4; // Comment 4
`;
			const options = { parser, plugins: [pluginTypeScript] };
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(input);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test.each([
			{
				name: 'an expanded branch',
				input: `// c8 ignore next 2
if (foo) { bar(); }
baz(); // Comment 1
qux(); // Comment 2
`,
				unwrapped: `// c8 ignore next 2
if (foo) {
  bar();
}
baz(); // Comment 1
qux(); // Comment 2
`,
				output: `/* c8 ignore next 2 */
if (foo) {
  bar();
}
// Comment 1
baz();
// Comment 2
qux();
`,
			},
			{
				name: 'hints on both branch openers',
				input: `if (foo) { // c8 ignore next 2
  bar(); // Comment 1
} else { // v8 ignore next
  baz(); // Comment 2
}
`,
				unwrapped: `if (foo) {
  // c8 ignore next 2
  bar(); // Comment 1
} else {
  // v8 ignore next
  baz(); // Comment 2
}
`,
				first: `if (foo) {
  // c8 ignore next 2
  bar(); // Comment 1
} else {
  // v8 ignore next
  baz(); // Comment 2
}
`,
				output: `if (foo) {
  /* c8 ignore next 2 */
  bar(); // Comment 1
} else {
  /* v8 ignore next */
  baz(); // Comment 2
}
`,
			},
		])(
			'formats coverage hints around $name',
			async ({
				output: expectedOutput,
				first = expectedOutput,
				input,
				unwrapped,
			}) => {
				const block = input.replaceAll(
					/\/\/ ((?:c8|node:coverage|v8) ignore next(?: \d+)?)/g,
					'/* $1 */'
				);
				const options = { parser, plugins: [pluginTypeScript] };
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};

				for (const settings of [options, referenceOptions]) {
					await expect(
						format(input, { ...settings, tsCommentWrap: 'none' })
					).resolves.toBe(unwrapped);
					await expect(format(input, settings)).resolves.toBe(first);
					await expect(format(first, settings)).resolves.toBe(
						expectedOutput
					);
					await expect(format(block, settings)).resolves.toBe(
						expectedOutput
					);
					await expect(
						format(expectedOutput, settings)
					).resolves.toBe(expectedOutput);
				}
			}
		);
	}
});

test.each([
	{
		context: 'a namespace suppression after a block comment',
		input: 'namespace N\n/* why */\n// oxlint-disable-line typescript/no-namespace\n.M { export const foo = 1; }\n',
		output: 'namespace N./* why */\n// oxlint-disable-line typescript/no-namespace\nM {\n\texport const foo = 1;\n}\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a tuple suppression before a global directive',
		input: 'type T = [x: any, y:\n// eslint-disable-line no-explicit-any\n// global X\nany];\n',
		output: 'type T = [\n\tx: any,\n\ty: // eslint-disable-line no-explicit-any\n\t// global X\n\tany,\n];\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a tuple suppression after a block comment',
		input: 'type T = [x: any, y:\n/* why */\n// oxlint-disable-line no-explicit-any\nany];\n',
		output: 'type T = [\n\tx: any,\n\ty: /* why */\n\t// oxlint-disable-line no-explicit-any\n\tany,\n];\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a suppression after an enum member’s comma',
		input: 'enum E {\n\tA = f<[x: any, y:\n/* n */\n// global X\nany]>(), // oxlint-disable-line no-explicit-any\n\tB,\n}\n',
		output: 'enum E {\n\tA = f<\n\t\t[\n\t\t\tx: any,\n\t\t\ty: /* n */\n\t\t\t// global X\n\t\t\tany,\n\t\t]\n\t>(), // oxlint-disable-line no-explicit-any\n\tB,\n}\n',
		settings: {},
	},
	{
		context: 'a suppression after a trailing block comment',
		input: 'type T = [x: any, y:\n/* n */\n// global X\nany]; /* why */ // oxlint-disable-line no-explicit-any\n',
		output: 'type T = [\n\tx: any,\n\ty: /* n */\n\t// global X\n\tany,\n]; /* why */ // oxlint-disable-line no-explicit-any\n',
		settings: {},
	},
	{
		context:
			'a suppression that follows a comment moved onto a tuple label',
		input: 'type T = [x: any, y:\n// why\n// eslint-disable-line no-explicit-any\nany];\n',
		output: 'type T = [\n\tx: any,\n\ty: // why\n\t// eslint-disable-line no-explicit-any\n\tany,\n];\n',
		settings: {},
	},
	{
		context: 'a suppression separated from its type by a comment',
		input: '// @ts-expect-error\n// rationale\ntype T = A extends\n/* x */\n// prose\n// global X\nstring ? 1 : 0;\n',
		output: '/* @ts-expect-error */\n// rationale\ntype T = A extends /* x */\n// prose\n// global X\nstring\n\t? 1\n\t: 0;\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a spelling suppression after a detached semicolon',
		input: 'console.log(1) // why\n;(\n\t/* cspell:disable-line */\n\t<a>\n\t\t<b />\n\t\t{c}\n\t</a>\n)',
		output: 'console.log(1) // why\n;/* cspell:disable-line */\n<a>\n\t<b />\n\t{c}\n</a>\n',
		settings: { semi: false },
	},
	{
		context: 'a suppression between two comments inside a namespace name',
		input: 'namespace N\n// one two\n// oxlint-disable-line typescript/no-namespace\n// three\n.M { export const foo = 1; }\n',
		output: 'namespace N.// one two\n// oxlint-disable-line typescript/no-namespace\n// three\nM {\n\texport const foo = 1;\n}\n',
		settings: {},
	},
	{
		context: 'a suppression above a conditional type',
		input: '// @ts-expect-error\ntype T = A extends\n/* x */\n// global X\nstring ? C : D;\n',
		output: '/* @ts-expect-error */\ntype T = A extends /* x */\n// global X\nstring\n\t? C\n\t: D;\n',
		settings: {},
	},
	{
		context: 'a suppression after a tuple',
		input: 'type T = [x: any, y:\n/* n */\n// global X\nany]; // oxlint-disable-line no-explicit-any',
		output: 'type T = [\n\tx: any,\n\ty: /* n */\n\t// global X\n\tany,\n]; // oxlint-disable-line no-explicit-any\n',
		settings: {},
	},
	{
		context: 'a suppression inside a qualified name',
		input: 'namespace N\n// one two\n// oxlint-disable-line typescript/no-namespace\n.M { export const foo = 1; }',
		output: 'namespace N.// one two\n// oxlint-disable-line typescript/no-namespace\nM {\n\texport const foo = 1;\n}\n',
		settings: {},
	},
	{
		context: 'a suppression across a comment and a detached semicolon',
		input: 'console.log(1) // why\n// note\n;(\n\t/* eslint-disable-line no-console */\n\t<a>\n\t\t<b />\n\t\t{c}\n\t</a>\n)',
		output: 'console.log(1) // why\n// note\n;/* eslint-disable-line no-console */\n<a>\n\t<b />\n\t{c}\n</a>\n',
		settings: { semi: false },
	},
	{
		context: 'a suppression after a detached semicolon',
		input: 'console.log(1) // why\n;(\n\t/* eslint-disable-line no-console */\n\t<a>\n\t\t<b />\n\t\t{c}\n\t</a>\n)',
		output: 'console.log(1) // why\n;/* eslint-disable-line no-console */\n<a>\n\t<b />\n\t{c}\n</a>\n',
		settings: { semi: false },
	},
	{
		context: 'the statement after ambiguous JSX',
		input: 'x=("a"&&<i>/</i>); // note\nfoo()',
		output: 'x = "a" && <i>/</i> // note\nfoo()\n',
		settings: { semi: false },
	},
])(
	'protects $context across passes',
	async ({ input, output: expectedOutput, settings }) => {
		for (const parser of ['typescript', 'oxc-ts']) {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tabWidth: 4,
				useTabs: true,
				...settings,
			};
			const plain = { ...options, tsCommentWrap: 'none' as const };
			let baseline = input;
			let output = await format(input, options);

			expect(output).toBe(expectedOutput);

			for (let pass = 0; pass < 4; pass++) {
				// Converting the suppression must leave its target intact.
				baseline = await format(baseline, plain);

				expect(output).toBe(
					baseline.replace(
						'// @ts-expect-error',
						'/* @ts-expect-error */'
					)
				);

				output = await format(output, options);
			}
		}
	}
);
