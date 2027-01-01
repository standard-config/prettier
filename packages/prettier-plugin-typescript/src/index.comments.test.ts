import type { Options } from 'prettier';
import { format, formatWithCursor } from 'prettier';
import { describe, expect, test } from 'vite-plus/test';
import * as pluginTypeScript from './index.ts';
import { OPTION_SETS } from './oxc-parity-cases/index.ts';
import {
	BUILT_IN_PARSER_NAMES,
	OXC_PARSER_NAMES,
	PARSERS,
} from './test-utilities/index.ts';

describe.each(PARSERS)('%s', (_, parser) => {
	test('formats comments', async () => {
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 20,
		};

		const output = await format(
			'// foo bar baz qux quux corge\nfoo(); // grault garply waldo fred\n// prettier-ignore\nbar(  );\n',
			options
		);

		expect(output).toBe(
			'// foo bar baz qux\n// quux corge\n//\n// grault garply\n// waldo fred\nfoo();\n/* prettier-ignore */\nbar(  );\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('preserves the cursor’s position within a word when touching comments merge', async () => {
		const input = '/** foo\n * bar *//** baz\n * qux\n *//** /qu|ux\n */\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 20,
		};

		const { cursorOffset, formatted } = await formatWithCursor(
			input.replace('|', ''),
			{ ...options, cursorOffset: input.indexOf('|') }
		);

		expect(formatted).toBe(
			'/**\n * foo bar\n *\n * baz qux\n *\n * /quux\n */\n'
		);
		expect(cursorOffset).toBe(formatted.indexOf('quux') + 2);
		await expect(format(formatted, options)).resolves.toBe(formatted);
	});

	test('preserves word order when a case block moves beside its label', async () => {
		const input =
			'switch (a) {\n case 1: ;\n // one two three four five six\n { b(); };\n}';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 30,
			useTabs: true,
			tabWidth: 4,
		};
		const first = await format(input, options);
		const second = await format(first, options);
		const third = await format(second, options);
		const fourth = await format(third, options);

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
			'switch (a) {\n\tcase 1: // one two three four five six\n\t{\n\t\tb();\n\t}\n}\n'
		);
		expect(second).toBe(
			'switch (a) {\n\tcase 1: { // one two three four five six\n\t\tb();\n\t}\n}\n'
		);
		expect(third).toBe(
			'switch (a) {\n\tcase 1: {\n\t\t// one two three four five six\n\t\tb();\n\t}\n}\n'
		);
		expect(fourth).toBe(
			'switch (a) {\n\tcase 1: {\n\t\t// one two three four\n\t\t// five six\n\t\tb();\n\t}\n}\n'
		);
		await expect(format(fourth, options)).resolves.toBe(fourth);
	});

	test.each(['/*', '/**'])(
		'preserves Markdown emphasis without a gutter in `%s` comments',
		async (opener) => {
			const input = `${opener}\n * Normal line\n **bold** line with many words to wrap across lines.\n */\nconst x = 1;\n`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 30,
			};
			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(output);
			expect(output).toBe(input);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test.each([
		{ syntax: 'empty imports', code: 'import {} from "./foo.js";' },
		{
			syntax: 'import attributes',
			code: 'import { foo } from "./foo.js" with {};',
		},
		{
			syntax: 'export attributes',
			code: 'export { foo } from "./foo.js" with {};',
		},
		...(parser === 'babel'
			? []
			: [
					{
						syntax: 'import assertions',
						code: 'import foo from "./foo.json" assert { type: "json" };',
					},
				]),
		...(BUILT_IN_PARSER_NAMES[parser] === 'typescript'
			? [
					{
						syntax: 'mapped types',
						code: 'type Foo = { [K in keyof Bar]: Bar[K] };',
					},
				]
			: []),
	])('preserves $syntax after merging line comments', async ({ code }) => {
		const comments = '// foo bar baz qux quux corge grault\n'.repeat(4);
		const input = `${comments}${code}\n`;
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);

		expect(output)
			.toBe(`// foo bar baz qux quux corge grault foo bar baz qux quux corge grault foo bar
// baz qux quux corge grault foo bar baz qux quux corge grault
${code}
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('ends a file of merged line comments with one newline', async () => {
		const input = '// Comment 1\n// Comment 2\n\n';
		const options = { parser, plugins: [pluginTypeScript] };
		const output = await format(input, options);

		expect(output).toBe('// Comment 1 Comment 2\n');
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('moves a trailing comment one pass after the JSX element fits on one line', async () => {
		const input = '<div\n  attr=\n  // comment\n  "foo"\n></div>;\n';
		const first = '<div attr=// comment\n"foo"></div>;\n';
		const second = '<div attr="foo"></div>; // comment\n';
		const third = '// comment\n<div attr="foo"></div>;\n';

		for (const tsCommentWrap of ['all', 'full-line', 'none'] as const) {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
			};
			const final = tsCommentWrap === 'all' ? third : second;

			await expect(format(input, options)).resolves.toBe(first);
			await expect(format(first, options)).resolves.toBe(second);
			await expect(format(second, options)).resolves.toBe(final);
			await expect(format(final, options)).resolves.toBe(final);
		}
	});

	test.each(['all', 'full-line'] as const)(
		'joins comments with `%s` one pass after Prettier puts both on their own lines',
		async (tsCommentWrap) => {
			const input =
				'function foo( // Comment 1\nbar\n) { // Comment 2\n}\n';
			const first =
				'function foo(bar) { // Comment 1\n  // Comment 2\n}\n';
			const second =
				'function foo(bar) {\n  // Comment 1\n  // Comment 2\n}\n';
			const third = 'function foo(bar) {\n  // Comment 1 Comment 2\n}\n';
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
			};
			const disabled = { ...options, tsCommentWrap: 'none' as const };

			await expect(format(input, disabled)).resolves.toBe(first);
			await expect(format(first, disabled)).resolves.toBe(second);
			await expect(format(second, disabled)).resolves.toBe(second);

			await expect(format(input, options)).resolves.toBe(first);
			await expect(format(first, options)).resolves.toBe(second);
			await expect(format(second, options)).resolves.toBe(third);
			await expect(format(third, options)).resolves.toBe(third);
		}
	);

	test.each(['all', 'full-line'] as const)(
		'parenthesizes the ternary branch only when `%s` converts the directive',
		async (tsCommentWrap) => {
			const input =
				'const foo = bar ? baz :\n// eslint-disable no-undef\nqux;\n';
			const options = {
				experimentalTernaries: true,
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
			};
			const output = await format(input, options);

			expect(output).toBe(
				'const foo =\n  bar ? baz : (\n    /* eslint-disable no-undef */\n    qux\n  );\n'
			);
			await expect(format(output, options)).resolves.toBe(output);

			const disabled = { ...options, tsCommentWrap: 'none' as const };
			const unwrapped = await format(input, disabled);

			expect(unwrapped).toBe(
				'const foo =\n  bar ? baz\n    // eslint-disable no-undef\n  : qux;\n'
			);
			await expect(format(unwrapped, disabled)).resolves.toBe(unwrapped);
		}
	);

	test('wraps line comments inside an empty object', async () => {
		const input =
			'foo({\n  // This long paragraph will exceed the configured print width and wrap.\n}, bar);\n';
		const expected =
			'foo(\n  {\n    // This long paragraph will exceed\n    // the configured print width and\n    // wrap.\n  },\n  bar,\n);\n';
		const options = { parser, plugins: [pluginTypeScript], printWidth: 40 };

		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('leaves the placement of block comments in numeric arrays to Prettier', async () => {
		const input =
			'const foo = [\n  /* The first two entries share the default\n   * size */\n  6,\n  6,\n  /* The next value comes from the\n   * runtime */\n  8,\n];\n';
		const first =
			'const foo = [\n  /* The first two entries share the default\n   * size */\n  6,\n  6, /* The next value comes from the\n   * runtime */\n  8,\n];\n';
		const second =
			'const foo = [\n  /* The first two entries share the default\n   * size */\n  6,\n  6 /* The next value comes from the\n   * runtime */, 8,\n];\n';

		for (const tsCommentWrap of ['all', 'full-line', 'none'] as const) {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 40,
				tsCommentWrap,
			};

			await expect(format(input, options)).resolves.toBe(first);
			await expect(format(first, options)).resolves.toBe(second);
			await expect(format(second, options)).resolves.toBe(second);
		}
	});

	test.each([
		[1, ' '],
		[2, '  '],
		[4, '    '],
		[8, '    '],
	] as const)(
		'indents the first tag paragraph with `tabWidth` set to %i',
		async (tabWidth, indent) => {
			const input =
				'/**\n * @param foo foo bar baz qux quux corge grault\n *\n * Second   paragraph stays exactly like this.\n */\n';
			const expected = `/**\n * @param foo foo bar baz qux\n * ${indent}quux corge grault\n *\n * Second   paragraph stays exactly like this.\n */\n`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tabWidth,
				printWidth: 32,
			};

			await expect(format(input, options)).resolves.toBe(expected);
			await expect(format(expected, options)).resolves.toBe(expected);
		}
	);

	test('keeps list padding and nested code intact below a tag', async () => {
		const input =
			'/**\n * @param foo <details>text</details>\n *\n * -   Outer\n *       ```js\n *       first();\n *       second();\n *       ```\n */\n';
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };

		await expect(format(input, options)).resolves.toBe(input);

		const list = '// -   First item has several words that need to wrap.\n';
		const wrapped =
			'// -   First item has several\n//     words that need to wrap.\n';

		await expect(format(list, options)).resolves.toBe(wrapped);
		await expect(format(wrapped, options)).resolves.toBe(wrapped);
	});

	if (parser === 'typescript' || parser === 'oxc-ts') {
		test('preserves rows of numbers below consecutive prose lines', async () => {
			const input =
				'const sizes: [number, string, number, number] = [\n\t// These are the icon sizes that designers specified in the original\n\t// specification document.\n\t/* @ts-expect-error */\n\t16, 24, 32, 48,\n];\n';

			for (const source of [
				input,
				input.replace('\t/* @ts-expect-error */\n', ''),
			]) {
				for (const tsCommentWrap of [
					'all',
					'full-line',
					'none',
				] as const) {
					const options = {
						parser,
						plugins: [pluginTypeScript],
						printWidth: 80,
						tabWidth: 4,
						useTabs: true,
						trailingComma: 'es5' as const,
						tsCommentWrap,
					};

					await expect(format(source, options)).resolves.toBe(source);
				}
			}
		});
	}

	test.each([
		{
			kind: 'line',
			input: 'let // Comment 1\n\tfoo = // Comment 2\n\tbar(\n\t\tbaz, // one two three four five six seven eight nine ten eleven twelve xxxxxxx\n\t\tqux\n\t);\n',
			first: 'let // Comment 1\n\tfoo = // Comment 2\n\t\tbar(\n\t\t\t// one two three four five six seven eight nine ten eleven twelve\n\t\t\t// xxxxxxx\n\t\t\tbaz,\n\t\t\tqux\n\t\t);\n',
			unwrapped:
				'let // Comment 1\n\tfoo = // Comment 2\n\t\tbar(\n\t\t\tbaz, // one two three four five six seven eight nine ten eleven twelve xxxxxxx\n\t\t\tqux\n\t\t);\n',
		},
		{
			kind: 'block',
			input: 'let // foo\n\tbar = // qux\n\t\t/**\n\t\t * one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen\n\t\t */\n\t\tbaz(qux);\n',
			first: 'let // foo\n\tbar = // qux\n\t\t/**\n\t\t * one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen\n\t\t */\n\t\tbaz(qux);\n',
		},
	])(
		'formats $kind comments inside a multi-line declaration',
		async ({ first, input, unwrapped = input }) => {
			const options = {
				...OPTION_SETS.config,
				parser,
				plugins: [pluginTypeScript],
			};
			const reference = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			for (const settings of [options, reference]) {
				await expect(
					format(input, { ...settings, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(format(input, settings)).resolves.toBe(first);
				await expect(format(first, settings)).resolves.toBe(first);
			}
		}
	);

	test.each([
		{
			subject: 'prose around an unconverted directive',
			input: 'const foo = cond\n\t? // Comment\n\t\t{}\n\t: bar(\n\t\t\t(x) => {\n\t\t\t\t// one two three four five six seven eight nine ten eleven\n\t\t\t\t// xxxxxx\n\t\t\t},\n\t\t\tqux // @ts-expect-error\n\t\t);\n',
		},
		{
			subject: 'prose inside a conditional expression',
			input: 'const foo = items.map(\n\t(item) =>\n\t\t// one two three four five six seven eight nine ten eleven twelve\n\t\t// thirteen\n\t\titem.enabled\n\t\t\t? // Enabled\n\t\t\t\titem.value\n\t\t\t: item.fallback // Fallback\n);\n',
		},
		{
			subject:
				'a trailing directive when a branch comment stays in place',
			input: 'const foo = cond // @ts-expect-error\n\t? bar\n\t: baz; // Fallback\n',
		},
	])('preserves $subject', async ({ input }) => {
		const options = {
			...OPTION_SETS.config,
			parser,
			plugins: [pluginTypeScript],
		};
		const reference = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		for (const settings of [options, reference]) {
			await expect(
				format(input, { ...settings, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(format(input, settings)).resolves.toBe(input);
		}
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test.each(
			[
				{
					input: '/**\n * Some long prose that exceeds the configured print width.\n *//**\n * Another long paragraph that exceeds the configured print width.\n */\n',
					output: '/**\n * Some long prose that exceeds the\n * configured print width.\n *\n * Another long paragraph that exceeds\n * the configured print width.\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps touching doc comments as separate paragraphs',
				},
				{
					input: '/*\n * foo\n *//*\n * bar\n */\nbaz();\n',
					output: '/*\n * foo\n *\n * bar\n */\nbaz();\n',
					parsers: OXC_PARSER_NAMES,
					title: 'joins touching plain comments without creating JSDoc',
				},
				{
					input: '/**\n * Use `value` with {@link Foo | the full guide}.\n *//**\n * See **this** [example](url).\n */\nfoo();\n',
					output: '/**\n * Use `value` with\n * {@link Foo | the full guide}.\n *\n * See **this** [example](url).\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 32,
					title: 'joins touching prose with inline formatting',
				},
				{
					input: 'function foo() {\n  /*\n   * A long plain comment that should wrap on its own.\n   *//**\n   * - A list item with a long description of the return value.\n   *//**\n   * @returns The value of the property after the change.\n   */\n  return true;\n}\n',
					output: 'function foo() {\n  /*\n   * A long plain comment that should\n   * wrap on its own.\n   */\n\n  /**\n   * - A list item with a long\n   *   description of the return value.\n   */\n\n  /**\n   * @returns The value of the property\n   *   after the change.\n   */\n  return true;\n}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps each comment in a mixed group at its final indentation',
				},
				{
					input: '/*\n * Plain text\n *//**\n * - A list\n *//**\n * gitleaks:allow\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 32,
					title: 'keeps a protected comment at the end of a mixed group intact',
				},
				{
					input: '/* eslint-disable-next-line no-console */\n/*\n * Plain text\n *//**\n * - A list\n */\nconsole.log(1);\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 32,
					title: 'keeps a mixed group below a next-line directive intact',
				},
				{
					input: '/**\n * @author Jane   Mary Smith <jane@example.com>\n *   and John Smith\n * @see Foo . Bar Read the guide before changing this property.\n *   Keep this line here.\n * @returns The value of the property after the change.\n */\nfoo();\n',
					output: '/**\n * @author Jane   Mary Smith <jane@example.com>\n *   and John Smith\n *\n * @see Foo . Bar Read the guide before changing this property.\n *   Keep this line here.\n *\n * @returns The value of the property\n *   after the change.\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'preserves `@author` and `@see` while wrapping the next tag',
				},
				{
					input: '/**\n * @see Foo . Bar\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 12,
					title: 'keeps a spaced member name on one line in `@see`',
				},
				{
					input: '/**\n * > The value can be empty.\n * @param foo The options that control how the renderer prints the value in the header.\n */\nfoo();\n',
					output: '/**\n * > The value can be empty.\n *\n * @param foo The options that\n *   control how the renderer\n *   prints the value in the\n *   header.\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 32,
					title: 'ends a quote before a block tag',
				},
				{
					input: '/**\n * > See `value`, {@link Foo | a} and {@link Bar | b}.\n * @param foo The options that control how the renderer prints the value in the header.\n */\nfoo();\n',
					output: '/**\n * > See `value`, {@link Foo | a} and {@link Bar | b}.\n *\n * @param foo The options that control\n *   how the renderer prints the value\n *   in the header.\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'ends a quote with code and inline links before a block tag',
				},
				{
					input: '/**\n * > @param foo A long description inside a quoted example.\n *\n * > See [the example\n * @param foo in this label](url).\n *\n * > See `the example\n * @param foo in code`.\n *\n * > See {@link Foo | an example\n * @param foo inside this label}.\n *\n * name | value\n * --- | ---\n * @param foo | a very long description in the table\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 32,
					title: 'keeps quoted tag examples and tags inside link labels and code intact',
				},
				{
					input: '/**\n * > Hello there. @author Jane\n *\n * An unrelated paragraph of prose that should wrap at the chosen width.\n */\nfunction foo() {}\n',
					output: '/**\n * > Hello there. @author Jane\n *\n * An unrelated paragraph of prose that\n * should wrap at the chosen width.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps prose below a quoted `@author` example',
				},
				{
					input: '/**\n * - > @see Foo\n *\n * An unrelated paragraph of prose that should wrap at the chosen width.\n */\nfunction foo() {}\n',
					output: '/**\n * - > @see Foo\n *\n * An unrelated paragraph of prose that\n * should wrap at the chosen width.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps prose below a quoted `@see` in a list item',
				},
				{
					input: '/**\n * > Read the example.\n * > @see Foo\n *\n * An unrelated paragraph of prose that should wrap at the chosen width.\n */\nfunction foo() {}\n',
					output: '/**\n * > Read the example.\n * > @see Foo\n *\n * An unrelated paragraph of prose that\n * should wrap at the chosen width.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps prose below `@see` on a second quoted line',
				},
				{
					input: '/**\n * > See the example.\n * @see Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					output: '/**\n * > See the example.\n *\n * @see Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'ends a quote before an unquoted `@see` and keeps its description',
				},
				{
					input: '/**\n * @param a First parameter.\n * > The value can be empty.\n * @param b Second parameter.\n * @param c Third parameter.\n */\nfoo();\n',
					output: '/**\n * @param a First parameter.\n * > The value can be empty.\n *\n * @param b Second parameter.\n * @param c Third parameter.\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'ends a quote between tags of the same kind',
				},
				{
					input: '/**\n * @param foo First.\n * codespell:ignore-next-line wrod\n *\n * @param bar The options that control how the renderer prints the value in the header.\n */\nfunction foo() {}\n',
					output: '/**\n * @param foo First.\n * codespell:ignore-next-line wrod\n *\n * @param bar The options that control\n *   how the renderer prints the value\n *   in the header.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'keeps a blank line covered by Codespell between parameter descriptions',
				},
				{
					input: '/**\n * @see Foo . Bar\n *\n * @see Foo . Baz\n */\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'preserves breaks between consecutive `@see` tags',
				},
				{
					input: '/**\n * @param foo > The value can be empty.\n * @param bar Some other value.\n */\nfunction foo() {}\n',
					output: '/**\n * @param foo > The value can be empty.\n *\n * @param bar Some other value.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'ends a quote that starts on the preceding `@param` line',
				},
				{
					input: '/**\n * @param foo The options that control how the renderer prints the value in the header.\n *\n * ~~~\n * @param bar an example inside the fence\n * ~~~\n */\nfunction foo() {}\n',
					output: '/**\n * @param foo The options that control\n *   how the renderer prints the value\n *   in the header.\n *\n * ~~~\n * @param bar an example inside the fence\n * ~~~\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps a description above a fenced tag example',
				},
				{
					input: '/**\n * @param width - The rendered width, which has to be at least 2*x for the grid to line up.\n * @param height - The rendered height, which has to be at least 3*y for the grid to line up.\n */\nfunction foo() {}\n',
					output: '/**\n * @param width - The rendered width,\n *   which has to be at least 2*x for\n *   the grid to line up.\n * @param height - The rendered height,\n *   which has to be at least 3*y for\n *   the grid to line up.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps tags when asterisks span two descriptions',
				},
				{
					input: '/**\n * > At least 2**x.\n * @param a The size of the 3**y grid in display units.\n */\nfunction foo() {}\n',
					output: '/**\n * > At least 2**x.\n *\n * @param a The size of the 3**y grid in\n *   display units.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'ends a quote when strong emphasis spans a tag',
				},
				{
					input: '/**\n * > At least 2~~x.\n * @param a The size of the 3~~y grid in display units.\n */\nfunction foo() {}\n',
					output: '/**\n * > At least 2~~x.\n *\n * @param a The size of the 3~~y grid in\n *   display units.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'ends a quote when strikethrough spans a tag',
				},
				{
					input: '/**\n * See [the guide](url "a title\n * that continues") now.\n *//**\n * Second comment here.\n */\nfunction foo() {}\n',
					output: '/**\n * See [the guide](url "a title\n * that continues") now.\n *\n * Second comment here.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'joins touching paragraphs with a multi-line link title',
				},
				{
					input: '/**\n * Use a | b |---| c\n *//**\n * Second comment here.\n */\nfunction foo() {}\n',
					output: '/**\n * Use a | b |---| c\n *\n * Second comment here.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'joins touching paragraphs that contain a table-like pipe',
				},
				{
					input: '/*\n * foo\n *//**\n * bar\n */\nfunction baz() {}\n',
					output: '/*\n * foo\n */\n\n/**\n * bar\n */\nfunction baz() {}\n',
					parsers: OXC_PARSER_NAMES,
					title: 'preserves JSDoc after a touching plain comment',
				},
				{
					input: '/**\n * foo\n *//*\n * bar\n */\nfunction baz() {}\n',
					output: '/**\n * foo\n */\n\n/*\n * bar\n */\nfunction baz() {}\n',
					parsers: OXC_PARSER_NAMES,
					title: 'keeps a touching plain comment out of JSDoc',
				},
				{
					input: '/** foo\n * bar *//** baz\n * qux *//**\n * quux\n */\n',
					output: '/**\n * foo bar\n *\n * baz qux\n *\n * quux\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'keeps prose on both sides of touching delimiters',
				},
				{
					input: '/**\n * foo bar baz qux quux corge\n */\n/**\n * grault garply waldo fred\n */\nbaz();\n',
					output: '/**\n * foo bar baz qux\n * quux corge\n */\n/**\n * grault garply\n * waldo fred\n */\nbaz();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'wraps separate block comments independently',
				},
				{
					input: '/**\n * foo\n *//**\n *\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'keeps empty comments in a touching group',
				},
				{
					input: '/**\n * foo\n *//**\n * @type {Foo}\n */\nconst bar = 1;\n',
					output: '/**\n * foo\n */\n\n/**\n * @type {Foo}\n */\nconst bar = 1;\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'keeps JSDoc tags in their own comment',
				},
				{
					input: '/**\n * See `an example\n * @param foo in code`.\n *//**\n * Second comment here.\n */\nfunction foo() {}\n',
					output: '/**\n * See `an example\n * @param foo in code`.\n */\n\n/**\n * Second comment here.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'separates touching comments when TypeScript reads a tag in a code span',
				},
				{
					input: '/**\n * Details. @param foo First parameter.\n *//**\n * This explains the declaration.\n */\nfunction foo() {}\n',
					output: '/**\n * Details. @param foo First parameter.\n */\n\n/**\n * This explains the declaration.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'separates touching doc comments with a tag after prose',
				},
				...[
					{
						example: 'Use @Input() to pass data.',
						subject: 'a decorator',
					},
					{
						example: 'Run `npm add @scope/package` first.',
						subject: 'a package name in a code span',
					},
					{
						example: 'Import from @/components instead.',
						subject: 'a path alias',
					},
					{
						example: 'Use @scope/package for rendering.',
						subject: 'a scoped package name',
					},
				].map(({ example, subject }) => ({
					input: `/**\n * ${example}\n *//**\n * This explains the declaration.\n */\nfunction foo() {}\n`,
					output: `/**\n * ${example}\n */\n\n/**\n * This explains the declaration.\n */\nfunction foo() {}\n`,
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: `separates touching JSDoc when TypeScript reads ${subject} as a tag`,
				})),
				{
					input: '/**\n * See a@b.c, (@x), `@y`, and @ alone.\n *//**\n * This explains the declaration.\n */\nfunction foo() {}\n',
					output: '/**\n * See a@b.c, (@x), `@y`, and @ alone.\n *\n * This explains the declaration.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'joins touching JSDoc with an email address and a standalone `@`',
				},
				{
					input: '/**\n * @author: Jane Doe works with a team of people writing tools for the developers in our organization.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'preserves `@author` followed by a colon',
				},
				{
					input: '/**\n * > A quote.\n * @see: Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					output: '/**\n * > A quote.\n *\n * @see: Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'preserves `@see` followed by punctuation after a quote',
				},
				{
					input: '/**\n * @see-also Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					output: '/**\n * @see-also Foo . Bar Read the guide\n *   before changing this property.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps a tag whose name starts with `@see`',
				},
				{
					input: '/*\n * See `an example\n * @param foo in code`.\n *//*\n * Second comment here.\n */\nfunction foo() {}\n',
					output: '/*\n * See `an example @param foo in code`.\n *\n * Second comment here.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'joins touching plain comments with a tag example in a code span',
				},
				{
					input: '/**\n * An unrelated paragraph of prose that should wrap at the chosen width.\n *\n * Contributors: @author Jane Mary Smith and John Smith\n *   and another contributor\n * With the same name.\n */\nfunction foo() {}\n',
					output: '/**\n * An unrelated paragraph of prose that\n * should wrap at the chosen width.\n *\n * Contributors: @author Jane Mary Smith and John Smith\n *   and another contributor\n * With the same name.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'preserves `@author` after prose and wraps the preceding paragraph',
				},
				{
					input: '/**\n * Documentation: @see Foo . Bar Read the guide before changing this property.\n * @returns The value of the property after the change.\n */\nfunction foo() {}\n',
					output: '/**\n * Documentation: @see Foo . Bar Read the guide before changing this property.\n *\n * @returns The value of the property\n *   after the change.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'preserves `@see` after prose and wraps the following block tag',
				},
				{
					input: '/**\n * @param x More information @see Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'preserves `@see` inside a parameter description',
				},
				{
					input: '/**\n * @param foo The options to use.\n * Details: @see Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'keeps a continuation with `@see` separate from the parameter name',
				},
				{
					input: '/**\n * @param foo The options that control how the renderer prints the value in the header.\n *\n * Details: @see Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					output: '/**\n * @param foo The options that control\n *   how the renderer prints the value\n *   in the header.\n *\n * Details: @see Foo . Bar Read the guide before changing this property.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps a parameter description above a paragraph with `@see`',
				},
				{
					input: '/**\n * Details. @see{@link Foo | the full guide} before changing the value.\n *//**\n * This explains the declaration.\n */\nfunction foo() {}\n',
					output: '/**\n * Details. @see{@link Foo | the full guide} before changing the value.\n */\n\n/**\n * This explains the declaration.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'keeps `@see` before an inline link separate from a touching comment',
				},
				{
					input: '/**\n * See {@link Foo | using @see here}.\n *//**\n * Second comment here.\n */\nfunction foo() {}\n',
					output: '/**\n * See {@link Foo | using @see here}.\n *\n * Second comment here.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'joins touching JSDoc with a tag example in an inline link',
				},
				{
					input: '/**\n * ~~~\n * Example: @see Lookup\n * ~~~\n *\n * An unrelated paragraph of prose that should wrap at the chosen width.\n */\nfunction foo() {}\n',
					output: '/**\n * ~~~\n * Example: @see Lookup\n * ~~~\n *\n * An unrelated paragraph of prose that\n * should wrap at the chosen width.\n */\nfunction foo() {}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps prose below a fenced example containing `@see`',
				},
				{
					input: '/**\n * foo\n *//**\n * <pre>\n * bar\n * </pre>\n */\n',
					output: '/**\n * foo\n */\n\n/**\n * <pre>\n * bar\n * </pre>\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'keeps literal blocks in their own comment',
				},
				{
					input: '/**\n * Read [foo].\n *//**\n * foo\\\n * bar\n */\n',
					output: '/**\n * Read [foo].\n *\n * foo\\\n * bar\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'joins touching paragraphs while preserving a hard line break',
				},
				...[
					{ content: '[foo]: /bar', subject: 'a link definition' },
					{ content: '- foo', subject: 'a list item' },
					{ content: 'foo\n * -', subject: 'a setext heading' },
					{ content: ' > foo', subject: 'an indented quote' },
					{ content: '    foo();', subject: 'indented code' },
				].map(({ content, subject }) => ({
					input: `/**\n * Read [foo].\n *//**\n * ${content}\n */\n`,
					output: `/**\n * Read [foo].\n */\n\n/**\n * ${content}\n */\n`,
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: `separates touching comments with ${subject}`,
				})),
				{
					input: '/**\n * Read [foo].\n *//**\n * \u00A0@type {string}\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'keeps touching comments with a tag after a no-break space intact',
				},
				{
					input: '/*\n * foo\n *//*\n * wrod // codespell:ignore wrod\n * foo\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'keeps a Codespell suppression on its original line when comments touch',
				},
				{
					input: '// foo\n// bar baz qux quux corge grault\n//\n// garply\n// waldo fred\n//\n// cspell:disable-next-line\n// foo bar baz qux quux corge grault\n// qux\n// quux\n\n// foo\n',
					output: '// foo bar baz qux\n// quux corge grault\n//\n// garply waldo fred\n//\n// cspell:disable-next-line\n// foo bar baz qux quux corge grault\n// qux\n// quux\n\n// foo\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 20,
					title: 'wraps line comments around paragraph breaks and CSpell targets',
				},
				{
					input: '/*\n * foo\n *//* oxlint-disable no-debugger\n */\ndebugger;\n',
					parsers: OXC_PARSER_NAMES,
					title: 'keeps `oxlint-disable` separate from a touching block comment',
				},
				{
					input: '/* oxlint-disable no-debugger */\n/*\n * foo\n *//* oxlint-enable no-debugger\n */\ndebugger;\n',
					parsers: OXC_PARSER_NAMES,
					title: 'keeps `oxlint-enable` separate from a touching block comment',
				},
				{
					input: 'switch (foo) {\n  case 1:\n    bar();\n  /*\n   * foo bar baz qux quux corge grault garply\n   *//* no default\n   */\n}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 25,
					title: 'keeps touching comments with a `no default` marker intact',
				},
				{
					input: '/*\n * foo bar baz qux quux corge grault garply\n *//* eslint-disable no-debugger\n *//*\n * foo bar baz qux quux corge grault garply\n */\ndebugger;\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 25,
					title: 'keeps prose touching both sides of an ESLint directive intact',
				},
				{
					input: 'switch (foo) {\n  case 1:\n    bar();\n  /*\n   * foo bar baz qux quux corge grault garply\n   *//* falls through\n   */\n  case 2:\n    baz();\n}\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 25,
					title: 'keeps touching comments with a fall-through marker intact',
				},
				{
					input: '/*\n * cspell:disable-next-line *//*\n * this word is misspeled\n *//*\n * foo bar baz qux quux corge\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 18,
					title: 'keeps touching comments across CSpell’s target line intact',
				},
				{
					input: '/*\n * foo bar baz qux quux corge\n *//* cspell:disable-next-line\n * this word is misspeled\n */\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 18,
					title: 'keeps prose touching a CSpell next-line directive intact',
				},
				{
					input: '/* cspell:disable-next-line\n *//* misspeled\n */\n',
					parsers: OXC_PARSER_NAMES,
					title: 'keeps a second block’s opening text on the line covered by CSpell',
				},
				{
					input: '/*\n * cspell:disable-line *//* misspeled\n */\n',
					parsers: OXC_PARSER_NAMES,
					title: 'keeps text after a CSpell suppression on the shared line',
				},
				...[
					'codespell:ignore wrod',
					'cspell:disable-line',
					'nosemgrep',
					'trufflehog:ignore',
				].map((marker) => ({
					input: `/*\n * foo bar baz qux quux corge wrod *//* ${marker}\n */\n`,
					parsers: OXC_PARSER_NAMES,
					printWidth: 25,
					title: `keeps text before \`${marker}\` on the shared line`,
				})),
				{
					input: 'let foo: // bar\n// oxlint-disable-line no-unused-vars\nnumber;\n',
					output: 'let foo: // bar\n/* oxlint-disable-line no-unused-vars */\nnumber;\n',
					title: 'keeps an Oxlint suppression below a trailing comment',
				},
				{
					input: 'let foo: // bar\n/* @ts-expect-error */\nMissing;\n',
					title: 'keeps a TypeScript suppression below a trailing comment',
				},
				{
					input: 'class Foo {\n  foo: // bar\n  // baz qux quux\n  T;\n}\n',
					output: 'class Foo {\n  foo: // bar\n  // baz qux quux\n  T;\n}\n',
					printWidth: 14,
					title: 'keeps wrapped prose below a trailing comment on a class field',
				},
				{
					input: '// Comment before the istanbul ignore next hint\nfoo();\n',
					output: '// Comment before\n// the istanbul ignore\n// next hint\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 24,
					title: 'wraps prose without creating an `istanbul` coverage hint',
				},
				{
					input: '// Comment before the v8 ignore next hint\nfoo();\n',
					output: '// Comment before\n// the v8 ignore next\n// hint\nfoo();\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 22,
					title: 'wraps prose without creating a `v8` coverage hint',
				},
				{
					input: '// 1. Read the configuration.\n// #region Setup\n// The scripts that import this file\n// read the configuration before the first request.\nfoo();\n// #endregion\n',
					output: '// 1. Read the configuration.\n//\n// #region Setup\n//\n// The scripts that import this file\n// read the configuration before the\n// first request.\nfoo();\n// #endregion\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'wraps prose below a region marker that ends a numbered list',
				},
				{
					input: '// - Check the settings.\n//       #region Setup\n// #region Defaults\n// Read the configuration before running any commands.\nfoo();\n// #endregion\n// #endregion\n',
					output: '// - Check the settings.\n//\n//       #region Setup\n//\n// #region Defaults\n//\n// Read the configuration before running\n// any commands.\nfoo();\n// #endregion\n// #endregion\n',
					parsers: OXC_PARSER_NAMES,
					printWidth: 40,
					title: 'separates a region marker from an indented code example in a list',
				},
				{
					input: '/// <reference types="vite/client" />\n// foo bar baz qux quux corge\n',
					output: '/// <reference types="vite/client" />\n//\n// foo bar baz qux\n// quux corge\n',
					printWidth: 20,
					title: 'wraps prose below a triple-slash reference',
				},
				{
					input: '#!/usr/bin/env node\n\n/* foo */\n/// <reference types="foo" />\n// foo bar baz qux quux corge\n',
					output: '#!/usr/bin/env node\n\n/* foo */\n/// <reference types="foo" />\n//\n// foo bar baz qux\n// quux corge\n',
					printWidth: 20,
					title: 'recognizes a triple-slash reference after a shebang and a block comment',
				},
				{
					input: 'const foo = 1;\n/// <reference types="foo" />\n// eslint-disable no-debugger\ndebugger;\n',
					parsers: OXC_PARSER_NAMES,
					title: 'keeps an ESLint comment in a literal HTML block after code',
				},
				{
					input: '/// <reference types="node" />\n// eslint-disable no-debugger\ndebugger;\n',
					output: '/// <reference types="node" />\n/* eslint-disable no-debugger */\ndebugger;\n',
					parsers: OXC_PARSER_NAMES,
					title: 'converts an ESLint directive below `/// <reference … />`',
				},
				{
					input: '/// <reference types="node" />\n// Keep the breakpoints in this file.\n// eslint-disable no-debugger\ndebugger;\n',
					output: '/// <reference types="node" />\n//\n// Keep the breakpoints in this file.\n/* eslint-disable no-debugger */\ndebugger;\n',
					parsers: OXC_PARSER_NAMES,
					title: 'converts a directive below header prose on the first pass',
				},
				{
					input: '// <reference types="node" />\n// eslint-disable no-debugger\ndebugger;\n',
					output: '// <reference types="node" />\n// eslint-disable no-debugger\ndebugger;\n',
					parsers: OXC_PARSER_NAMES,
					title: 'keeps an ESLint directive as a line comment below `// <reference … />`',
				},
				{
					input: '/// <amd-dependency path="foo" />\n// foo bar baz qux quux corge\n',
					output: '/// <amd-dependency path="foo" />\n//\n// foo bar baz qux\n// quux corge\n',
					printWidth: 20,
					title: 'wraps prose below a triple-slash `amd-dependency` directive',
				},
				{
					input: '/// <amd-module name="foo" />\n// eslint-disable no-console\nconsole.log(foo);\n',
					output: '/// <amd-module name="foo" />\n/* eslint-disable no-console */\nconsole.log(foo);\n',
					title: 'converts an ESLint directive below an `amd-module` directive',
				},
				{
					input: '/// <reference-example>\n// foo    bar baz qux quux corge grault\n',
					printWidth: 25,
					title: 'preserves a triple-slash HTML block whose tag starts with `reference-`',
				},
				{
					input: '/// <reference-example types="foo" />\n// foo    bar baz qux quux corge grault\n',
					printWidth: 25,
					title: 'preserves a self-closing custom tag with a `types` attribute',
				},
				{
					input: '/// <reference types="foo">\n// foo    bar baz qux quux corge grault\n',
					printWidth: 25,
					title: 'preserves a triple-slash HTML block with an opening `reference` tag',
				},
				{
					input: '/// <amd-module path="foo" />\n// foo    bar baz qux quux corge grault\n',
					printWidth: 25,
					title: 'preserves a triple-slash `amd-module` tag without a name',
				},
				{
					input: '/// <reference data-note="use /> here" types="foo" />\n// foo bar baz qux quux corge grault\n',
					output: '/// <reference data-note="use /> here" types="foo" />\n//\n// foo bar baz qux quux\n// corge grault\n',
					printWidth: 25,
					title: 'wraps prose below a reference with `/>` inside a quoted attribute',
				},
				{
					input: '/// <REFERENCE preserve="true" types="foo" />\n// foo bar baz qux quux corge grault\n',
					output: '/// <REFERENCE preserve="true" types="foo" />\n//\n// foo bar baz qux quux\n// corge grault\n',
					printWidth: 25,
					title: 'wraps prose below a capitalized reference with multiple attributes',
				},
				{
					input: '// <reference types="vite/client" />\n// foo bar baz qux quux corge\n',
					printWidth: 20,
					title: 'preserves an HTML block that starts with a two-slash `reference` tag',
				},
				{
					input: '// ```ts\n/// <reference types="vite/client" />\n// foo bar baz qux quux corge\n// ```\n',
					printWidth: 20,
					title: 'preserves a fenced example containing a triple-slash reference',
				},
			]
				.filter(({ parsers = ['oxc-ts'] }) => parsers.includes(parser))
				.flatMap((example) =>
					(['all', 'full-line'] as const).map((tsCommentWrap) => ({
						output: example.input,
						...example,
						tsCommentWrap,
					}))
				)
		)(
			'$title with `$tsCommentWrap`',
			async ({
				input,
				output: expectedOutput,
				printWidth = 80,
				tsCommentWrap,
			}) => {
				const options = {
					parser,
					plugins: [pluginTypeScript],
					printWidth,
					tsCommentWrap,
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

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('keeps punctuation next to inline tags at the start of JSDoc tag text', async () => {
			const input = `/**
 * @see {@link A}, {@link B}
 * @deprecated {@link Other}.
 * @returns {@link C}.
 * @param {{label: string}} [foo] - See {@link D}, then
 *     use the label.
 */
export function bar(foo) {}
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 65,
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
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`/**
 * @see {@link A}, {@link B}
 *
 * @deprecated {@link Other}.
 *
 * @returns {@link C}.
 *
 * @param {{label: string}} [foo] - See {@link D}, then use the
 *   label.
 */
export function bar(foo) {}
`);
			await expect(format(output, options)).resolves.toBe(output);
			expect(output).toBe(referenceOutput);
			await expect(
				format(referenceOutput, referenceOptions)
			).resolves.toBe(output);
		});

		test('keeps JSDoc `@import` tags as written', async () => {
			const input = `/** @import { foo, bar, baz } from "./some/module.js" */

/**
 * Ordinary words in the description still wrap to the configured width.
 *
 * @import * as qux from "./some/module.js"
 * @import Quux from "./some/module.js"
 * @import { corge } from "./some/module.js" with { "resolution-mode": "import" }
 * @param {Quux} grault Ordinary words in the parameter description still wrap.
 */
export function garply(grault) {}

/**
 * @import { waldo, fred }
 *     from "./some/module.js"
 * @returns {waldo} Ordinary words in the return description still wrap.
 */
export function plugh() {}

/** @IMPORT { xyzzy } from "./some/module.js" */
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
			expect(output).toBe(`/**
 * @import { foo, bar, baz } from "./some/module.js"
 */

/**
 * Ordinary words in the description
 * still wrap to the configured width.
 *
 * @import * as qux from "./some/module.js"
 * @import Quux from "./some/module.js"
 * @import { corge } from "./some/module.js" with { "resolution-mode": "import" }
 *
 * @param {Quux} grault Ordinary words
 *   in the parameter description still
 *   wrap.
 */
export function garply(grault) {}

/**
 * @import { waldo, fred }
 *     from "./some/module.js"
 *
 * @returns {waldo} Ordinary words in
 *   the return description still wrap.
 */
export function plugh() {}

/**
 * @IMPORT { xyzzy } from "./some/module.js"
 */
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps mixed-case JSDoc `@example` sections as written', async () => {
			const input = `/**
 * Ordinary words in the description still wrap to the configured width.
 *
 * @Example
 * foo(bar, { baz: 'qux', quux: 'corge' }, grault);
 *   garply(waldo);
 * @param fred Ordinary words in the parameter description still wrap.
 */
export function plugh(fred) {}

/** @EXAMPLE xyzzy(bar, { baz: 'qux', quux: 'corge' }, thud); */

/**
 * @examples foo(bar, { baz: 'qux', quux: 'corge' }, grault);
 */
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
			expect(output).toBe(`/**
 * Ordinary words in the description
 * still wrap to the configured width.
 *
 * @Example
 * foo(bar, { baz: 'qux', quux: 'corge' }, grault);
 *   garply(waldo);
 *
 * @param fred Ordinary words in the
 *   parameter description still wrap.
 */
export function plugh(fred) {}

/**
 * @EXAMPLE xyzzy(bar, { baz: 'qux', quux: 'corge' }, thud);
 */

/**
 * @examples foo(bar, { baz: 'qux',
 *   quux: 'corge' }, grault);
 */
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test('keeps blank lines and tags after a protected JSDoc opener', async () => {
		const input = `/** NOSONAR
 *
 *
 * @returns foo   bar
 */
foo();

/** cspell:disable-line
 *
 * @returns foo   bar
 */
bar();

/** cspell:disable-next-line
 *
 * @returns foo   bar
 */
baz();

// cspell:disable-next-line
/** foo   bar
 *
 * @returns foo   bar
 */
qux();

/** cspell:disable-next-line
 * @returns foo   bar
 */
quux();
`;
		const options = { parser, plugins: [pluginTypeScript] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(input);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test.each([
		{
			context: 'after a list item containing an HTML block',
			input: '// - <pre>\n//   foo  bar\n// This paragraph should wrap after the list.\nfoo();\n',
			output: '// - <pre>\n//   foo  bar\n// This paragraph should\n// wrap after the list.\nfoo();\n',
			printWidth: 24,
		},
		{
			context: 'with an unmatched backtick after a quoted code fence',
			input: '/**\n * > ```\n * This paragraph has an unmatched ` at the end.\n * > foo ` bar\n */\n',
			output: '/**\n * > ```\n * This paragraph has\n * an unmatched ` at\n * the end.\n * > foo ` bar\n */\n',
			printWidth: 23,
		},
		{
			context: 'with a numbered continuation after a quoted code fence',
			input: '/**\n * > ```\n * Foo bar baz qux\n * 2. quux corge grault garply waldo\n */\nfoo();\n',
			output: '/**\n * > ```\n * Foo bar baz qux 2.\n * quux corge grault\n * garply waldo\n */\nfoo();\n',
			printWidth: 24,
		},
		{
			context: 'after a heading with an unmatched backtick',
			input: '/**\n * Intro.\n * ## Foo` bar\n * A `code span` and some more words here\n * foo ` | bar\n */\nfoo();\n',
			output: '/**\n * Intro.\n * ## Foo` bar\n * A `code span` and\n * some more words here\n * foo ` | bar\n */\nfoo();\n',
			printWidth: 23,
		},
	])(
		'wraps prose $context',
		async ({ input, output: expectedOutput, printWidth }) => {
			const options = { parser, plugins: [pluginTypeScript], printWidth };

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('keeps a code fence in a parent list item after a nested JSDoc list', async () => {
		const input =
			'/**\n * @param foo <details>text</details>\n *\n * - Outer\n *   - Middle\n *     - Inner\n *     ```js\n *     first();\n *     second();\n *     ```\n *\n * Keep the example above in the documentation and wrap this paragraph below it when the line is long.\n */\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 40,
		};

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			'/**\n * @param foo <details>text</details>\n *\n * - Outer\n *   - Middle\n *     - Inner\n *     ```js\n *     first();\n *     second();\n *     ```\n *\n * Keep the example above in the documentation and wrap this paragraph below it when the line is long.\n */\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('wraps list continuations without creating directives', async () => {
		const input = `// - foo cspell:disable-line
//   c8
//   ignore next
foo();

// - foo cspell:disable-line
//   eslint
//   no-console: off
bar();

// - foo cspell:disable-line
//   foo   bar
//   baz qux quux corge grault
baz();

// - foo cspell:disable-line
//   foo   bar
// eslint
//   qux   quux
qux();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 32 };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(`// - foo cspell:disable-line
//   c8
//   ignore next
foo();

// - foo cspell:disable-line
//   eslint
//   no-console: off
bar();

// - foo cspell:disable-line
//   foo bar baz qux quux corge
//   grault
baz();

// - foo cspell:disable-line
//   foo bar
// eslint
//   qux   quux
qux();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('keeps code spans with matching backtick runs on one line', async () => {
			const input =
				'// foo bar baz qux ``quux `corge`  grault ```garply``` `` waldo fred plugh xyzzy thud\nfoo();\n';
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 25,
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
				'// foo bar baz qux\n// ``quux `corge`  grault ```garply``` ``\n// waldo fred plugh xyzzy\n// thud\nfoo();\n'
			);
			expect(output).toBe(referenceOutput);

			const secondPass = format(output, options);

			await expect(secondPass).resolves.toBe(output);
			await expect(secondPass).resolves.toBe(
				await format(referenceOutput, referenceOptions)
			);
		});

		test.each([
			{
				input: '/**\n * @param mode - 1. fast   path\n * @returns - * foo   bar\n * @returns - - [ ] fast   path\n */\nfoo();\n',
				output: '/**\n * @param mode - 1. fast\n *   path\n *\n * @returns - * foo bar\n * @returns - - [ ] fast\n *   path\n */\nfoo();\n',
				printWidth: 24,
				subject:
					'keeps the separator before list markers in tag descriptions',
			},
			{
				input: '/**\n * Items:\n * - `{@`   opens a tag and\n * - `}`   closes it\n */\nfoo();\n',
				output: '/**\n * Items:\n * - `{@` opens a\n *   tag and\n * - `}` closes it\n */\nfoo();\n',
				printWidth: 20,
				subject:
					'keeps list items separate around examples of inline tag delimiters',
			},
			{
				input: '/**\n * foo bar baz qux alpha a | b |---|---|\n *\n * Ordinary words keep wrapping near a | b.\n */\nfoo();\n\n// foo bar baz qux alpha a | b |---|---|\nbar();\n',
				output: '/**\n * foo bar baz qux alpha a | b |---|---|\n *\n * Ordinary words\n * keep wrapping\n * near a | b.\n */\nfoo();\n\n// foo bar baz qux alpha a | b |---|---|\nbar();\n',
				printWidth: 20,
				subject: 'wraps prose with pipes without creating a table',
			},
			{
				input: '/**\n * -   foo \\\n *   baz **foo <a href="x  y">\n *\n * Ordinary words wrap here.\n */\nfoo();\n',
				output: '/**\n * -   foo \\\n *   baz **foo <a href="x  y">\n *\n * Ordinary\n * words wrap\n * here.\n */\nfoo();\n',
				printWidth: 14,
				subject: 'keeps HTML in a list continuation after a hard break',
			},
			{
				input: '/**\n * See [optional long label that was wrapped by\n * the author by hand](https://example.com/a) now.\n *\n * @param key See [optional long label that was wrapped by the author by hand](https://example.com/a) now.\n */\nfoo();\n\n// See [optional long label that was wrapped by the author by hand](https://example.com/a) now.\nbar();\n',
				output: '/**\n * See [optional long label that was wrapped by\n * the author by hand](https://example.com/a) now.\n *\n * @param key See [optional long label that was\n *   wrapped by the author by\n *   hand](https://example.com/a) now.\n */\nfoo();\n\n// See [optional long label that was wrapped by\n// the author by hand](https://example.com/a) now.\nbar();\n',
				printWidth: 50,
				subject: 'wraps Markdown link labels as prose',
			},
			{
				input: '//\tglobal foo\nfoo();\n\n//     eslint-disable-next-line foo\nbar();\n\n// foo bar\n//\n//\tprettier-ignore\nbaz(  );\n\n// foo | bar\n// ---|---\n// row | cell\n// eslint-disable-next-line foo\nqux();\n\n// ```\n//     global foo\n// ```\nfoo();\n',
				output: '//\tglobal foo\nfoo();\n\n//     eslint-disable-next-line foo\nbar();\n\n// foo bar\n//\n//\tprettier-ignore\nbaz(  );\n\n// foo | bar\n// ---|---\n// row | cell\n// eslint-disable-next-line foo\nqux();\n\n// ```\n//     global foo\n// ```\nfoo();\n',
				printWidth: 32,
				subject:
					'preserves directives inside code blocks and table rows',
			},
			{
				input: '/**\n * - `{@link Foo`   opens\n * - `}`   closes\n *\n * See `{@link Foo` and some more words about the end `}` after a label\n *\n * Use `foo` and {@link Foo | this is the full guide} here.\n */\nfoo();\n',
				output: '/**\n * - `{@link Foo` opens\n * - `}` closes\n *\n * See `{@link Foo` and some more\n * words about the end `}` after a\n * label\n *\n * Use `foo` and\n * {@link Foo | this is the full guide}\n * here.\n */\nfoo();\n',
				printWidth: 34,
				subject:
					'distinguishes inline tags from tag fragments in code spans',
			},
			{
				input: '/**\n * alpha beta | :--\n *\n * alpha beta | --:\n *\n * alpha beta | :-:\n *\n * alpha beta | gamma delta\n */\nfoo();\n\n// alpha beta | :--\nbar();\n',
				output: '/**\n * alpha beta | :--\n *\n * alpha beta | --:\n *\n * alpha beta | :-:\n *\n * alpha beta |\n * gamma delta\n */\nfoo();\n\n// alpha beta | :--\nbar();\n',
				printWidth: 16,
				subject:
					'keeps aligned delimiters from creating one-column tables',
			},
			{
				input: '/**\n * The left column uses a | :--\n *\n * The other column uses a few words.\n */\nfoo();\n',
				output: '/**\n * The left column uses a | :--\n *\n * The other column uses a\n * few words.\n */\nfoo();\n',
				printWidth: 26,
				subject:
					'keeps a pipe and a delimiter from becoming a table row',
			},
			{
				input: '/**\n * foo bar __ __\n *\n * foo bar ** **\n *\n * foo bar _ __\n *\n * foo bar __ _\n *\n * foo bar baz qux\n */\nfoo();\n',
				output: '/**\n * foo bar __ __\n *\n * foo bar ** **\n *\n * foo bar _ __\n *\n * foo bar __ _\n *\n * foo bar\n * baz qux\n */\nfoo();\n',
				printWidth: 10,
				subject:
					'keeps runs of underscores and asterisks from forming thematic breaks',
			},
			{
				input: '// foo bar baz ** ** longword_here\n//\n// foo bar baz qux quux\nfoo();\n',
				output: '// foo bar baz ** ** longword_here\n//\n// foo bar baz\n// qux quux\nfoo();\n',
				printWidth: 14,
				subject:
					'keeps pairs of asterisks in line comments from forming a thematic break',
			},
			{
				input: '// ---\n// global foo\n// ---\nfoo();\n\n// <pre>\n// global foo\n// </pre>\nbar();\n',
				output: '// ---\n/* global foo */\n// ---\nfoo();\n\n// <pre>\n// global foo\n// </pre>\nbar();\n',
				printWidth: 32,
				subject:
					'converts a directive between dividers but preserves it inside `<pre>`',
			},
			{
				input: '/**\n * * ** longword bar\n * * ordinary words wrap here\n */\nfoo();\n\n/*\n * * ** longword bar\n */\nbar();\n\n// * ** longword bar\n// * ordinary words wrap here\nbaz();\n',
				output: '/**\n * * ** longword bar\n * * ordinary\n *   words\n *   wrap\n *   here\n */\nfoo();\n\n/*\n * * ** longword bar\n */\nbar();\n\n// * ** longword bar\n// * ordinary\n//   words\n//   wrap\n//   here\nbaz();\n',
				printWidth: 12,
				subject:
					'keeps a list marker and asterisks from forming a thematic break',
			},
			{
				input: '/**\n * See {@link A | `odd label} and {@link Foo | the   full guide} with `code` after\n *\n * @remarks See {@link A | `odd label} then {@link Foo | `the full guide} with `code` after.\n */\nfoo();\n',
				output: '/**\n * See {@link A | `odd label} and\n * {@link Foo | the   full guide} with `code`\n * after\n *\n * @remarks See {@link A | `odd label} then\n *   {@link Foo | `the full guide} with `code`\n *   after.\n */\nfoo();\n',
				printWidth: 46,
				subject:
					'keeps backticks inside earlier tags from splitting later tags',
			},
			{
				input: '/**\n * A `{@link Foo` opens and {@link Baz | to the full guide} and `}` closes\n */\nfoo();\n',
				output: '/**\n * A `{@link Foo` opens and\n * {@link Baz | to the full guide}\n * and `}` closes\n */\nfoo();\n',
				printWidth: 34,
				subject: 'wraps inline tags after an example of a tag opener',
			},
			{
				input: '// ---\n// Example:\n// ```\n// global foo\n// ```\n// ---\nfoo();\n\n// ---\n// <pre>\n// global foo\n// </pre>\n// ---\nbar();\n\n// ---\n// global foo\n// ---\nbaz();\n',
				output: '// ---\n// Example:\n// ```\n// global foo\n// ```\n// ---\nfoo();\n\n// ---\n// <pre>\n// global foo\n// </pre>\n// ---\nbar();\n\n// ---\n/* global foo */\n// ---\nbaz();\n',
				printWidth: 32,
				subject:
					'protects directives inside code and HTML between separators',
			},
			{
				input: '/**\n * - first\n *   - second\n *     - third   item wraps over several lines\n *     * ** longword bar baz qux\n */\nfoo();\n\n/*\n * 10. first\n *     - [x] second   item wraps over several lines\n */\nbar();\n\n// - first\n//\t- second   item wraps over several lines\nbaz();\n',
				output: '/**\n * - first\n *   - second\n *     - third item\n *       wraps over\n *       several lines\n *     * ** longword bar baz qux\n */\nfoo();\n\n/*\n * 10. first\n *     - [x] second item\n *       wraps over\n *       several lines\n */\nbar();\n\n// - first\n//\t- second item wraps\n//\t  over several lines\nbaz();\n',
				printWidth: 24,
				subject:
					'wraps deeply nested items and keeps their list markers intact',
			},
			{
				input: '/**\n * - See {@link Foo for details\n * - Pass `{ a: 1 }` to override\n * - See {@link X | the\n *   full guide} for more information\n */\nfoo();\n\n// See {@link Foo for details\n// # Heading with }\n// This ordinary paragraph should wrap independently.\nbar();\n',
				output: '/**\n * - See {@link Foo for details\n * - Pass `{ a: 1 }` to override\n * - See {@link X | the full guide}\n *   for more information\n */\nfoo();\n\n// See {@link Foo for details\n// # Heading with }\n// This ordinary paragraph should\n// wrap independently.\nbar();\n',
				printWidth: 35,
				subject:
					'keeps incomplete tags separate from later list items and headings',
			},
			{
				input: '/**\n * See {@link Foo for details\n * ```ts\n * if (ok) { bar(); }\n * ```\n * Some other text that still needs to wrap.\n */\nfoo();\n\n// See {@link Foo for details\n// ```\n// }\n// ```\nbar();\n',
				output: '/**\n * See {@link Foo for details\n * ```ts\n * if (ok) { bar(); }\n * ```\n * Some other text that still needs\n * to wrap.\n */\nfoo();\n\n// See {@link Foo for details\n// ```\n// }\n// ```\nbar();\n',
				printWidth: 36,
				subject:
					'keeps an incomplete tag from absorbing a fenced example',
			},
			{
				input: '/**\n * See {@link Foo | the full shape { a,  b } of it}   and more\n *\n * @param x - See {@link Foo | the full shape { a,  b } of it}   and more\n */\nfoo();\n\n// See {@link Foo | the full shape { a,  b } of it}   and more\nfoo();\n',
				output: '/**\n * See\n * {@link Foo | the full shape { a,  b }\n * of it} and more\n *\n * @param x - See\n *   {@link Foo | the full shape { a,  b }\n *   of it} and more\n */\nfoo();\n\n// See\n// {@link Foo | the full shape { a,  b }\n// of it} and more\nfoo();\n',
				printWidth: 40,
				subject:
					'keeps a link label with an opening brace intact through the first closing brace',
			},
			{
				input: '/**\n * one two | three four | five\n *   ---|---\n */\nfoo();\n\n// one two | three four | five\n//   ---|---\nfoo();\n\n/*\n * Ordinary words keep wrapping near a | b.\n */\nfoo();\n',
				output: '/**\n * one two | three four | five\n *   ---|---\n */\nfoo();\n\n// one two | three four | five\n//   ---|---\nfoo();\n\n/*\n * Ordinary words\n * keep wrapping\n * near a | b.\n */\nfoo();\n',
				printWidth: 20,
				subject:
					'avoids creating a table header above an indented delimiter',
			},
			{
				input: '/*\n * a | b | c\\\n * ---|---|--- one two three four\n */\nfoo();\n\n// a | b | c\\\n// ---|---|--- one two three four\nfoo();\n\n/**\n * x y `{@link Foo | b}` |---|---|\n */\nfoo();\n\n// Ordinary words keep wrapping near a | b.\nfoo();\n',
				output: '/*\n * a | b | c\\\n * ---|---|--- one two three four\n */\nfoo();\n\n// a | b | c\\\n// ---|---|--- one two three four\nfoo();\n\n/**\n * x y `{@link Foo | b}` |---|---|\n */\nfoo();\n\n// Ordinary\n// words\n// keep\n// wrapping\n// near a |\n// b.\nfoo();\n',
				printWidth: 12,
				subject:
					'avoids creating a table below a hard break or a code span',
			},
			{
				input: '/**\n * Usage: deploy [-a | -b | -c] builds the current project and then uploads the result to the server\n *\n * Select --json | --yaml | --toml to write the result.\n */\nfoo();\n\n// Select --json | --yaml | --toml to write the result.\nfoo();\n',
				output: '/**\n * Usage: deploy [-a | -b | -c]\n * builds the current project\n * and then uploads the result\n * to the server\n *\n * Select --json | --yaml |\n * --toml to write the result.\n */\nfoo();\n\n// Select --json | --yaml |\n// --toml to write the result.\nfoo();\n',
				printWidth: 32,
				subject:
					'wraps prose with short and long command-line options separated by pipes',
			},
			{
				input: '/**\n * foo bar\\\n * |---| grault baz\n *\n * foo bar\\\n * ---| grault baz\n *\n * foo bar\\\n * :-- grault baz\n *\n * A few words wrap here.\n */\nfoo();\n\n// foo bar\\\n// |---| grault baz\nfoo();\n',
				output: '/**\n * foo bar\\\n * |---| grault baz\n *\n * foo bar\\\n * ---| grault baz\n *\n * foo bar\\\n * :-- grault baz\n *\n * A few\n * words\n * wrap\n * here.\n */\nfoo();\n\n// foo bar\\\n// |---| grault baz\nfoo();\n',
				printWidth: 10,
				subject:
					'keeps a hard break from turning prose into a one-column table',
			},
			{
				input: '/**\n * -\tfoo gitleaks:allow\n *   baz qux <br/> grault\n *\n * -\tfoo gitleaks:allow\n *     baz qux <br/> grault\n */\nfoo();\n\n// -\tfoo gitleaks:allow\n//   baz qux <br/> grault\nfoo();\n',
				output: '/**\n * -\tfoo gitleaks:allow\n *   baz qux <br/> grault\n *\n * -\tfoo gitleaks:allow\n *     baz qux\n *     <br/>\n *     grault\n */\nfoo();\n\n// -\tfoo gitleaks:allow\n//   baz qux <br/> grault\nfoo();\n',
				printWidth: 14,
				subject:
					'uses Markdown tab stops to keep HTML inside a list item',
			},
			{
				input: '/**\n * -\tfirst\n *\n *     A second paragraph with more words.\n *\n * 10. next\n *\n * \tHere are several more words to wrap.\n */\nfoo();\n',
				output: '/**\n * -\tfirst\n *\n *     A second\n *     paragraph with\n *     more words.\n *\n * 10. next\n *\n * \tHere are several more\n * \twords to wrap.\n */\nfoo();\n',
				printWidth: 24,
				subject:
					'wraps later list paragraphs aligned with a mix of tabs and spaces',
			},
			{
				input: '/**\n * =====\n * Usage and a long title with more words to wrap.\n *\n * --\n * Run the script to see the available options.\n */\nfoo();\n\n// =====\n// Usage and a long title with more words to wrap.\nfoo();\n',
				output: '/**\n * =====\n * Usage and a long\n * title with more words\n * to wrap.\n *\n * --\n * Run the script to see\n * the available\n * options.\n */\nfoo();\n\n// =====\n// Usage and a long\n// title with more words\n// to wrap.\nfoo();\n',
				printWidth: 24,
				subject:
					'keeps comment dividers separate while wrapping the prose below them',
			},
			{
				input: '/**\n * React checks the $$typeof property to decide how to render a component.\n *\n * Use $$a  + b$$ to show the sum of two numbers.\n */\nfoo();\n\n// React checks the $$typeof property to decide how to render a component.\nfoo();\n\n/*\n * $$ is the process ID and changes between runs.\n *\n * This text is part of the same block.\n */\nfoo();\n',
				output: '/**\n * React checks\n * the $$typeof\n * property to decide\n * how to render a\n * component.\n *\n * Use $$a  + b$$ to\n * show the sum of two\n * numbers.\n */\nfoo();\n\n// React checks\n// the $$typeof\n// property to decide\n// how to render a\n// component.\nfoo();\n\n/*\n * $$ is the process ID and changes between runs.\n *\n * This text is part of the same block.\n */\nfoo();\n',
				printWidth: 22,
				subject:
					'wraps prose around dollar signs without opening a math block',
			},
			{
				input: '/**\n * Check the $$typeof property before reading the other $$typeof value.\n *\n * @returns The $$typeof value from the first object or the $$typeof value from the second.\n */\nfoo();\n\n// Check the $$typeof property before reading the other $$typeof value.\nfoo();\n',
				output: '/**\n * Check the $$typeof property\n * before reading the\n * other $$typeof value.\n *\n * @returns The $$typeof value\n *   from the first object or\n *   the $$typeof value from the\n *   second.\n */\nfoo();\n\n// Check the $$typeof property\n// before reading the\n// other $$typeof value.\nfoo();\n',
				printWidth: 32,
				subject: 'wraps prose between two mentions of `$$typeof`',
			},
			{
				input: '// Use $$a  + b\t+ c$$ to find the total.\nfoo();\n',
				output: '// Use $$a  + b\t+\n// c$$ to find\n// the total.\nfoo();\n',
				printWidth: 16,
				subject:
					'preserves tabs and repeated spaces when wrapping inline math',
			},
			{
				input: '/**\n * Replace {{ user.name }} with the name from the profile.\n *\n * @param message A template with {{key}} and other placeholders.\n */\nfoo();\n\n// Skip {% raw %} blocks when processing the template.\n//\n// Replace each value with *** or ___ in the log output.\nfoo();\n',
				output: '/**\n * Replace {{ user.name }} with\n * the name from the profile.\n *\n * @param message A template\n *   with {{key}} and other\n *   placeholders.\n */\nfoo();\n\n// Skip {% raw %} blocks when\n// processing the template.\n//\n// Replace each value with ***\n// or ___ in the log output.\nfoo();\n',
				printWidth: 32,
				subject:
					'wraps prose without isolating Liquid expressions or thematic breaks',
			},
			{
				input: '/**\n * The $$ expression `see {@link Foo | a $$ b} in the guide` appears here.\n *\n * See `code` $$   {@link Foo | a $$ b} below for more $$ examples.\n */\nfoo();\n',
				output: '/**\n * The $$\n * expression\n * `see {@link Foo | a $$ b} in the guide`\n * appears here.\n *\n * See\n * `code` $$   {@link Foo | a $$ b}\n * below for\n * more $$\n * examples.\n */\nfoo();\n',
				printWidth: 16,
				subject:
					'keeps link labels with dollar signs intact inside and after code spans',
			},
			{
				input: '/**\n * $$\n * @param mode - a very long line inside the math block\n * $$\n *\n * Ordinary words should wrap in this paragraph after the block.\n */\nfoo();\n',
				output: '/**\n * $$\n * @param mode - a very long line inside the math block\n * $$\n *\n * Ordinary words should\n * wrap in this paragraph\n * after the block.\n */\nfoo();\n',
				printWidth: 25,
				subject:
					'leaves tag examples in math blocks intact and wraps the following paragraph',
			},
			{
				input: '/**\n * See <span title="first\n * @param mode - this text belongs to the title\n * second">the guide</span> here.\n *\n * Ordinary words should still wrap in the next paragraph.\n */\nfoo();\n\n// - See <span title="first\n//   second">text</span> in the guide.\n// - See [the text](url "first\n//   second") in the guide.\n// - See ![the text](url "first\n//   second") in the guide.\n//\n// Ordinary words should still wrap in the next paragraph.\nfoo();\n',
				output: '/**\n * See <span title="first\n * @param mode - this text belongs to the title\n * second">the guide</span> here.\n *\n * Ordinary words should\n * still wrap in the next\n * paragraph.\n */\nfoo();\n\n// - See <span title="first\n//   second">text</span> in the guide.\n// - See [the text](url "first\n//   second") in the guide.\n// - See ![the text](url "first\n//   second") in the guide.\n//\n// Ordinary words should\n// still wrap in the next\n// paragraph.\nfoo();\n',
				printWidth: 25,
				subject:
					'preserves line breaks in HTML attributes and Markdown link and image titles',
			},
			{
				input: '/**\n * > See <span title="first\n * @param mode - this text belongs to the title\n * second">the guide</span> here.\n *\n * See `first\n * @param mode - an example\n * last` in the guide.\n *\n * See {@link Foo | a\n * @param mode - description} here.\n *\n * Ordinary words should still wrap in the next paragraph.\n */\nfoo();\n',
				output: '/**\n * > See <span title="first\n * @param mode - this text belongs to the title\n * second">the guide</span> here.\n *\n * See `first\n * @param mode - an example\n * last` in the guide.\n *\n * See {@link Foo | a\n * @param mode - description} here.\n *\n * Ordinary words should\n * still wrap in the next\n * paragraph.\n */\nfoo();\n',
				printWidth: 25,
				subject:
					'preserves tag lines in block quotes, code spans, and inline tags',
			},
			{
				input: '/**\n * Use `foo` here.\n *\n * <{@link Foo | the full guide}>\n * The next few words should wrap.\n *\n * - <{@link Bar | another long label}>\n */\nfoo();\n\n// Use `foo` here.\n//\n// <{@link Foo | the full guide}>\n// The next few words should wrap.\n//\n// - <{@link Bar | another long label}>\nfoo();\n',
				output: '/**\n * Use `foo` here.\n *\n * <{@link Foo | the full guide}>\n * The next few words\n * should wrap.\n *\n * - <{@link Bar | another long label}>\n */\nfoo();\n\n// Use `foo` here.\n//\n// <{@link Foo | the full guide}>\n// The next few words\n// should wrap.\n//\n// - <{@link Bar | another long label}>\nfoo();\n',
				printWidth: 24,
				subject:
					'keeps inline tags in angle brackets intact after a code span',
			},
			{
				input: '/**\n * Use `foo` here.\n *\n * <a href={@link Foo | the full guide}>\n *\n * The next few words should wrap.\n */\nfoo();\n',
				output: '/**\n * Use `foo` here.\n *\n * <a href={@link Foo | the full guide}>\n *\n * The next few words\n * should wrap.\n */\nfoo();\n',
				printWidth: 24,
				subject:
					'keeps a link intact when masking it changes the block type',
			},
			{
				input: '// Remaining steps:\n// 2. install\n// 3. test\n//\n// Remaining steps:\n//\n// 2. install\n// 3. test\n//\n// Exit codes:\n// 0. success\n// 1. failure\nfoo();\n',
				output: '// Remaining steps: 2. install 3. test\n//\n// Remaining steps:\n//\n// 2. install\n// 3. test\n//\n// Exit codes: 0. success\n// 1. failure\nfoo();\n',
				printWidth: 52,
				subject:
					'joins numbered lines that continue a paragraph but keeps lists intact',
			},
			{
				input: '// Example `pragma\n// @jsxImportSource preact\n// ` sets the import source.\nexport const foo = <div />;\n',
				output: '// Example `pragma\n// @jsxImportSource preact\n// ` sets the import source.\nexport const foo = <div />;\n',
				printWidth: 40,
				subject:
					'keeps JSX pragmas inside multi-line code spans inactive',
			},
			{
				input: '// | Pragma | Effect |\n// | --- | --- |\n// @jsxImportSource preact | Changes the JSX runtime |\n//\n// @jsxRuntime classic\nexport const foo = <div />;\n',
				output: '// | Pragma | Effect |\n// | --- | --- |\n// @jsxImportSource preact | Changes the JSX runtime |\n/* @jsxRuntime classic */\nexport const foo = <div />;\n',
				printWidth: 40,
				subject: 'converts only the JSX pragma outside a table',
			},
			{
				input: '// $$\n// @jsxRuntime classic\n// $$\nexport const foo = <div />;\n',
				output: '// $$\n// @jsxRuntime classic\n// $$\nexport const foo = <div />;\n',
				printWidth: 40,
				subject: 'keeps JSX pragmas in math blocks inactive',
			},
			{
				input: '// global $$props\n// global $$restProps\n// global $$slots\nconst foo = true;\n',
				output: '/* global $$props */\n/* global $$restProps */\n/* global $$slots */\nconst foo = true;\n',
				printWidth: 40,
				subject: 'converts consecutive Svelte globals together',
			},
			{
				input: '// Read $$props before the call.\n// eslint-disable no-console\n// Then read $$slots.\nconsole.log(1);\n',
				output: '// Read $$props before the call.\n/* eslint-disable no-console */\n// Then read $$slots.\nconsole.log(1);\n',
				printWidth: 40,
				subject:
					'converts an ESLint directive between Svelte identifiers',
			},
			{
				input: '// eslint no-restricted-imports: ["error", "`"]\n// eslint no-restricted-globals: ["error", "`"]\nconst foo = true;\n',
				output: '/* eslint no-restricted-imports: ["error", "`"] */\n/* eslint no-restricted-globals: ["error", "`"] */\nconst foo = true;\n',
				printWidth: 40,
				subject:
					'converts two ESLint settings that each contain a backtick',
			},
			{
				input: '// eslint no-restricted-imports: ["error", "`"]\n// Read `foo` before the call, and `bar\n// @jsxImportSource preact\n// baz` after it.\nexport const foo = <div />;\n',
				output: '/* eslint no-restricted-imports: ["error", "`"] */\n// Read `foo` before the call, and `bar\n// @jsxImportSource preact\n// baz` after it.\nexport const foo = <div />;\n',
				printWidth: 40,
				subject:
					'keeps a JSX pragma inside a code span after converting a directive',
			},
			{
				input: '// eslint no-restricted-imports: ["error", "`"]\n// See `foo` for the setup.\n// @jsxImportSource preact\n// Run `make` afterwards.\nexport const foo = <div />;\n',
				output: '/* eslint no-restricted-imports: ["error", "`"] */\n// See `foo` for the setup.\n/* @jsxImportSource preact */\n// Run `make` afterwards.\nexport const foo = <div />;\n',
				printWidth: 40,
				subject:
					'converts a JSX pragma between code spans after converting a directive',
			},
			{
				input: '// Read `example\n// global foo ` and `second example\n// @jsxRuntime classic\n// ` before proceeding.\nexport const foo = <div />;\n',
				output: '// Read `example\n// global foo ` and `second example\n// @jsxRuntime classic\n// ` before proceeding.\nexport const foo = <div />;\n',
				printWidth: 40,
				subject:
					'keeps a JSX pragma inside the second of two code spans',
			},
			{
				input: '// ```python\n// global cache\n// cache.clear()\n// cache.update(data)\n// ```\n//\n// Read the example before changing the default value.\nconst foo = true;\n',
				output: '// ```python\n// global cache\n// cache.clear()\n// cache.update(data)\n// ```\n//\n// Read the example before changing the\n// default value.\nconst foo = true;\n',
				printWidth: 40,
				subject: 'keeps directive examples with the rest of the fence',
			},
			{
				input: '// Read {@link Foo |\n// @jsxImportSource preact\n// } for details.\nexport const foo = <div />;\n',
				output: '// Read {@link Foo |\n// @jsxImportSource preact\n// } for details.\nexport const foo = <div />;\n',
				printWidth: 40,
				subject: 'keeps JSX pragmas in inline tag labels inactive',
			},
			{
				input: '/**\n * @type("save  as")\n */\nlet action = "save  as";\n',
				output: '/**\n * @type("save  as")\n */\nlet action = "save  as";\n',
				printWidth: 40,
				subject: 'preserves a literal type touching the tag name',
			},
			{
				input: '/**\n * @param`value` {"waiting for confirmation" | "ready"}\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * @param`value` {"waiting for confirmation" | "ready"}\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 40,
				subject: 'keeps a backticked parameter and its type together',
			},
			{
				input: '/**\n * Reads the value.\n * @returns: The cached value.\n * @throws: When the cache is closed.\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * Reads the value.\n * @returns: The cached value.\n * @throws: When the cache is closed.\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 40,
				subject: 'keeps tags followed by punctuation on separate lines',
			},
			{
				input: '/**\n * Installs `npm i @acme/core` when it is missing.\n * Warns about `* @deprecated` exports.\n *\n * The installer checks the local cache before it requests the latest version from the registry.\n */\nfunction foo() {}\n',
				output: '/**\n * Installs `npm i @acme/core` when it is missing.\n * Warns about `* @deprecated` exports.\n *\n * The installer checks the local cache before it requests the latest version\n * from the registry.\n */\nfunction foo() {}\n',
				printWidth: 80,
				subject:
					'keeps the line break before an `@deprecated` example after a scoped package name',
			},
			{
				input: '/**\n * Finds examples such as `add @returns` in the source text and lists them next to [the @deprecated](https://example.com) tag.\n */\nfunction foo() {}\n',
				output: '/**\n * Finds examples such as `add @returns` in the source text and lists them next to [the @deprecated](https://example.com) tag.\n */\nfunction foo() {}\n',
				printWidth: 80,
				subject:
					'keeps `@deprecated` literal in a link label after a code example',
			},
			{
				input: '/**\n * Installs `npm i @acme/core`.\n *\n * Matches the literal `` ` `` followed by a tag name in a comment such as `* @deprecated`.\n */\nfunction foo() {}\n',
				output: '/**\n * Installs `npm i @acme/core`.\n *\n * Matches the literal `` ` `` followed by a tag name in a comment such as `* @deprecated`.\n */\nfunction foo() {}\n',
				printWidth: 80,
				subject:
					'preserves a tag after a scoped package name in an earlier paragraph',
			},
			{
				input: '/**\n * Install `npm i @acme/core` when using `npm i @acme/utils` in a new project for the first time.\n */\nfunction foo() {}\n',
				output: '/**\n * Install `npm i @acme/core` when using `npm i @acme/utils` in a new project for the first time.\n */\nfunction foo() {}\n',
				printWidth: 40,
				subject:
					'keeps two scoped package names in code spans on the same line',
			},
			{
				input: '/**\n * Installs `npm i @acme/core` when it is missing.\n * Warns about deprecated exports in the current package.\n */\nfunction foo() {}\n',
				output: '/**\n * Installs `npm i @acme/core` when it is missing. Warns\n * about deprecated exports in the current package.\n */\nfunction foo() {}\n',
				printWidth: 60,
				subject: 'wraps a summary with a single scoped package name',
			},
			{
				input: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @scope/package\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @scope/package\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'keeps a scoped package name from becoming a tag after an unmatched backtick',
			},
			{
				input: '/**\n * @returns {string} The text with `` ` `` characters escaped so that no single `` ` `` closes the example, as in {@link render} below.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The text with `` ` `` characters escaped so that no single `` ` `` closes the example, as in {@link render} below.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'keeps a link active when a break would separate two literal backticks',
			},
			{
				input: '/**\n * @returns {string} The text after the closing `` ` `` mark.\n * See {@link render} for details.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The text after the closing `` ` `` mark.\n * See {@link render} for details.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'keeps the line break before a link after a literal backtick',
			},
			{
				input: '/**\n * Installs `npm i @acme/core` when it is missing.\n * See {@link render} for details.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * Installs `npm i @acme/core` when it is missing.\n * See {@link render} for details.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'keeps a summary link active after a scoped package name',
			},
			{
				input: '/**\n * @returns {string} The text with `` ` `` characters escaped so that no single `` ` `` closes the example in `npm i @acme/core` early.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The text with `` ` `` characters escaped so that no single `` ` `` closes the example in `npm i @acme/core` early.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'avoids turning a scoped package name into a tag between code examples',
			},
			{
				input: '/**\n * @returns {string} The text after the `end` marker in the example, as in {@link render} below.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The text after the `end` marker in the example, as in\n *   {@link render} below.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'wraps a tag description around a code span and a link',
			},
			{
				input: '/**\n * @returns {string} The command `npm i @acme/core` as printed in the introductory sample.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The command `npm i @acme/core` as printed in the\n *   introductory sample.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'wraps a tag description around a command with a scoped package name',
			},
			{
				input: '/**\n * @returns {string} The syntax looks like ```{@link render | the ` marker}``` when used with [the @deprecated](https://example.com) tag.\n */\nexport function render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The syntax looks like ```{@link render | the ` marker}``` when used with [the @deprecated](https://example.com) tag.\n */\nexport function render() {\n  return "ok";\n}\n',
				printWidth: 65,
				subject:
					'keeps a literal link example from exposing a deprecation tag',
			},
			{
				input: '/**\n * @returns {string} The syntax looks like {@link render | the ` marker} when used with the other syntax for {@link render} below.\n */\nexport function render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The syntax looks like\n *   {@link render | the ` marker} when used with the other\n *   syntax for {@link render} below.\n */\nexport function render() {\n  return "ok";\n}\n',
				printWidth: 65,
				subject:
					'wraps a description with a backtick in an active link label',
			},
			{
				input: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @deprecated, as shown.\n */\nfunction render() {\n  return "text";\n}\n',
				output: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @deprecated, as shown.\n */\nfunction render() {\n  return "text";\n}\n',
				printWidth: 80,
				subject:
					'avoids introducing a deprecation tag after an unmatched backtick',
			},
			{
				input: '/**\n * @returns {string} The text after the `` ` `` mark, which callers sometimes pair with [the @deprecated](https://example.com) tag.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} The text after the `` ` `` mark, which callers sometimes pair with [the @deprecated](https://example.com) tag.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 80,
				subject:
					'keeps a backtick from turning `@deprecated` in a link label into a tag',
			},
			{
				input: '/**\n * @returns {string} Use `` ` `` to mark the start of the command and `` ` `` to close it, as in `use @deprecated`.\n */\nfunction render() {\n  return "ok";\n}\n',
				output: '/**\n * @returns {string} Use `` ` `` to mark the start of the command and `` ` `` to close it, as in `use @deprecated`.\n */\nfunction render() {\n  return "ok";\n}\n',
				printWidth: 65,
				subject:
					'keeps literal backticks on one line to avoid activating `@deprecated`',
			},
			{
				input: '/**\n * @param {string} text The text after the opening ` delimiter.\n * @returns: The text before the closing ` delimiter.\n */\nfunction render(text) {\n  return text;\n}\n',
				output: '/**\n * @param {string} text The text after the opening ` delimiter.\n * @returns: The text before the closing ` delimiter.\n */\nfunction render(text) {\n  return text;\n}\n',
				printWidth: 80,
				subject:
					'keeps `@returns` at the start of a line between two backticks',
			},
			{
				input: '/**\n * @param {Object} value\n * @param value. mode {"save  as"} The mode to use.\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * @param {Object} value\n * @param value. mode {"save  as"} The mode to use.\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 40,
				subject:
					'preserves a literal type when a space follows the dot in a property name',
			},
			{
				input: '/**\n * @param [value=/\\]/] {object | "no filter"}\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * @param [value=/\\]/] {object | "no filter"}\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 40,
				subject:
					'preserves an escaped closing bracket inside a parameter default',
			},
			{
				input: '/**\n * @param {string} value {name}.txt is the output filename\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * @param {string} value {name}.txt is the output filename\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 80,
				subject:
					'keeps a placeholder next to its extension after a typed parameter',
			},
			{
				input: '/**\n * @remarks {name}.txt is generated automatically\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * @remarks {name}.txt is generated automatically\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 80,
				subject: 'preserves a filename starting with a placeholder',
			},
			{
				input: '/**\n * @param {string} [value]: The display name\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * @param {string} [value]: The display name\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 80,
				subject: 'preserves punctuation touching an optional parameter',
			},
			{
				input: '/** See [guide].\n *\n *     [guide]: /install\n */\nfunction render() {}\n',
				output: '/** See [guide].\n *\n *     [guide]: /install\n */\nfunction render() {}\n',
				printWidth: 40,
				subject:
					'keeps opening prose in place so the link definition stays aligned on hover',
			},
			{
				input: '/**\n * @returns {DeploymentOptions} {@link DeploymentOptions | deployment settings} for [this project][guide].\n *\n *                              [guide]: /deploy\n */\nfunction load() {}\n',
				output: '/**\n * @returns {DeploymentOptions} {@link DeploymentOptions | deployment settings} for\n *   [this project][guide].\n *\n *                              [guide]: /deploy\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps a reference definition aligned below an opening inline link',
			},
			{
				input: '/**\n * @returns {DeploymentOptions} The {@link DeploymentOptions | deployment settings} for [this project][guide].\n *\n *                              [guide]: /deploy\n */\nfunction load() {}\n',
				output: '/**\n * @returns {DeploymentOptions} The\n *   {@link DeploymentOptions | deployment settings} for [this project][guide].\n *\n *                              [guide]: /deploy\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'wraps prose before an inline link above a reference definition',
			},
			{
				input: '/**\n * @param {string} value - Match `"red\n *                         blue"` exactly.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value - Match `"red\n *                         blue"` exactly.\n */\nfunction load(value) {}\n',
				printWidth: 80,
				subject:
					'keeps literal spaces after a parameter dash in a code span',
			},
			{
				input: '/**\n * @param {string} value - Match `"red\n *                       blue"` exactly.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value - Match `"red blue"` exactly.\n */\nfunction load(value) {}\n',
				printWidth: 80,
				subject: 'joins a code span aligned with the parameter dash',
			},
			{
				input: '/**\n * @param{string} value Match `"red\n *                       blue"` exactly.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param{string} value Match `"red\n *                       blue"` exactly.\n */\nfunction load(value) {}\n',
				printWidth: 80,
				subject:
					'keeps a literal space in a code span when a parameter tag touches its type',
			},
			{
				input: '/**\n * @param{string} value -   Match `"red\n *                       blue"` exactly.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param{string} value -   Match `"red\n *                       blue"` exactly.\n */\nfunction load(value) {}\n',
				printWidth: 80,
				subject:
					'preserves literal spaces in a code span after a padded parameter dash',
			},
			{
				input: '/**\n * @param  {string}  value  Match `"red\n *                          blue"` exactly.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value Match `"red blue"` exactly.\n */\nfunction load(value) {}\n',
				printWidth: 80,
				subject:
					'joins a code span aligned with a padded parameter description',
			},
			{
				input: '/**\n * @param {string} value - The name of the deployment to load. See {@link load | the\n *                         full guide} for the complete list of supported names and their defaults.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value - The name of the deployment to load. See\n *     {@link load | the full guide} for the complete list of supported names\n *     and their defaults.\n */\nfunction load(value) {}\n',
				printWidth: 80,
				subject:
					'joins an inline link aligned with the text after a parameter dash',
				tabWidth: 4,
			},
			{
				input: '/**\n * @param {string} [value="a b"] Match `"red\n *                               blue"` exactly.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} [value="a b"] Match `"red\n *                               blue"` exactly.\n */\nfunction load(value) {}\n',
				printWidth: 80,
				subject:
					'keeps a continued code span after an optional parameter default',
			},
			{
				input: '/**\n * @typedef {string} Route -\n *       GET /users\n *       GET /users/:id\n */\n',
				output: '/**\n * @typedef {string} Route -\n *       GET /users\n *       GET /users/:id\n */\n',
				printWidth: 80,
				subject:
					'keeps an indented example after a type alias ending in a dash',
				tabWidth: 4,
			},
			{
				input: '/** Usage:\n *\n * - Look for `red\n *   blue` in the output.\n */\nfunction load() {}\n',
				output: '/** Usage:\n *\n * - Look for `red\n *   blue` in the output.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps literal spaces in list examples below opening prose',
			},
			{
				input: '/**\n *   Usage:\n *\n * 1. Check `red\n *    blue` in the output.\n */\nfunction load() {}\n',
				output: '/**\n *   Usage:\n *\n * 1. Check `red\n *    blue` in the output.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'preserves literal spaces in a list below a padded summary',
			},
			{
				input: '/**\n * @callback OnReady Match `"red\n *                   blue"` exactly.\n */\n',
				output: '/**\n * @callback OnReady Match `"red\n *                   blue"` exactly.\n */\n',
				printWidth: 80,
				subject:
					'keeps a continued code span aligned below a callback name',
			},
			{
				input: '/**\n * Usage:\n *\n * - Look for `red\n *   blue` in the output.\n */\nfunction load() {}\n',
				output: '/**\n * Usage:\n *\n * - Look for `red blue` in the output.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'joins aligned list examples after a separate comment opener',
			},
			{
				input: '/**\n * 10. Run `npm run\n *\tbuild` before deployment.\n * 11. Check the notes from\n *     2024. The rules changed.\n */\nfunction load() {}\n',
				output: '/**\n * 10. Run `npm run\n *\tbuild` before deployment.\n * 11. Check the notes from\n *     2024. The rules changed.\n */\nfunction load() {}\n',
				printWidth: 40,
				subject:
					'preserves a tab in a code span and a numbered continuation in the next item',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Set up the project.\n *\t- Run `npm run\n *       build` to check the result.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\t- Run `npm run\n *       build` to check the result.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps literal spaces in a code span when a tab precedes the list marker',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Set up the project.\n *\t1. Select the year.\n *       > Use the current year by default.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\t1. Select the year.\n *       > Use the current year by default.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps a quote on its own line when a tab precedes the list marker',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Set up the project.\n *\t- Set up the environment.\n *       - Run `npm run\n *       build` before deployment.\n * - Confirm `npm run\n *   check` is available.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\t- Set up the environment.\n *       - Run `npm run\n *       build` before deployment.\n * - Confirm `npm run\n *   check` is available.\n */\nfunction load() {}\n',
				printWidth: 65,
				subject:
					'preserves code under a tab-indented parent and in the next item',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Set up the project.\n *\t1. Set up the environment.\n *        - Verify the version.\n *       > Use the current release.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\t1. Set up the environment.\n *        - Verify the version.\n *       > Use the current release.\n */\nfunction load() {}\n',
				printWidth: 65,
				subject:
					'keeps a quote below a nested item with a tab-indented parent',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Set up the project.\n *\n *\t1.\n *        - Run the build\n * before deployment.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\n *\t1.\n *        - Run the build\n * before deployment.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps prose out of indented code after a tab and an empty list marker',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Choose a build environment.\n *\t- Add these steps to your workflow:\n *\n *         - run: echo "a   b"\n *           name: Check spacing\n *\n * Run the workflow locally before publishing the changes.\n */\nfunction load() {}\n',
				output: '/**\n * - Choose a build environment.\n *\t- Add these steps to your workflow:\n *\n *         - run: echo "a   b"\n *           name: Check spacing\n *\n * Run the workflow locally before\n * publishing the changes.\n */\nfunction load() {}\n',
				printWidth: 40,
				subject:
					'preserves YAML in a tab-indented list item and wraps the following prose',
				tabWidth: 2,
			},
			{
				input: '/**\n * Uses the configured label.\n *\n * ```text\n * sample\n *\t```\n *\n * @default\n *\n * "one   two three four five six"\n *\n * @see\n *\n * More information about the project in our guide\n */\nfunction load() {}\n',
				output: '/**\n * Uses the configured label.\n *\n * ```text\n * sample\n *\t```\n *\n * @default\n *\n * "one   two three four five six"\n *\n * @see\n *\n * More information about the project in our guide\n */\nfunction load() {}\n',
				printWidth: 40,
				subject:
					'preserves tags after a closing fence preceded by a tab',
				tabWidth: 4,
			},
			{
				input: '/**\n * Performs a health check:\n *\t```js\n *\tcheck();\n *\t```\n *//**\n * Returns the current status.\n */\nfunction load() {}\n',
				output: '/**\n * Performs a health check:\n *\t```js\n *\tcheck();\n *\t```\n */\n\n/**\n * Returns the current status.\n */\nfunction load() {}\n',
				printWidth: 40,
				subject:
					'separates touching comments when a tab precedes a code fence',
				tabWidth: 4,
			},
			{
				input: '/**\n * Returns the current status.\n *//**\n * Performs a health check:\n *\t- Check the server.\n *\t- Inspect the response.\n */\nfunction load() {}\n',
				output: '/**\n * Returns the current status.\n */\n\n/**\n * Performs a health check:\n *\t- Check the server.\n *\t- Inspect the response.\n */\nfunction load() {}\n',
				printWidth: 40,
				subject:
					'separates touching comments when the second contains a list after a tab',
				tabWidth: 4,
			},
			{
				input: '/**\n * Builds a page.\n *\n *\t@default\n *\t`first\n *\n *\n *\tlast`\n */\nfunction load() {}\n',
				output: '/**\n * Builds a page.\n *\n *\t@default\n *\t`first\n *\n *\n *\tlast`\n */\nfunction load() {}\n',
				printWidth: 40,
				subject: 'preserves blank lines in a default value after a tab',
				tabWidth: 4,
			},
			{
				input: '/**\n * Maps status codes to labels.\n *\n *\t| Code | Label |\n *\t| ---- | ----- |\n *\t| 200  | OK    |\n * @example\n *\n * // Look up the label.\n * const label = toLabel(200);\n * print(label);\n */\nfunction load() {}\n',
				output: '/**\n * Maps status codes to labels.\n *\n *\t| Code | Label |\n *\t| ---- | ----- |\n *\t| 200  | OK    |\n * @example\n *\n * // Look up the label.\n * const label = toLabel(200);\n * print(label);\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps example code on separate lines after a tab-indented table',
			},
			{
				input: '/**\n * Maps status codes to labels.\n *\n * | Code | Label |\n * | ---- | ----- |\n * | 200  | OK    |\n * @default\n *\n * "not   found"\n */\nfunction load() {}\n',
				output: '/**\n * Maps status codes to labels.\n *\n * | Code | Label |\n * | ---- | ----- |\n * | 200  | OK    |\n * @default\n *\n * "not   found"\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'preserves spaces in a default when Markdown includes the tag in a table',
			},
			{
				input: '/**\n * The tag looks like this:\n *\n * ```text\n * @example\n * ```\n *\n * Add one example for each way to call the function.\n */\nfunction load() {}\n',
				output: '/**\n * The tag looks like this:\n *\n * ```text\n * @example\n * ```\n *\n * Add one example for each way to call\n * the function.\n */\nfunction load() {}\n',
				printWidth: 40,
				subject: 'wraps prose below a fenced example of a block tag',
			},
			{
				input: '/** Maps status codes to labels.\n *\n *\t@example\n *\n * const label = toLabel(200);\n * print(label);\n */\nfunction load() {}\n',
				output: '/** Maps status codes to labels.\n *\n *\t@example\n *\n * const label = toLabel(200);\n * print(label);\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps example lines after a tab when the summary starts on the opening line',
			},
			{
				input: '/** Maps status codes to labels.\n *\n * ```text\n *\t@example\n * ```\n *\n * Add one example for each way to call the function.\n */\nfunction load() {}\n',
				output: '/** Maps status codes to labels.\n *\n * ```text\n *\t@example\n * ```\n *\n * Add one example for each way to call\n * the function.\n */\nfunction load() {}\n',
				printWidth: 40,
				subject:
					'wraps prose below a fenced tag with a tab after the star',
			},
			{
				input: '/**\n * {@link load} maps codes to labels.\n *\n *\t@default\n *\n * "not   found"\n */\nfunction load() {}\n',
				output: '/**\n * {@link load} maps codes to labels.\n *\n *\t@default\n *\n * "not   found"\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps spaces in a default after a tab when the summary starts with a link',
			},
			{
				input: '/** Loads the release notes:\n *\n * ```md\n * - Install the package:\n *\t```sh\n *\tnpm install\n *\t```\n * ```\n *\n * Returns the notes for the latest release.\n * @default\n *\n * "not   found"\n */\nfunction load() {}\n',
				output: '/** Loads the release notes:\n *\n * ```md\n * - Install the package:\n *\t```sh\n *\tnpm install\n *\t```\n * ```\n *\n * Returns the notes for the latest release.\n * @default\n *\n * "not   found"\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps a default separate from prose after a nested fence with tabs',
			},
			{
				input: '/**\n * {@link load} loads the notes:\n *\n * ```md\n * - Install the package:\n *\t```sh\n *\tnpm install\n *\t```\n * ```\n *\n *\t@example\n *\n * const notes = render();\n * print(notes);\n */\nfunction load() {}\n',
				output: '/**\n * {@link load} loads the notes:\n *\n * ```md\n * - Install the package:\n *\t```sh\n *\tnpm install\n *\t```\n * ```\n *\n *\t@example\n *\n * const notes = render();\n * print(notes);\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'preserves example code after a nested fence and a tab before the tag',
			},
			{
				input: '/**\n * Returns the current status.\n *//** Performs a health check:\n *\t- Check the server.\n *\t- Inspect the response.\n */\nfunction load() {}\n',
				output: '/**\n * Returns the current status.\n */\n\n/** Performs a health check:\n *\t- Check the server.\n *\t- Inspect the response.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'separates touching comments when a tabbed list follows prose on the opening line',
			},
			{
				input: '/**\n * Returns the current status.\n *//**\n * {@link check}\n *\t```js\n *\tcheck();\n *\t```\n */\nfunction load() {}\n',
				output: '/**\n * Returns the current status.\n */\n\n/**\n * {@link check}\n *\t```js\n *\tcheck();\n *\t```\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'separates touching comments when a tabbed fence follows an inline link',
			},
			{
				input: '/**\n * Returns the current status.\n *//** Performs a health check:\n *\tRun it before deployment.\n */\nfunction load() {}\n',
				output: '/**\n * Returns the current status.\n *\n * Performs a health check: Run it before deployment.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject: 'merges touching prose across a tabbed continuation',
			},
			{
				input: '/**\n * Save the settings\n *\tbefore running the command.\n *\n *\t\t- Run   the build\n *\t\t  before deployment.\n */\nfunction load() {}\n',
				output: '/**\n * Save the settings before running the\n * command.\n *\n *\t\t- Run   the build\n *\t\t  before deployment.\n */\nfunction load() {}\n',
				printWidth: 40,
				subject:
					'joins prose across a tab after the star and keeps a second tab as indentation',
			},
			{
				input: '/**\n * - Set up the project.\n *\n *\t1.\n *      - Run `npm run\n *   build` before deployment.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\n *\t1.\n *      - Run `npm run\n *   build` before deployment.\n */\nfunction load() {}\n',
				printWidth: 65,
				subject:
					'preserves spaces in code when a tab precedes a list marker on its own line',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Set up the project.\n *\n *\t1.\n *      - Verify the version.\n *       > Use the current release.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\n *\t1.\n *      - Verify the version.\n *       > Use the current release.\n */\nfunction load() {}\n',
				printWidth: 65,
				subject:
					'keeps a quote separate when a tab precedes a list marker on its own line',
				tabWidth: 4,
			},
			{
				input: '/**\n * - Set up the project.\n *\t1. Select the language.\n *     2. Select the year.\n *       > Use the current year by default.\n *\n * Save the settings before you close the dialog and return to the dashboard.\n */\nfunction load() {}\n',
				output: '/**\n * - Set up the project.\n *\t1. Select the language.\n *     2. Select the year.\n *       > Use the current year by default.\n *\n * Save the settings before you close the dialog and return to\n * the dashboard.\n */\nfunction load() {}\n',
				printWidth: 65,
				subject:
					'keeps a quote after a tab in an earlier item and wraps separate prose',
				tabWidth: 4,
			},
			{
				input: '/** Usage:\n *\n * 1. Select the language.\n * 2. Select the year.\n *    2024. The rules changed.\n */\nfunction load() {}\n',
				output: '/** Usage:\n *\n * 1. Select the language.\n * 2. Select the year.\n *    2024. The rules changed.\n */\nfunction load() {}\n',
				printWidth: 80,
				subject:
					'keeps a numbered continuation that starts a list item in hover text',
			},
			{
				input: '/**\n * {@link load}\n *\n *   1. Select the language.\n *     2024. The rules changed.\n */\nfunction load(value) {}\n',
				output: '/**\n * {@link load}\n *\n *   1. Select the language.\n *     2024. The rules changed.\n */\nfunction load(value) {}\n',
				printWidth: 65,
				subject:
					'keeps separate list items after a standalone inline link',
			},
			{
				input: '/**\n * @param {string} value - {@link Value | the configured value} for the current project.\n *\n *                         - Enable caching.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value - {@link Value | the configured value} for\n *   the current project.\n *\n *                         - Enable caching.\n */\nfunction load(value) {}\n',
				printWidth: 50,
				subject:
					'keeps a nested list below a parameter dash and an inline link',
			},
			{
				input: '/**\n * @param {string} value - {@link Explorer} for this deployment.\n *\n * - Enable caching.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value - {@link Explorer}\n *   for this deployment.\n *\n * - Enable caching.\n */\nfunction load(value) {}\n',
				printWidth: 40,
				subject: 'keeps a second bullet level with the parameter dash',
			},
			{
				input: '/**\n * @param {string} value - {@link Explorer} for this deployment.\n *                         2. Enable caching.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value - {@link Explorer} for\n *   this deployment.\n *                         2. Enable caching.\n */\nfunction load(value) {}\n',
				printWidth: 40,
				subject:
					'keeps the first item above an aligned numbered continuation',
			},
			{
				input: '/**\n * @param {string} value - ExplorerConfiguration for this deployment.\n * 2. Enable caching.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param {string} value - ExplorerConfiguration\n *   for this deployment.\n * 2. Enable caching.\n */\nfunction load(value) {}\n',
				printWidth: 40,
				subject:
					'keeps a numbered list after a long first word in a parameter description',
			},
			{
				input: '/**\n * @param x {@link Options} that control how the deployment behaves when the service restarts after a crash.\n *   - `cache` keeps results.\n */\nfunction load(x) {}\n',
				output: '/**\n * @param x {@link Options} that control how the deployment behaves when the\n *   service restarts after a crash.\n *   - `cache` keeps results.\n */\nfunction load(x) {}\n',
				printWidth: 80,
				subject: 'wraps text after an opening inline link above a list',
			},
			{
				input: '/**\n * @param x {@link Options}\n *   for this deployment.\n *\n *   - `cache` keeps results.\n */\nfunction load(x) {}\n',
				output: '/**\n * @param x {@link Options}\n *   for this deployment.\n *\n *   - `cache` keeps results.\n */\nfunction load(x) {}\n',
				printWidth: 80,
				subject:
					'keeps an existing break after an opening inline link above a list',
			},
			{
				input: '/**\n * @param output -\n *   {@link Buffer | the buffer} filled\n *   with:\n *                    - Grayscale for unchanged pixels\n *                    - Red for different pixels\n */\nfunction render() {}\n',
				output: '/**\n * @param output -\n *   {@link Buffer | the buffer} filled\n *   with:\n *                    - Grayscale for unchanged pixels\n *                    - Red for different pixels\n */\nfunction render() {}\n',
				printWidth: 40,
				subject:
					'keeps an existing break before a link above an indented block',
			},
			{
				input: '/**\n * @throws {TypeError} If the value is invalid. See {@link Foo | the full\n *   guide} for details on each of the supported configuration formats and defaults.\n */\nfunction load(x) {}\n',
				output: '/**\n * @throws {TypeError} If the value is invalid. See {@link Foo | the full guide}\n *   for details on each of the supported configuration formats and defaults.\n */\nfunction load(x) {}\n',
				printWidth: 80,
				subject:
					'joins a split inline link in a typed `@throws` description',
			},
			{
				input: '/**\n * @returns {string[]} Match `"red\n *                     blue"` exactly before adding the result to the list of available colors.\n */\nfunction load(value) {}\n',
				output: '/**\n * @returns {string[]} Match `"red blue"` exactly before adding\n *   the result to the list of available colors.\n */\nfunction load(value) {}\n',
				printWidth: 65,
				subject:
					'joins an aligned code span after an array return type',
			},
			{
				input: '/**\n * @param value {string[]} Match `"red\n *                         blue"` exactly before adding the result to the list of available colors.\n */\nfunction load(value) {}\n',
				output: '/**\n * @param value {string[]} Match `"red blue"` exactly before\n *   adding the result to the list of available colors.\n */\nfunction load(value) {}\n',
				printWidth: 65,
				subject:
					'joins a code span after an array type following the parameter name',
			},
			{
				input: '/** Usage:\n *\n * - Run `deploy` only after verifying that all deployment settings are correct and saved\n *   in the project configuration.\n */\nfunction load(value) {}\n',
				output: '/**\n * Usage:\n *\n * - Run `deploy` only after verifying that all deployment\n *   settings are correct and saved in the project configuration.\n */\nfunction load(value) {}\n',
				printWidth: 65,
				subject:
					'wraps list prose when the code span ends before the line break',
			},
			{
				input: '/** Available options:\n *\n * - Set the cache to keep results. See {@link Foo | the full\n *   guide} for details on each of the supported configuration formats and defaults here.\n */\nfunction load(x) {}\n',
				output: '/**\n * Available options:\n *\n * - Set the cache to keep results. See {@link Foo | the full guide} for details\n *   on each of the supported configuration formats and defaults here.\n */\nfunction load(x) {}\n',
				printWidth: 80,
				subject:
					'joins a split inline link in a list below opening prose',
			},
			{
				input: '/** Available options:\n *\n * - Cache results until the configuration changes.\n *   - Use a shorter lifetime when running in development mode to avoid unnecessary delays while testing.\n */\nexport function load() {}\n',
				output: '/** Available options:\n *\n * - Cache results until the configuration changes.\n *   - Use a shorter lifetime when running in development mode to\n *     avoid unnecessary delays while testing.\n */\nexport function load() {}\n',
				printWidth: 65,
				subject:
					'keeps list items at the same level in hover text when wrapping an indented item',
			},
			{
				input: '/** Available options:\n *\n * - Cache results until\n *   the configuration changes.\n */\nexport function load() {}\n',
				output: '/**\n * Available options:\n *\n * - Cache results until the configuration changes.\n */\nexport function load() {}\n',
				printWidth: 65,
				subject:
					'moves the opening line after joining a list item’s continuation',
			},
			{
				input: '/**\n * @param {Array<\n *   string\n * >} value The first argument\n * @param index The second argument\n */\nfunction render(value, index) {}\n',
				output: '/**\n * @param {Array<\n *   string\n * >} value The first argument\n * @param index The second argument\n */\nfunction render(value, index) {}\n',
				printWidth: 40,
				subject:
					'keeps parameter tags together after a multi-line generic type',
			},
			{
				input: '/**\n * @returns - `requestedOrganizationIdentifier` for managed accounts.\n * - `name` for personal accounts.\n */\nfunction render(value) {\n  return value;\n}\n',
				output: '/**\n * @returns - `requestedOrganizationIdentifier`\n *   for managed accounts.\n * - `name` for personal accounts.\n */\nfunction render(value) {\n  return value;\n}\n',
				printWidth: 40,
				subject:
					'keeps the first list marker in `@returns` with its code span',
			},
			{
				input: '/**\n * @param [pattern=/^foo/] > Matches only values with the foo prefix.\n * @param fallback The value returned if the pattern does not match.\n */\nfunction render(pattern, fallback) {}\n',
				output: '/**\n * @param [pattern=/^foo/] > Matches only values with the foo prefix.\n *\n * @param fallback The value returned if the pattern does not\n *   match.\n */\nfunction render(pattern, fallback) {}\n',
				printWidth: 65,
				subject:
					'separates the next tag from a block quote after a regular expression default',
			},
			{
				input: '/**\n * @param [pattern=/\\]/] Matches a trailing bracket.\n * > Use it for nested keys.\n * @param fallback The value returned if the pattern does not match.\n */\nfunction render(pattern, fallback) {}\n',
				output: '/**\n * @param [pattern=/\\]/] Matches a trailing bracket.\n * > Use it for nested keys.\n *\n * @param fallback The value returned if the pattern does not\n *   match.\n */\nfunction render(pattern, fallback) {}\n',
				printWidth: 65,
				subject:
					'separates a standalone block quote from the next tag after an ambiguous default',
			},
			{
				input: '/**\n * @param [filter=/]  /] {RegExp | "no  filter"}\n */\nfunction render(filter) {}\n',
				output: '/**\n * @param [filter=/]  /] {RegExp | "no  filter"}\n */\nfunction render(filter) {}\n',
				printWidth: 80,
				subject:
					'keeps a closing bracket inside a regular expression in a parameter default',
			},
			{
				input: '/**\n * @param [filter="/path/to/file"] A detailed message that will wrap to explain the file.\n */\nfunction render(filter) {}\n',
				output: '/**\n * @param [filter="/path/to/file"] A\n *   detailed message that will wrap to\n *   explain the file.\n */\nfunction render(filter) {}\n',
				printWidth: 40,
				subject:
					'wraps a description after a quoted path in a parameter default',
			},
			{
				input: '/**\n * @param [filter=/\\]  /] {RegExp | "no  filter"}\n */\nfunction render(filter) {}\n',
				output: '/**\n * @param [filter=/\\]  /] {RegExp | "no  filter"}\n */\nfunction render(filter) {}\n',
				printWidth: 80,
				subject:
					'keeps a default and type intact after an escaped bracket followed by spaces',
			},
			{
				input: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @deprecated()\n */\nfunction render() {\n  return "text";\n}\n',
				output: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @deprecated()\n */\nfunction render() {\n  return "text";\n}\n',
				printWidth: 80,
				subject:
					'preserves a tag mention with parentheses after an unmatched backtick',
			},
			{
				input: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @deprecated\n */\nfunction render() {\n  return "text";\n}\n',
				output: '/**\n * @returns {string} The text after the ` mark, which callers sometimes pair with @deprecated\n */\nfunction render() {\n  return "text";\n}\n',
				printWidth: 80,
				subject:
					'keeps a final tag mention after an unmatched backtick in the description',
			},
			{
				input: '/**\n * @returns {string} A shell token such as `notify @here:` that the worker can display in its status message.\n */\nfunction render() {\n  return "text";\n}\n',
				output: '/**\n * @returns {string} A shell token such\n *   as `notify @here:` that the worker\n *   can display in its status message.\n */\nfunction render() {\n  return "text";\n}\n',
				printWidth: 40,
				subject:
					'wraps a description around a code span containing a tag example',
			},
			{
				input: '/** See [guide].\n *\n *     [guide]: /install\n *\n * An anonymous request uses the fallback account configured for the current environment.\n */\nfunction render() {\n  return "text";\n}\n',
				output: '/** See [guide].\n *\n *     [guide]: /install\n *\n * An anonymous request uses the\n * fallback account configured for the\n * current environment.\n */\nfunction render() {\n  return "text";\n}\n',
				printWidth: 40,
				subject:
					'wraps prose below an indented link definition and keeps the opening line',
			},
			{
				input: '/** Reads the value from the cache and returns it to the caller when present.\n * @returns The value:\n *   - `null` when missing\n *     - nested\n */\nfunction render(x) {}\n',
				output: '/**\n * Reads the value from the cache and returns it to the\n * caller when present.\n *\n * @returns The value:\n *   - `null` when missing\n *     - nested\n */\nfunction render(x) {}\n',
				printWidth: 60,
				subject:
					'wraps opening prose independently of indentation in a later tag',
			},
			{
				input: "/**\n * @param [eq='='] . The substring used to delimit keys and values in the query string.\n */\nfunction render(eq) {}\n",
				output: "/**\n * @param [eq='='] . The substring used to delimit keys and values in the query\n *   string.\n */\nfunction render(eq) {}\n",
				printWidth: 80,
				subject:
					'wraps a description starting with a period after an optional parameter',
			},
			{
				input: '/**\n * @param {string} ext .js or .ts, the extension used for JavaScript or TypeScript files.\n */\nfunction render(ext) {}\n',
				output: '/**\n * @param {string} ext .js or .ts, the\n *   extension used for JavaScript or\n *   TypeScript files.\n */\nfunction render(ext) {}\n',
				printWidth: 40,
				subject: 'wraps file extensions in a parameter description',
			},
			{
				input: '/**\n * @param {Object[]} value\n * @param value[] .mode {"save  as"} The mode to use.\n */\nfunction render(value) {}\n',
				output: '/**\n * @param {Object[]} value\n * @param value[] .mode {"save  as"} The mode to use.\n */\nfunction render(value) {}\n',
				printWidth: 40,
				subject:
					'preserves a type when a space precedes the dot in an array property name',
			},
			{
				input: '/** @deprecated Use `read` instead.\n * @param key The key to read\n *   from the cache.\n */\nfunction render(key) {}\n',
				output: '/**\n * @deprecated Use `read` instead.\n *\n * @param key The key to read from the cache.\n */\nfunction render(key) {}\n',
				printWidth: 80,
				subject:
					'moves an opening tag on the same pass that joins a parameter description',
			},
			{
				input: '/** Loads the value:\n * - reads the\n *   key first.\n */\nfunction render(key) {}\n',
				output: '/**\n * Loads the value:\n * - reads the key first.\n */\nfunction render(key) {}\n',
				printWidth: 80,
				subject:
					'moves opening prose on the same pass that joins a list item',
			},
			{
				input: '/** An @internal helper.\n * @param {string} options See [guide].\n *\n *                                [guide]: /install\n */\nfunction render(options) {}\n',
				output: '/** An @internal helper.\n *\n * @param {string} options See [guide].\n *\n *                                [guide]: /install\n */\nfunction render(options) {}\n',
				printWidth: 40,
				subject:
					'keeps a link definition aligned when opening prose contains a tag',
			},
			{
				input: '/**\n * @returns {module:lib/parser} The parser that reads the configuration file and loads all the values in it.\n */\nfunction render(key) {}\n',
				output: '/**\n * @returns {module:lib/parser} The\n *   parser that reads the configuration\n *   file and loads all the values in\n *   it.\n */\nfunction render(key) {}\n',
				printWidth: 40,
				subject: 'wraps a description after a module path in a type',
			},
			{
				input: '/** @deprecated Use `load` instead.\n * @returns See [guide].\n *\n *              [guide]: /install\n */\nfunction render(x) {}\n',
				output: '/** @deprecated Use `load` instead.\n *\n * @returns See [guide].\n *\n *              [guide]: /install\n */\nfunction render(x) {}\n',
				printWidth: 40,
				subject:
					'keeps an opening tag when its margin affects a link definition in a later tag',
			},
			{
				input: '/** @returns See [guide].\n *\n *              [guide]: /install\n */\nfunction render(x) {}\n',
				output: '/** @returns See [guide].\n *\n *              [guide]: /install\n */\nfunction render(x) {}\n',
				printWidth: 40,
				subject:
					'keeps `@returns` on the opening line so its link definition stays aligned',
			},
			{
				input: '// - Expect `"red\n//    blue"` in the output.\n//\n// Other callers can use the default settings for this operation.\nfunction parse() {}\n',
				output: '// - Expect `"red\n//    blue"` in the output.\n//\n// Other callers can use the default\n// settings for this operation.\nfunction parse() {}\n',
				printWidth: 40,
				subject:
					'preserves spaces beyond a list marker inside a code span',
			},
			{
				input: '// 1. Expect `"red\n//   blue"` in the output.\n//\n// Other callers can use the default settings for this operation.\nfunction parse() {}\n',
				output: '// 1. Expect `"red\n//   blue"` in the output.\n//\n// Other callers can use the default\n// settings for this operation.\nfunction parse() {}\n',
				printWidth: 40,
				subject:
					'preserves partial indentation inside an ordered list’s code span',
			},
			{
				input: '/**\n * 1. Select the type.\n *    -\tCheck `"red\n *    \tblue"` exactly.\n */\nfunction parse() {}\n',
				output: '/**\n * 1. Select the type.\n *    -\tCheck `"red\n *    \tblue"` exactly.\n */\nfunction parse() {}\n',
				printWidth: 40,
				subject: 'preserves a literal tab in a nested list’s code span',
			},
			{
				input: '/**\n * @param {string} x See `"red\n *                    blue"` in the output.\n */\nfunction parse(x) {\n  return x;\n}\n',
				output: '/**\n * @param {string} x See `"red\n *                    blue"` in the output.\n */\nfunction parse(x) {\n  return x;\n}\n',
				printWidth: 40,
				subject:
					'preserves spaces beyond a tag description’s alignment in a code span',
			},
			{
				input: '/**\n * @param {string} x See `"red\n *                   blue"` in the output.\n */\nfunction parse(x) {\n  return x;\n}\n',
				output: '/**\n * @param {string} x See `"red blue"` in\n *   the output.\n */\nfunction parse(x) {\n  return x;\n}\n',
				printWidth: 40,
				subject: 'joins a code span aligned with the tag description',
			},
			{
				input: '/**\n * @param {string}\tx See `"red\n *                    blue"` in the output.\n */\nfunction render(x) {}\n',
				output: '/**\n * @param {string}\tx See `"red\n *                    blue"` in the output.\n */\nfunction render(x) {}\n',
				printWidth: 40,
				subject:
					'keeps literal spaces after a tag prefix containing a tab',
			},
			{
				input: '/**\n * @param {string} x See `"red\n * \t\t\t\t\t\t\tblue"` in the output.\n */\nfunction render(x) {}\n',
				output: '/**\n * @param {string} x See `"red\n * \t\t\t\t\t\t\tblue"` in the output.\n */\nfunction render(x) {}\n',
				printWidth: 40,
				subject:
					'keeps tabs past the description column inside a code span',
			},
			{
				input: '/**\n * Show the current order status. @param {"waiting for confirmation" | "ready"} status\n */\nfunction render(status) {}\n',
				output: '/**\n * Show the current order status. @param {"waiting for confirmation" | "ready"} status\n */\nfunction render(status) {}\n',
				printWidth: 40,
				subject: 'keeps parameter types after prose intact',
			},
			{
				input: '/**\n * Display status. @type\n * {"waiting for confirmation" | "ready"}\n */\nlet render = "waiting for confirmation";\n',
				output: '/**\n * Display status. @type\n * {"waiting for confirmation" | "ready"}\n */\nlet render = "waiting for confirmation";\n',
				printWidth: 40,
				subject: 'keeps a type on the line below a tag after prose',
			},
			{
				input: '/**\n * @param status{"waiting for confirmation" | "ready"}\n */\nfunction render(status) {}\nrender("waiting for confirmation");\n',
				output: '/**\n * @param status{"waiting for confirmation" | "ready"}\n */\nfunction render(status) {}\nrender("waiting for confirmation");\n',
				printWidth: 40,
				subject: 'keeps a type touching a parameter name intact',
			},
			{
				input: '/**\n * @param[status] {"waiting for confirmation" | "ready"} Current status.\n */\nfunction render(status) {}\nrender("waiting for confirmation");\n',
				output: '/**\n * @param [status] {"waiting for confirmation" | "ready"} Current\n *   status.\n */\nfunction render(status) {}\nrender("waiting for confirmation");\n',
				printWidth: 40,
				subject:
					'preserves the type after an optional parameter adjacent to `@param`',
			},
			{
				input: '/**\n * @param[status] {"a  b" | "c"} Current status.\n */\nfunction render(status) {}\nrender("a  b");\n',
				output: '/**\n * @param [status] {"a  b" | "c"} Current status.\n */\nfunction render(status) {}\nrender("a  b");\n',
				printWidth: 80,
				subject:
					'preserves double spaces in an optional parameter type',
			},
			{
				input: '/**\n * Show the current status. @param[status] {"waiting for confirmation" | "ready"} Current status.\n */\nfunction render(status) {}\nrender("waiting for confirmation");\n',
				output: '/**\n * Show the current status. @param[status] {"waiting for confirmation" | "ready"} Current status.\n */\nfunction render(status) {}\nrender("waiting for confirmation");\n',
				printWidth: 40,
				subject:
					'keeps `@param` and the optional parameter together after prose',
			},
			{
				input: '/**\n * @param action -\n *\t\topen(file);\n *\t\tread(file);\n */\nfunction render(action) {}\n',
				output: '/**\n * @param action -\n *\t\topen(file);\n *\t\tread(file);\n */\nfunction render(action) {}\n',
				printWidth: 40,
				subject:
					'preserves tab-indented code below a parameter with a trailing dash',
			},
			{
				input: '/**\n * @template T - The type of each item, in the order in which the items were first added to the queue.\n * @param {T} item\n */\nfunction render(item) {}\n',
				output: '/**\n * @template T - The type of each item,\n *   in the order in which the items\n *   were first added to the queue.\n *\n * @param {T} item\n */\nfunction render(item) {}\n',
				printWidth: 40,
				subject:
					'wraps a type parameter description that mentions a modifier',
			},
			{
				input: '/**\n * Works with the @Input decorator.\n *\n * This paragraph belongs to the tag until a new section begins.\n * @returns The last value assigned to this property before the change.\n */\nfunction render() {}\n',
				output: '/**\n * Works with the @Input decorator.\n *\n * This paragraph belongs to the tag until a new section begins.\n *\n * @returns The last value assigned to\n *   this property before the change.\n */\nfunction render() {}\n',
				printWidth: 40,
				subject:
					'resumes wrapping at the next tag after a tag in prose',
			},
			{
				input: '/**\n * @deprecated Use the new renderer. @returns {"waiting for confirmation" | "ready"}\n */\nfunction render() {}\n',
				output: '/**\n * @deprecated Use the new renderer. @returns {"waiting for confirmation" | "ready"}\n */\nfunction render() {}\n',
				printWidth: 40,
				subject: 'keeps return types after another tag intact',
			},
			{
				input: '/**\n * @param [status] {"a  b" | "ready"} Select the text to render in the dialog.\n */\nfunction render(status) {}\n',
				output: '/**\n * @param [status] {"a  b" | "ready"} Select\n *   the text to render in the dialog.\n */\nfunction render(status) {}\n',
				printWidth: 40,
				subject:
					'preserves spaces in types after optional parameter names',
			},
			{
				input: '/**\n * @param {Object} [options={ label: "a  b",\n *   retries: 3 }] Options for the request sent to the server.\n */\nfunction render(options) {}\n',
				output: '/**\n * @param {Object} [options={ label: "a  b",\n *   retries: 3 }] Options for the request sent to the server.\n */\nfunction render(options) {}\n',
				printWidth: 40,
				subject:
					'keeps a parameter default that continues on the next line',
			},
			{
				input: '/**\n * @param[status{"a  b" | "c"} Current status.\n */\nfunction render(status) {}\nrender("a  b");\n',
				output: '/**\n * @param[status{"a  b" | "c"} Current status.\n */\nfunction render(status) {}\nrender("a  b");\n',
				printWidth: 80,
				subject: 'keeps an unclosed optional parameter as written',
			},
			{
				input: '/**\n * @param {Object} [options={ label: "a  b", retries: 3 }] Options for the request sent to the server.\n */\nfunction render(options) {}\n',
				output: '/**\n * @param {Object} [options={ label: "a  b", retries: 3 }] Options\n *   for the request sent to the server.\n */\nfunction render(options) {}\n',
				printWidth: 40,
				subject:
					'wraps a description after a complete parameter default',
			},
			{
				input: '/**\n * @template [T=string] The response type.\n * > Use the server default.\n * @template [U=number] The error code.\n */\nfunction render() {}\n',
				output: '/**\n * @template [T=string] The response type.\n * > Use the server default.\n *\n * @template [U=number] The error code.\n */\nfunction render() {}\n',
				printWidth: 40,
				subject:
					'separates the next `@template` tag from a block quote after a default',
			},
			{
				input: '/**\n * @param status {"waiting for confirmation" | "ready"}\n */\nfunction render(status) {}\n',
				output: '/**\n * @param status {"waiting for confirmation" | "ready"}\n */\nfunction render(status) {}\n',
				printWidth: 40,
				subject: 'keeps long types after parameter names intact',
			},
			{
				input: '/**\n * @param status {"waiting for confirmation" | "ready"\n *   } Current status.\n */\nfunction render(status) {}\n',
				output: '/**\n * @param status {"waiting for confirmation" | "ready"\n *   } Current status.\n */\nfunction render(status) {}\n',
				printWidth: 40,
				subject: 'preserves a multi-line type after a parameter name',
			},
			{
				input: '/**\n * @template {object} const InputSchema, OutputSchema\n * @param {InputSchema} input\n */\nfunction render(input) {}\n',
				output: '/**\n * @template {object} const InputSchema, OutputSchema\n *\n * @param {InputSchema} input\n */\nfunction render(input) {}\n',
				printWidth: 40,
				subject: 'keeps type parameters with their modifiers',
			},
			{
				input: '/**\n * @template in out VeryLongInvariantTypeParameterName\n */\nclass Container {}\n',
				output: '/**\n * @template in out VeryLongInvariantTypeParameterName\n */\nclass Container {}\n',
				printWidth: 40,
				subject: 'keeps variance modifiers with their type parameter',
			},
			{
				input: '/**\n * @template [First = string], [Second = number]\n */\nclass Container {}\n',
				output: '/**\n * @template [First = string], [Second = number]\n */\nclass Container {}\n',
				printWidth: 40,
				subject: 'keeps multiple type parameter defaults together',
			},
			{
				input: '/**\n * @param output - Buffer for the diff. Filled with:\n *                 - Grayscale for unchanged pixels\n *                 - Red for different pixels\n */\nfunction diff(output) {}\n',
				output: '/**\n * @param output - Buffer for the diff.\n *   Filled with:\n *                 - Grayscale for unchanged pixels\n *                 - Red for different pixels\n */\nfunction diff(output) {}\n',
				printWidth: 40,
				subject: 'keeps lists aligned below a parameter description',
			},
			{
				input: '/**\n * @param input - Read these settings.\n *\t```ts\n *\tparse(input);\n *\t```\n */\nfunction parse(input) {}\n',
				output: '/**\n * @param input - Read these settings.\n *\t```ts\n *\tparse(input);\n *\t```\n */\nfunction parse(input) {}\n',
				printWidth: 40,
				subject:
					'keeps a tab before a fenced example in a parameter description',
			},
			{
				input: '/**\n * @param output - Buffer for the diff.\n *                 Each pixel shows the difference between images.\n */\nfunction diff(output) {}\n',
				output: '/**\n * @param output - Buffer for the diff.\n *   Each pixel shows the difference\n *   between images.\n */\nfunction diff(output) {}\n',
				printWidth: 40,
				subject: 'wraps aligned prose in a parameter description',
			},
			{
				input: '/**\n * Read [this @returns\n * {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render(output) {}\n',
				output: '/**\n * Read [this @returns\n * {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render(output) {}\n',
				printWidth: 40,
				subject: 'keeps the type below `@returns` in a link label',
			},
			{
				input: '/**\n * Read [this\n * @returns {"ready" |\n * "waiting for confirmation"}](https://example.test).\n */\nfunction render() {}\n',
				output: '/**\n * Read [this\n * @returns {"ready" |\n * "waiting for confirmation"}](https://example.test).\n */\nfunction render() {}\n',
				printWidth: 40,
				subject: 'preserves a multi-line return type in a link label',
			},
			{
				input: '/**\n * @returns The exit code of the command that ran: \n *   - Usage error\n *   - Network error\n */\nfunction render() {}\n',
				output: '/**\n * @returns The exit code of the command\n *   that ran:\n *   - Usage error\n *   - Network error\n */\nfunction render() {}\n',
				printWidth: 40,
				subject:
					'wraps a tag description that ends with one space above a list',
				unwrapped:
					'/**\n * @returns The exit code of the command that ran:\n *   - Usage error\n *   - Network error\n */\nfunction render() {}\n',
			},
			{
				input: '/**\n * @returns The exit code of the command that ran:  \n *   Usage errors are different from network errors.\n */\nfunction render() {}\n',
				output: '/**\n * @returns The exit code of the command that ran:  \n *   Usage errors are different from network errors.\n */\nfunction render() {}\n',
				printWidth: 40,
				subject: 'preserves a hard break within a return description',
			},
			{
				input: '/**\n * @param {Buffer}   output   The buffer that the result is written to when the caller provides one for the whole of the run.\n *\n * A later paragraph.\n */\nfunction render(output) {}\n',
				output: '/**\n * @param {Buffer} output The buffer\n *   that the result is written to when\n *   the caller provides one for the\n *   whole of the run.\n *\n * A later paragraph.\n */\nfunction render(output) {}\n',
				printWidth: 40,
				subject:
					'wraps a padded description above an unindented paragraph',
			},
			{
				input: '/**\n * @deprecated Read [this @returns\n * {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render(output) {}\n',
				output: '/**\n * @deprecated Read [this @returns\n * {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render(output) {}\n',
				printWidth: 48,
				subject:
					'keeps a multi-line return type in a link inside another tag',
			},
			{
				input: '/**\n * @param {string} path/{id} The path of the resource in the specified collection.\n */\nfunction render(output) {}\n',
				output: '/**\n * @param {string} path/{id} The path of the resource in the specified collection.\n */\nfunction render(output) {}\n',
				printWidth: 40,
				subject: 'keeps braces inside a path after a parameter type',
			},
			{
				input: '/**\n * @param status{@link Foo | the label} Current status of the program.\n */\nfunction render(output) {}\n',
				output: '/**\n * @param status{@link Foo | the label} Current status of the program.\n */\nfunction render(output) {}\n',
				printWidth: 40,
				subject: 'keeps an inline tag next to a parameter name',
			},
			{
				input: '/**\n * @param output -\n *     The buffer that receives one color for each pixel that differs between the two images.\n */\nfunction render(output) {}\n',
				output: '/**\n * @param output - The buffer that receives one color for each pixel that\n *   differs between the two images.\n */\nfunction render(output) {}\n',
				printWidth: 80,
				subject:
					'wraps a description with a hanging indent below a dash',
			},
			{
				input: '/**\n * @returns     The exit code:\n *              1. Usage error\n *              2. Network error\n */\nfunction render(output) {}\n',
				output: '/**\n * @returns     The exit code:\n *              1. Usage error\n *              2. Network error\n */\nfunction render(output) {}\n',
				printWidth: 80,
				subject:
					'keeps a numbered list aligned with a padded return description',
			},
			{
				input: '/**\n * @type number | "a  b"\n */\nlet value = "a  b";\n',
				output: '/**\n * @type number | "a  b"\n */\nlet value = "a  b";\n',
				printWidth: 40,
				subject: 'preserves repeated spaces inside an unbraced type',
			},
			{
				input: '/**\n * @param action -\n *                      open(file);\n *                      read(file);\n */\nfunction render(action) {}\n',
				output: '/**\n * @param action -\n *                      open(file);\n *                      read(file);\n */\nfunction render(action) {}\n',
				printWidth: 40,
				subject:
					'keeps indented code below a parameter with a trailing dash',
			},
			{
				input: '/**\n * @param {Buffer}        output   Buffer for the diff. Filled with:\n *                                 - Grayscale for unchanged pixels\n *                                 - Red for different pixels\n */\nfunction diff(output) {}\n',
				output: '/**\n * @param {Buffer}        output   Buffer for the diff. Filled with:\n *                                 - Grayscale for unchanged pixels\n *                                 - Red for different pixels\n */\nfunction diff(output) {}\n',
				printWidth: 80,
				subject:
					'preserves the alignment of a padded parameter and its list',
			},
			{
				input: '/**\n * @param output -     Write the result here.\n *                     ```js\n *                     open(output);\n *                     read(output);\n *                     ```\n */\nfunction diff(output) {}\n',
				output: '/**\n * @param output -     Write the result here.\n *                     ```js\n *                     open(output);\n *                     read(output);\n *                     ```\n */\nfunction diff(output) {}\n',
				printWidth: 40,
				subject: 'keeps the padding above an aligned fence',
			},
			{
				input: '/**\n * @param output - {@link Buffer | the buffer} filled with:\n *                    - Grayscale for unchanged pixels\n *                    - Red for different pixels\n */\nfunction render() {}\n',
				output: '/**\n * @param output - {@link Buffer | the buffer} filled\n *   with:\n *                    - Grayscale for unchanged pixels\n *                    - Red for different pixels\n */\nfunction render() {}\n',
				printWidth: 40,
				subject:
					'keeps both bullets nested below the parameter’s opening link',
			},
			{
				input: '/**\n * Read [this @returns {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render() {}\n',
				output: '/**\n * Read [this @returns {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render() {}\n',
				printWidth: 48,
				subject: 'preserves a return type in a link label',
			},
			{
				input: '/**\n * @deprecated Read [this @returns {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render() {}\n',
				output: '/**\n * @deprecated Read [this @returns {"waiting for confirmation" | "ready"}](https://example.test).\n */\nfunction render() {}\n',
				printWidth: 48,
				subject: 'preserves a return type in a link within another tag',
			},
			{
				input: '/**\n * Display status. $$ @returns {"waiting for confirmation" | "ready"} $$\n */\nfunction render() {}\n',
				output: '/**\n * Display status. $$ @returns {"waiting for confirmation" | "ready"} $$\n */\nfunction render() {}\n',
				printWidth: 48,
				subject: 'preserves a return type inside inline math',
			},
			{
				input: '/**\n * @template T,\n * U The type parameters of this very long one.\n */\nfunction render() {}\n',
				output: '/**\n * @template T,\n * U The type parameters of this very long one.\n */\nfunction render() {}\n',
				printWidth: 40,
				subject:
					'keeps a trailing comma from adding another type parameter',
			},
			{
				input: '/**\n * @extends Bar<"waiting for confirmation", "ready">\n */\nclass Foo extends Bar {}\n',
				output: '/**\n * @extends Bar<"waiting for confirmation", "ready">\n */\nclass Foo extends Bar {}\n',
				printWidth: 40,
				subject:
					'keeps unbraced type arguments together in an `@extends` tag',
			},
			{
				input: '/**\n * @default \'    \'\n */\nconst indent = "    ";\n',
				output: '/**\n * @default \'    \'\n */\nconst indent = "    ";\n',
				printWidth: 40,
				subject: 'preserves spaces inside documented default values',
			},
			{
				input: '/**\n * @defaultValue [\n *   "dist", // build output\n *   "node_modules",\n * ]\n */\nconst ignore = [];\n',
				output: '/**\n * @defaultValue [\n *   "dist", // build output\n *   "node_modules",\n * ]\n */\nconst ignore = [];\n',
				printWidth: 40,
				subject: 'preserves line breaks in documented default values',
			},
			{
				input: '//  [cache]:\n// CacheInvalidationConfiguration determines how long entries stay valid.\n//\n// Refresh the cache before reading the next batch of entries.\nfoo();\n',
				output: '//  [cache]:\n// CacheInvalidationConfiguration determines how long entries stay valid.\n//\n// Refresh the cache before reading the\n// next batch of entries.\nfoo();\n',
				printWidth: 40,
				subject:
					'keeps plain prose from completing a link definition on the preceding line',
			},
			{
				input: '//  [guide]:\n// https://example.test/guide/installation for Linux.\n//\n// See [guide].\n//\n// [guide]: https://example.test/start\n//\n// The settings below apply to every supported environment.\nconst ok = true;\n',
				output: '//  [guide]:\n// https://example.test/guide/installation for Linux.\n//\n// See [guide].\n//\n// [guide]: https://example.test/start\n//\n// The settings below apply to every\n// supported environment.\nconst ok = true;\n',
				printWidth: 40,
				subject:
					'preserves the destination of a reference link across a retained line',
			},
			{
				input: '// 1. Read the [guide].\n//\n//     [guide]:\n//    https://example.test/guide/installation for Linux.\n//\n// [guide]: https://example.test/start\nconst foo = true;\n',
				output: '// 1. Read the [guide].\n//\n//     [guide]:\n//    https://example.test/guide/installation for Linux.\n//\n// [guide]: https://example.test/start\nconst foo = true;\n',
				printWidth: 40,
				subject:
					'preserves the destination of a reference link inside a list',
			},
			{
				input: '// [guide]: https://example.test/start\n// "The complete installation guide" explains every setting.\nconst foo = true;\n',
				output: '// [guide]: https://example.test/start\n// "The complete installation guide" explains every setting.\nconst foo = true;\n',
				printWidth: 40,
				subject: 'keeps quoted prose out of a link definition',
			},
			{
				input: '// 10. See [guide].\n//\n//     [guide]: https://example.test/start\n//     "The complete installation guide" explains every setting.\nconst foo = true;\n',
				output: '// 10. See [guide].\n//\n//     [guide]: https://example.test/start\n//     "The complete installation guide" explains every setting.\nconst foo = true;\n',
				printWidth: 40,
				subject:
					'keeps quoted prose out of an indented link definition',
			},
			{
				input: '// #region Setup\n// Configure the project first.\n//\n//\n// 1. Install the package.\n// #region Example\n//     - Check the license.\n//\n//\n// Done.\nconst foo = true;\n',
				output: '// #region Setup\n//\n// Configure the project first.\n//\n// 1. Install the package.\n// #region Example\n//     - Check the license.\n//\n// Done.\nconst foo = true;\n',
				printWidth: 40,
				subject:
					'separates other directives when a list needs its original spacing',
			},
			{
				input: '// {% if enabled\n//\n// and ready %} `long identifier for the service`\n// {% endif %}\n//\n// The settings below apply to every supported environment.\nconst ok = true;\n',
				output: '// {% if enabled\n//\n// and ready %} `long identifier for the service`\n// {% endif %}\n//\n// The settings below apply to every\n// supported environment.\nconst ok = true;\n',
				printWidth: 40,
				subject:
					'wraps prose without creating a block across a blank line',
			},
			{
				input: '// 1. Install the package.\n// #region Example\n//     - Check that the installer can access your local configuration file.\n//     - Check that the license file is up to date.\n//\n// The settings below apply to every supported environment.\nconst ok = true;\n',
				output: '// 1. Install the package.\n// #region Example\n//     - Check that the installer can\n//       access your local configuration\n//       file.\n//     - Check that the license file is\n//       up to date.\n//\n// The settings below apply to every\n// supported environment.\nconst ok = true;\n',
				printWidth: 40,
				subject:
					'wraps a nested list after a directive without ending the outer list',
			},
			{
				input: '// 1. Install the package.\n// #region Example\n//     ```sh\n//     echo ok\n//     ```\n//\n// The settings below apply to every supported environment.\nconst ok = true;\n',
				output: '// 1. Install the package.\n// #region Example\n//     ```sh\n//     echo ok\n//     ```\n//\n// The settings below apply to every\n// supported environment.\nconst ok = true;\n',
				printWidth: 40,
				subject:
					'keeps a fenced example inside a list after a directive',
			},
			{
				input: '// - Install the package.\n// #region Example\n//   ```sh\n//   echo ok\n//\n// The settings below apply to every supported environment.\nconst ok = true;\n',
				output: '// - Install the package.\n// #region Example\n//   ```sh\n//   echo ok\n//\n// The settings below apply to every\n// supported environment.\nconst ok = true;\n',
				printWidth: 40,
				subject:
					'wraps prose after a fence that ends with its list item',
			},
		])('$subject', async (example) => {
			const { input, output, printWidth, unwrapped = input } = example;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth,
				tabWidth: example.tabWidth,
			};
			const reference = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(unwrapped);
			await expect(format(input, options)).resolves.toBe(output);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, reference)).resolves.toBe(output);
			await expect(format(output, reference)).resolves.toBe(output);
		});

		test('joins a code span on the second pass after reflow removes a tab', async () => {
			const input =
				'/**\n * - Set the cache size in the project\n *\tsettings before you deploy.\n * - Run `npm run\n *   build` to check the result.\n */\nfunction load() {}\n';
			const first =
				'/**\n * - Set the cache size in the project\n *   settings before you deploy.\n * - Run `npm run\n *   build` to check the result.\n */\nfunction load() {}\n';
			const second =
				'/**\n * - Set the cache size in the project\n *   settings before you deploy.\n * - Run `npm run build` to check the\n *   result.\n */\nfunction load() {}\n';

			for (const name of [parser, BUILT_IN_PARSER_NAMES[parser]]) {
				const options = {
					parser: name,
					plugins: [pluginTypeScript],
					printWidth: 40,
					tabWidth: 4,
				};

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(input);
				await expect(format(input, options)).resolves.toBe(first);
				await expect(format(first, options)).resolves.toBe(second);
				await expect(format(second, options)).resolves.toBe(second);
			}
		});

		test('keeps inline tags intact when a pipe could start a table', async () => {
			const input = `/**
 * See {@link Foo | the full guide}
 * ---|---
 * foo   bar
 *
 * @param x -
 *   use {@link Foo | the   full guide} with   care.
 * @returns foo\\
 * bar
 */
function foo(x) {}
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

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`/**
 * See
 * {@link Foo | the full guide}
 * ---|--- foo bar
 *
 * @param x - use
 *   {@link Foo | the   full guide}
 *   with care.
 *
 * @returns foo\\
 * bar
 */
function foo(x) {}
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('wraps list paragraphs after checkboxes and padded markers', async () => {
			const input = `/**
 * - [ ]
 *   first second third fourth
 * - [x] pack one two three
 * -    padded foo bar baz qux
 * -     code    here
 * -\tfoo gitleaks:allow
 *   bar   baz
 * -\tfoo gitleaks:allow
 *     bar   baz
 */
foo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 22,
			};
			const referenceOptions = {
				...options,
				parser: BUILT_IN_PARSER_NAMES[parser],
			};

			const output = await format(input, options);

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`/**
 * - [ ]
 *   first second
 *   third fourth
 * - [x] pack one two
 *   three
 * -    padded foo bar
 *      baz qux
 * -     code    here
 * -\tfoo gitleaks:allow
 *   bar   baz
 * -\tfoo gitleaks:allow
 *     bar baz
 */
foo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('wraps JSDoc prose around inline markup containing pipes', async () => {
			const input = `/**
 * foo bar baz qux \`\`quux \`corge\` | grault\`\` garply waldo fred plugh
 */
foo();

/**
 * foo bar baz qux \`\`quux \`corge\` grault\`\` | garply waldo fred plugh
 */
bar();

/**
 * | foo | bar |
 * | --- | --- |
 * | baz | qux |
 */
baz();

/**
 * foo bar baz qux {@link foo | corge} grault garply waldo fred
 */
qux();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 25,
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
			expect(output).toBe(`/**
 * foo bar baz qux
 * \`\`quux \`corge\` | grault\`\`
 * garply waldo fred
 * plugh
 */
foo();

/**
 * foo bar baz qux
 * \`\`quux \`corge\` grault\`\`
 * | garply waldo fred
 * plugh
 */
bar();

/**
 * | foo | bar |
 * | --- | --- |
 * | baz | qux |
 */
baz();

/**
 * foo bar baz qux
 * {@link foo | corge}
 * grault garply waldo
 * fred
 */
qux();
`);
			expect(output).toBe(referenceOutput);

			const secondPass = format(output, options);

			await expect(secondPass).resolves.toBe(output);
			await expect(secondPass).resolves.toBe(
				await format(referenceOutput, referenceOptions)
			);
		});

		test('keeps code spans on one line when backslashes precede backticks', async () => {
			const input = `// foo \\\` bar \`baz qux quux corge\` grault garply waldo fred
foo();

// foo \\\\\`\`bar baz \`qux\` quux corge\\\`\` grault garply waldo fred
bar();

// foo \`\`\` \\\\\\\`\`bar baz \\\`\`qux quux corge\` grault garply waldo fred
baz();

// foo bar baz qux quux corge grault garply waldo fred
qux();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 28,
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
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`// foo \\\` bar
// \`baz qux quux corge\`
// grault garply waldo fred
foo();

// foo
// \\\\\`\`bar baz \`qux\` quux corge\\\`\`
// grault garply waldo fred
bar();

// foo \`\`\`
// \\\\\\\`\`bar baz \\\`\`qux quux corge\`
// grault garply waldo fred
baz();

// foo bar baz qux quux
// corge grault garply waldo
// fred
qux();
`);
			expect(output).toBe(referenceOutput);

			const secondPass = format(output, options);

			await expect(secondPass).resolves.toBe(output);
			await expect(secondPass).resolves.toBe(
				await format(referenceOutput, referenceOptions)
			);
		});

		test('wraps JSDoc prose with pipes and escaped backticks', async () => {
			const input = `/**
 * \\\` foo | bar \`baz\` qux quux corge grault garply
 */
foo();

/**
 * foo \\\`\`bar baz | qux quux corge\\\` grault garply waldo fred
 */
bar();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 28,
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
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`/**
 * \\\` foo | bar \`baz\` qux
 * quux corge grault garply
 */
foo();

/**
 * foo
 * \\\`\`bar baz | qux quux corge\\\`
 * grault garply waldo fred
 */
bar();
`);
			expect(output).toBe(referenceOutput);

			const secondPass = format(output, options);

			await expect(secondPass).resolves.toBe(output);
			await expect(secondPass).resolves.toBe(
				await format(referenceOutput, referenceOptions)
			);
		});

		test('joins multi-line code spans beside pipes in JSDoc prose', async () => {
			const input = `/**
 * foo \\\`\`bar  baz\`\`
 * qux\` | quux
 * Ordinary words still wrap across comment lines
 */
foo();

/**
 * foo | \`bar
 * baz  qux\` quux
 * Ordinary words still wrap across comment lines
 */
bar();

/**
 * foo \`bar\` | baz
 * qux \`quux  corge
 * grault\` garply waldo fred
 * Ordinary words still wrap across comment lines
 */
baz();

/**
 * @remarks foo | \`bar
 *     baz  qux\` quux
 *
 *     Ordinary words following the example should wrap to the configured width.
 * @returns Ordinary words still wrap across comment lines
 */
qux();

/**
 * @remarks
 * Use \`foo  bar
 * baz\` | qux
 *
 * Ordinary words following the example should wrap to the configured width.
 */
quux();

/**
 * @remarks foo
 *
 *     Ordinary words preceding the example should wrap to the configured width.
 *
 *     Use \`foo  bar
 *     baz\` | qux
 */
corge();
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
			expect(output).toBe(`/**
 * foo \\\`\`bar  baz\`\` qux\` | quux
 * Ordinary words still wrap
 * across comment lines
 */
foo();

/**
 * foo | \`bar baz  qux\` quux
 * Ordinary words still wrap
 * across comment lines
 */
bar();

/**
 * foo \`bar\` | baz qux
 * \`quux  corge grault\` garply
 * waldo fred Ordinary words
 * still wrap across comment
 * lines
 */
baz();

/**
 * @remarks foo | \`bar baz  qux\`
 *   quux
 *
 *     Ordinary words following the example should wrap to the configured width.
 *
 * @returns Ordinary words still
 *   wrap across comment lines
 */
qux();

/**
 * @remarks
 * Use \`foo  bar
 * baz\` | qux
 *
 * Ordinary words following the example should wrap to the configured width.
 */
quux();

/**
 * @remarks foo
 *
 *     Ordinary words preceding the example should wrap to the configured width.
 *
 *     Use \`foo  bar
 *     baz\` | qux
 */
corge();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps adjacent code spans intact when prose contains a pipe', async () => {
			const input = `/**
 * foo \`bar  baz
 * qux\` quux \`corge
 * grault\` | garply
 * Ordinary words still wrap across comment lines.
 */
foo();

/**
 * @remarks
 * foo | \`bar
 * baz\` qux \`quux
 * corge  grault\` garply
 *
 * Ordinary words still wrap across comment lines.
 */
bar();

/**
 * @remarks foo \`bar  baz
 *     qux\` | quux
 *
 *     Ordinary words still wrap across comment lines.
 */
baz();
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
			expect(output).toBe(`/**
 * foo \`bar  baz qux\` quux
 * \`corge grault\` | garply
 * Ordinary words still wrap
 * across comment lines.
 */
foo();

/**
 * @remarks
 * foo | \`bar
 * baz\` qux \`quux
 * corge  grault\` garply
 *
 * Ordinary words still wrap across comment lines.
 */
bar();

/**
 * @remarks foo \`bar  baz qux\` |
 *   quux
 *
 *     Ordinary words still wrap across comment lines.
 */
baz();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps the first blank line inside a JSDoc tag fence', async () => {
			const input = `/**
 * @returns \`\`\`ts
 *
 * foo();
 */
export const foo = 1;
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
			expect(output).toBe(`/**
 * @returns \`\`\`ts
 *
 * foo();
 */
export const foo = 1;
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('wraps JSDoc tag text and separate list items near code spans and pipes', async () => {
			const input = `/**
 * @param {string | number} foo Pass a value such as \`bar
 *     baz\` to the function and it will return the normalized value.
 */
function baz(foo) {}

/**
 * - foo bar baz qux quux corge grault garply waldo \`fred
 * - plugh\` | xyzzy
 * - Use \`foo  bar
 *   baz\` | qux
 * - Ordinary prose can still wrap in its own list item.
 */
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
			await expect(
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`/**
 * @param {string | number} foo Pass a
 *   value such as \`bar baz\` to the
 *   function and it will return the
 *   normalized value.
 */
function baz(foo) {}

/**
 * - foo bar baz qux quux corge grault
 *   garply waldo \`fred
 * - plugh\` | xyzzy
 * - Use \`foo  bar baz\` | qux
 * - Ordinary prose can still wrap in
 *   its own list item.
 */
qux();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('keeps JSDoc tag lists separate from heading text beside preserved code spans', async () => {
			const input = `/**
 * @returns some ordinary words here
 * 1. a genuinely longer list item
 * foo \`a  b
 * foo | bar\`
 */
foo();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 25,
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
			expect(output).toBe(`/**
 * @returns some ordinary
 *   words here
 * 1. a genuinely longer list item
 * foo \`a  b
 * foo | bar\`
 */
foo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves code spans across JSDoc tag quote continuations', async () => {
			const input = `/**
 * @returns hi
 *     > quote \`span
 *     foo    bar\`
 */
function foo(foo) {}

/**
 * @returns some ordinary words here
 *     > outer
 *     > >inner \`span
 *     foo    bar\`
 *
 *     Ordinary prose still wraps here.
 */
function bar(bar) {}
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 25,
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
			expect(output).toBe(`/**
 * @returns hi
 *     > quote \`span
 *     foo    bar\`
 */
function foo(foo) {}

/**
 * @returns some ordinary
 *   words here
 *     > outer
 *     > >inner \`span
 *     foo    bar\`
 *
 *     Ordinary prose still wraps here.
 */
function bar(bar) {}
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('reflows JSDoc without breaking paragraphs at list and quote markers', async () => {
			const input = `/**
 * foo \`bar  baz
 * 2. qux\` quux
 * corge grault garply waldo fred
 */
foo();

/**
 * foo \`bar  baz
 * 10) qux\` quux
 *
 * foo \`bar  baz
 * 1234567890. qux\` quux
 */
bar();

/**
 * foo \`bar  baz
 * +
 * qux\` quux
 *
 * foo \`bar  baz
 * 1.
 * qux\` quux
 *
 * foo bar
 * *
 * baz qux
 *
 * foo | \`bar
 * 2. baz\` qux
 */
baz();

/**
 * foo bar
 * 01) baz
 * 2) qux quux corge grault garply waldo
 * 3)
 *
 * 4. fred
 *
 * +
 * plugh
 */
qux();

/**
 * foo bar
 * -
 * baz qux
 */
quux();

/**
 * > foo \`bar
 * baz  qux\` quux
 *
 * > > foo \`bar
 * > baz
 * qux  quux\` corge
 *
 * foo \`bar  baz
 * > qux\` quux
 *
 * > foo \`bar
 *
 * baz  qux\` quux
 *
 * > foo
 * baz  \`qux
 * > > quux\` corge
 *
 * > foo
 * bar
 * 2. baz qux quux corge grault garply waldo
 *
 * >
 * foo \`bar  baz
 * 2. qux\` quux
 */
corge();

/**
 * foo \`bar  baz
 * 2. ~~~ qux\` quux
 * @remarks foo bar baz qux quux corge grault garply
 */
grault();

/**
 * - ~~~
 *   foo  bar
 *   ~~~
 *
 * foo bar baz qux quux corge grault garply
 */
garply();
`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 36,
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
			expect(output).toBe(`/**
 * foo \`bar  baz 2. qux\` quux corge
 * grault garply waldo fred
 */
foo();

/**
 * foo \`bar  baz 10) qux\` quux
 *
 * foo \`bar  baz 1234567890. qux\`
 * quux
 */
bar();

/**
 * foo \`bar  baz + qux\` quux
 *
 * foo \`bar  baz 1. qux\` quux
 *
 * foo bar * baz qux
 *
 * foo | \`bar 2. baz\` qux
 */
baz();

/**
 * foo bar 01) baz 2) qux quux corge
 * grault garply waldo 3)
 *
 * 4. fred
 *
 * +
 * plugh
 */
qux();

/**
 * foo bar
 * -
 * baz qux
 */
quux();

/**
 * > foo \`bar
 * baz  qux\` quux
 *
 * > > foo \`bar
 * > baz
 * qux  quux\` corge
 *
 * foo \`bar baz
 * > qux\` quux
 *
 * > foo \`bar
 *
 * baz qux\` quux
 *
 * > foo
 * baz  \`qux
 * > > quux\` corge
 *
 * > foo
 * bar
 * 2. baz qux quux corge grault
 *    garply waldo
 *
 * >
 * foo \`bar  baz 2. qux\` quux
 */
corge();

/**
 * foo \`bar  baz 2. ~~~ qux\` quux
 *
 * @remarks foo bar baz qux quux
 *   corge grault garply
 */
grault();

/**
 * - ~~~
 *   foo  bar
 *   ~~~
 *
 * foo bar baz qux quux corge grault
 * garply
 */
garply();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves multi-line code spans across JSDoc indents outside list continuations', async () => {
			const input = `/**
 * Ordinary words still wrap across comment lines.
 *
 * foo \`bar  baz
 *     qux\` quux
 *
 * Ordinary words still wrap across comment lines.
 */
foo();

/**
 * - foo \`bar  baz
 *   qux\` quux corge grault garply waldo
 */
bar();

/**
 * @remarks foo
 *
 *     foo \`bar  baz
 *       qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
baz();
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
			expect(output).toBe(`/**
 * Ordinary words still wrap
 * across comment lines.
 *
 * foo \`bar  baz
 *     qux\` quux
 *
 * Ordinary words still wrap
 * across comment lines.
 */
foo();

/**
 * - foo \`bar  baz qux\` quux
 *   corge grault garply waldo
 */
bar();

/**
 * @remarks foo
 *
 *     foo \`bar  baz
 *       qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
baz();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves JSDoc code spans across CSpell settings and suppressed lines', async () => {
			const input = `/**
 * - foo \`bar  baz
 *   qux\` quux cspell:disable-line
 *   Ordinary words still wrap across comment lines.
 */
foo();

/**
 * cspell:disable-next-line
 * foo \`bar
 * baz  qux\` quux
 */
bar();

/** foo \`bar cspell:ignoreRegExp /foo  bar/
 * baz  qux\` quux
 */
baz();

/**
 * foo \`bar  baz
 * cspell:disable-next-line
 * qux\` quux */
qux();

/**
 * @remarks foo \`bar  baz
 *     qux\` quux cspell:disable-line
 *
 *     Ordinary words still wrap across comment lines.
 */
quux();

// cspell:disable-next-line
/** @remarks foo \`bar
 *     baz  qux\` quux
 */
corge();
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
			expect(output).toBe(`/**
 * - foo \`bar  baz
 *   qux\` quux cspell:disable-line
 *   Ordinary words still wrap across comment lines.
 */
foo();

/**
 * cspell:disable-next-line
 * foo \`bar
 * baz  qux\` quux
 */
bar();

/** foo \`bar cspell:ignoreRegExp /foo  bar/
 * baz  qux\` quux
 */
baz();

/**
 * foo \`bar  baz
 * cspell:disable-next-line
 * qux\` quux */
qux();

/**
 * @remarks foo \`bar  baz
 *     qux\` quux cspell:disable-line
 *
 *     Ordinary words still wrap across comment lines.
 */
quux();

// cspell:disable-next-line
/** @remarks foo \`bar
 *     baz  qux\` quux
 */
corge();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves JSDoc code spans across TruffleHog suppression lines', async () => {
			const input = `/**
 * Ordinary words still wrap across comment lines.
 *
 * foo \`bar  baz
 * qux\` trufflehog:ignore
 */
foo();

/** foo \`bar trufflehog:ignore
 * baz  qux\` quux
 *
 * Ordinary words still wrap across comment lines.
 */
bar();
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
			expect(output).toBe(`/**
 * Ordinary words still wrap
 * across comment lines.
 *
 * foo \`bar  baz
 * qux\` trufflehog:ignore
 */
foo();

/** foo \`bar trufflehog:ignore
 * baz  qux\` quux
 *
 * Ordinary words still wrap across comment lines.
 */
bar();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves JSDoc code spans across Codespell markers and covered lines', async () => {
			const input = `/**
 * foo \`bar  baz
 * qux\` # codespell:ignore-next-line wrod
 * wrod
 *
 * Ordinary words still wrap across comment lines.
 */
foo();

/**
 * codespell:ignore-next-line wrod
 * foo \`bar wrod
 * baz  qux\` quux
 */
bar();

/**
 * foo \`bar  baz
 * quux # codespell:ignore-next-line wrod
 * qux\` wrod */
baz();

// codespell:ignore-next-line wrod
/** @remarks foo \`bar wrod
 *     baz  qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
qux();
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
			expect(output).toBe(`/**
 * foo \`bar  baz
 * qux\` # codespell:ignore-next-line wrod
 * wrod
 *
 * Ordinary words still wrap
 * across comment lines.
 */
foo();

/**
 * codespell:ignore-next-line wrod
 * foo \`bar wrod
 * baz  qux\` quux
 */
bar();

/**
 * foo \`bar  baz
 * quux # codespell:ignore-next-line wrod
 * qux\` wrod */
baz();

// codespell:ignore-next-line wrod
/** @remarks foo \`bar wrod
 *     baz  qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
qux();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves JSDoc code spans where joining lines would create a CSpell directive', async () => {
			const input = `/**
 * foo \`bar  baz cspell:
 * words qux\` quux
 *
 * Ordinary words still wrap across comment lines.
 */
foo();

/**
 * @remarks foo
 *
 *     foo \`bar  baz cspell:
 *     words qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
bar();

/**
 * @remarks foo \`bar  baz cspell:
 *     words qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
baz();

/**
 * - foo \`bar  baz cspell:
 *   words qux\` quux
 * - Ordinary words still wrap across comment lines.
 */
qux();

/*
 * foo \`bar  baz
 * qux\` | quux
 *
 * foo \`bar  baz
 * qux\` quux corge grault garply waldo
 */
quux();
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
			expect(output).toBe(`/**
 * foo \`bar  baz cspell:
 * words qux\` quux
 *
 * Ordinary words still wrap
 * across comment lines.
 */
foo();

/**
 * @remarks foo
 *
 *     foo \`bar  baz cspell:
 *     words qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
bar();

/**
 * @remarks foo \`bar  baz cspell:
 *     words qux\` quux
 *
 *     Ordinary words still wrap across comment lines.
 */
baz();

/**
 * - foo \`bar  baz cspell:
 *   words qux\` quux
 * - Ordinary words still wrap
 *   across comment lines.
 */
qux();

/*
 * foo \`bar  baz qux\` | quux
 *
 * foo \`bar  baz qux\` quux corge
 * grault garply waldo
 */
quux();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test('reflows JSDoc list prose below protected lines', async () => {
		const input = `/**
 * 1.  foo   bar gitleaks:allow
 *     baz   qux quux corge grault garply waldo fred plugh xyzzy
 * - foo bar
 *   baz gitleaks:allow
 *   qux   quux corge grault garply waldo fred plugh xyzzy thud
 *   foo bar
 * - baz   qux
 */
foo();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 40 };

		const output = await format(input, options);

		expect(output).toBe(`/**
 * 1.  foo   bar gitleaks:allow
 *     baz qux quux corge grault garply
 *     waldo fred plugh xyzzy
 * - foo bar
 *   baz gitleaks:allow
 *   qux quux corge grault garply waldo
 *   fred plugh xyzzy thud foo bar
 * - baz qux
 */
foo();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	test('reflows line comment list prose below protected lines', async () => {
		const input = `// 1. foo   bar gitleaks:allow
//    baz   qux quux corge grault garply waldo fred plugh xyzzy
//    - thud gitleaks:allow
//      foo   bar baz qux quux corge grault garply waldo
// - fred
//   plugh   xyzzy gitleaks:allow
//   thud   foo bar baz qux quux corge grault garply waldo
foo();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 40 };

		const output = await format(input, options);

		expect(output).toBe(`// 1. foo   bar gitleaks:allow
//    baz qux quux corge grault garply
//    waldo fred plugh xyzzy
//    - thud gitleaks:allow
//      foo bar baz qux quux corge
//      grault garply waldo
// - fred
//   plugh   xyzzy gitleaks:allow
//   thud foo bar baz qux quux corge
//   grault garply waldo
foo();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('wraps comments once Prettier moves them into the function body', async () => {
			const input = `function foo(bar)
// Comment 1
{
// Comment 2
return bar;
}

function bar(foo)
// eslint-disable-next-line no-console
{
console.log(foo);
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

			const first = `function foo(bar) {
  // Comment 1
  // Comment 2
  return bar;
}

function bar(foo) {
  // eslint-disable-next-line no-console
  console.log(foo);
}
`;
			const second = `function foo(bar) {
  // Comment 1 Comment 2
  return bar;
}

function bar(foo) {
  /* eslint-disable-next-line no-console */
  console.log(foo);
}
`;

			for (const settings of [options, referenceOptions]) {
				await expect(
					format(input, { ...settings, tsCommentWrap: 'none' })
				).resolves.toBe(first);
				await expect(format(input, settings)).resolves.toBe(first);
				await expect(format(first, settings)).resolves.toBe(second);
				await expect(format(second, settings)).resolves.toBe(second);
			}
		});

		test('wraps line prose without creating blockquotes or headings', async () => {
			const markup = `// ## Actual heading
// > Actual quote
baz();
`;
			const input = `// When a value is strictly > 0 it stays positive and continues cleanly across lines here
foo();

// When a heading marker is ## foo it stays inline and continues cleanly across lines here
bar();

${markup}`;
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 27,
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
			expect(output).toBe(`// When a value is
// strictly > 0 it stays
// positive and continues
// cleanly across lines
// here
foo();

// When a heading marker
// is ## foo it stays
// inline and continues
// cleanly across lines
// here
bar();

${markup}`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test('joins lines with trailing spaces in starred non-doc comments', async () => {
		const plain = `/*
 * First line${'  '}
 * Second line
 */
foo();

/*
 * - First line${'  '}
 *   Second line
 */
bar();

`;
		const doc = `/**
 * First line${'  '}
 * Second line
 */
baz();
`;
		const input = plain + doc;
		const options = { parser, plugins: [pluginTypeScript] };
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};
		const expectedWithoutWrapping = plain.replaceAll('  \n', '\n') + doc;

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expectedWithoutWrapping);
		await expect(
			format(input, { ...referenceOptions, tsCommentWrap: 'none' })
		).resolves.toBe(expectedWithoutWrapping);
		expect(output).toBe(`/*
 * First line Second line
 */
foo();

/*
 * - First line Second line
 */
bar();

${doc}`);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test('preserves Markdown blocks and hard breaks in JSDoc', async () => {
			const preserved = `/**
 * See [foo] and [bar].
 *
 * [foo]: /foo
 * [bar]: /bar
 *
 * Example:
 * <pre>
 * foo();
 *
 * bar();
 * </pre>
 *
 * Usage: run the command\\
 * Output: the result${'  '}
 * The following code uses both results.
 *
 * - ## Configuration options for the parser module
 *
 * - > {@link https://example.com/some/really/long/path}
 *
 * - - \`someVeryLongIdentifierName.withProperty\`
 *
 * -     const foo = 1;
 *       const bar = 2;
 *
 * \`\`\`md
 *     \`\`\`
 * line one inside the fence
 * line two inside the fence
 * \`\`\`
 *
 *     \`\`\`
 * \`\`\`md
 * foo();
 * bar();
 * \`\`\`
 *
 * \`\`\` marks a fence, not \`code\` here at all
 *
 * Render the settings within <section> elements with **bold** text.
 *
 * Some prose gitleaks:allow
 * -- https://example.com/a/long/path/here
 *
`;
			const input = `${preserved} * Ordinary prose wraps below those Markdown examples.
 */
foo();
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
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`${preserved.replace(
				' * The following code uses both results.',
				' * The following code uses\n * both results.'
			)} * Ordinary prose wraps below
 * those Markdown examples.
 */
foo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves CommonMark HTML block boundaries while reflowing inline HTML', async () => {
			const preserved = `/**
 * Example:
 * <pre>foo    bar</pre>
 *
 * <!-- begin
 * the first line
 * the next line
 * end -->
 *
 * <Widget id="foo">
 * foo();
 * bar();
 * </Widget>
 *
 * Preface.
 * <?markdown
 * keep this processing instruction
 * ?>
 *
 * Preface.
 * <!DECLARATION
 * example content
 * >
 *
 * Preface.
 * <![CDATA[
 *   one
 *   two
 * ]]>
 *
`;
			const suffix = ` *
 * Preface.
 * <!-- note
 * the first line
 * the next line
 */
foo();
`;
			const input = `${preserved} * The inline element
 * <Widget>
 * is part of this paragraph.
${suffix}`;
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
			expect(output)
				.toBe(`${preserved} * The inline element <Widget> is part of
 * this paragraph.
${suffix}`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves raw HTML in a JSDoc tag while wrapping its prose', async () => {
			const input = `/**
 * @returns Example:
 * <pre>
 * foo();
 *
 * bar();
 * </pre>
 * Some ordinary words wrap here.
 */
function foo() {}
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
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`/**
 * @returns Example:
 * <pre>
 * foo();
 *
 * bar();
 * </pre>
 * Some ordinary words wrap here.
 */
function foo() {}
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});

		test('preserves Markdown blocks in line comments', async () => {
			const preserved = `// See [foo] and [bar].
//
// [foo]: /foo
// [bar]: /bar
//
// | Code | Meaning |
// |------|---------|
// | 1 | Usage error |
// | 2 | Network error |
//
// Code | Meaning
// :--- | ---:
// 3 | Timeout
//
// Example:
// <pre>
// foo();
// bar();
// </pre>
//
// Usage: run the command\\
// Output: the result
//
// - ## Configuration options for the parser module
//
// \`\`\`md
//     \`\`\`
// foo();
// bar();
// \`\`\`
//
`;
			const input = `${preserved}// Plain prose below the snippets still wraps here.
foo();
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
				format(input, { ...referenceOptions, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			expect(output).toBe(`${preserved}// Plain prose below the
// snippets still wraps here.
foo();
`);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, referenceOptions)).resolves.toBe(output);
			await expect(format(output, referenceOptions)).resolves.toBe(
				output
			);
		});
	}

	test('reflows prose without creating Markdown thematic breaks', async () => {
		const input = `/**
 * foo bar corge _ _ _ continuation
 *
 * qux quux baz _ _ _ then grault
 *
 * _ _ _
 *
 * garply   waldo
 */
foo();
`;
		const options = { parser, plugins: [pluginTypeScript], printWidth: 16 };

		const output = await format(input, options);

		expect(output).toBe(`/**
 * foo bar corge _ _ _ continuation
 *
 * qux quux baz _ _ _ then grault
 *
 * _ _ _
 *
 * garply waldo
 */
foo();
`);
		await expect(format(output, options)).resolves.toBe(output);
	});
});

test('keeps a comment beside the closing tag when JSX text wraps', async () => {
	const options = {
		parser: 'oxc',
		plugins: [pluginTypeScript],
		printWidth: 41,
	};

	const output = await format(
		'const foo = [\n  <div>\n    bar baz qux quux corge grault garply waldo fred\n  </div>, // plugh xyzzy thud foo bar baz qux quux\n];\n',
		options
	);

	expect(output).toBe(
		'const foo = [\n  <div>\n    bar baz qux quux corge grault garply\n    waldo fred\n  </div>, // plugh xyzzy thud foo bar baz qux quux\n];\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('keeps a comment beside the closing tag when a directive precedes the JSX', async () => {
	const options = {
		parser: 'oxc',
		plugins: [pluginTypeScript],
		printWidth: 41,
	};

	const output = await format(
		'const foo = [\n  // bar\n  // eslint-disable-next-line\n  <div>\n    baz qux quux corge grault garply waldo\n  </div>, // fred\n];\n',
		options
	);
	const outputBelowSuppression = await format(
		'const foo = [\n  /* @ts-expect-error */\n\n  // eslint-disable-next-line\n  <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n',
		options
	);
	const outputAboveDirective = await format(
		'const foo = [\n  // eslint-disable-next-line\n  <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n',
		options
	);

	expect(output).toBe(
		'const foo = [\n  // bar\n  /* eslint-disable-next-line */\n  <div>\n    baz qux quux corge grault garply\n    waldo\n  </div>, // fred\n];\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
	expect(outputBelowSuppression).toBe(
		'const foo = [\n  /* @ts-expect-error */\n\n  // eslint-disable-next-line\n  <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n'
	);
	await expect(format(outputBelowSuppression, options)).resolves.toBe(
		outputBelowSuppression
	);
	expect(outputAboveDirective).toBe(
		'const foo = [\n  /* eslint-disable-next-line */\n  <div>\n    bar baz qux quux corge grault garply\n  </div>, // waldo\n];\n'
	);
	await expect(format(outputAboveDirective, options)).resolves.toBe(
		outputAboveDirective
	);
});

test.each([
	{
		layout: 'call',
		input: 'foo(a,\n  b); // bar\n',
		output: '// bar\nfoo(a, b);\n',
	},
	{
		layout: 'conditional',
		input: 'const foo = bar\n  ? baz\n  : qux; // quux\n',
		output: '// quux\nconst foo = bar ? baz : qux;\n',
	},
	{
		layout: 'JSX element',
		input: 'const foo = <div>\nbar</div>; // baz\n',
		output: '// baz\nconst foo = <div>bar</div>;\n',
	},
	{
		layout: 'statement following a suppressed call',
		input: '// eslint-disable-next-line\nfoo(); console.log(bar); // baz\n',
		output: '/* eslint-disable-next-line */\nfoo();\n// baz\nconsole.log(bar);\n',
	},
])(
	'moves a comment once the $layout fits on one line',
	async ({ input, output: expectedOutput }) => {
		const options = { parser: 'oxc', plugins: [pluginTypeScript] };
		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'full-line' })
		).resolves.toBe(output);
		await expect(format(output, options)).resolves.toBe(expectedOutput);
		await expect(format(expectedOutput, options)).resolves.toBe(
			expectedOutput
		);
	}
);

test('preserves the cursor position within a comment moved above a call', async () => {
	const options = { parser: 'oxc', plugins: [pluginTypeScript] };
	const input = 'foo(a, b); // ba|r\n';
	const result = await formatWithCursor(input.replace('|', ''), {
		...options,
		cursorOffset: input.indexOf('|'),
	});

	expect(result.formatted.slice(result.cursorOffset)).toBe('r\nfoo(a, b);\n');
});

test('keeps comments that Prettier would print after code again in place', async () => {
	const options = {
		parser: 'oxc',
		plugins: [pluginTypeScript],
	};
	const input = 'const foo = bar\n  ? baz // qux\n  : quux;\n';

	await expect(format(input, options)).resolves.toBe(input);
});

test('formats comments in JSX', async () => {
	const options = {
		parser: 'oxc',
		plugins: [pluginTypeScript],
		printWidth: 20,
	};

	const output = await format(
		'<Foo\n  // bar baz qux quux corge\n  grault\n>\n  {\n    // garply waldo fred\n  }\n</Foo>;\n',
		options
	);

	expect(output).toBe(
		'<Foo\n  // bar baz qux\n  // quux corge\n  grault\n>\n  {\n    // garply waldo fred\n  }\n</Foo>;\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

describe.each(['oxc-ts', 'typescript'])('`%s` JSX detection', (parser) => {
	test('moves comments on the first pass when Prettier breaks a line before JSX', async () => {
		const input =
			'const el = render("sidebar", <Panel>Some longer text for the panel body here</Panel>); // ordinary note\nfoo(); // another note\n';
		const expected =
			'// ordinary note\nconst el = render(\n  "sidebar",\n  <Panel>Some longer text for the panel body here</Panel>,\n);\n// another note\nfoo();\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(
			'const el = render(\n  "sidebar",\n  <Panel>Some longer text for the panel body here</Panel>,\n); // ordinary note\nfoo(); // another note\n'
		);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test.each([
		{
			input: 'const el = "k" && <kbd>x/*</kbd>;\n// The formula is x */ + 1; users can change it.\nfoo();\n',
			printWidth: 34,
			syntax: 'block comment',
			wrapped:
				'const el = "k" && <kbd>x/*</kbd>;\n// The formula is x */ + 1; users\n// can change it.\nfoo();\n',
		},
		{
			input: 'const key = <kbd>`</kbd>;\n// Press the key marked `. Users can reassign it.\nfoo();\n',
			printWidth: 32,
			syntax: 'template literal',
			wrapped:
				'const key = <kbd>`</kbd>;\n// Press the key marked `. Users\n// can reassign it.\nfoo();\n',
		},
	])(
		'keeps JSX text from starting a $syntax on the next pass',
		async ({ input, printWidth, wrapped }) => {
			const options = {
				filepath: 'foo.vue',
				parser,
				plugins: [pluginTypeScript],
				printWidth,
			};
			const tsx = { ...options, filepath: 'foo.tsx' };

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(format(input, options)).resolves.toBe(input);
			await expect(
				format(input, { ...options, tsCommentWrap: 'full-line' })
			).resolves.toBe(input);
			await expect(format(input, tsx)).resolves.toBe(wrapped);
			await expect(format(wrapped, tsx)).resolves.toBe(wrapped);
		}
	);

	test('keeps a backtick after a closing tag from turning prose into code', async () => {
		const input =
			'// eslint-disable-next-line eqeqeq\nconst key = os == "mac" && <kbd>x</kbd>; // ` is the default\n// The default key for opening the developer console on a US keyboard is `. Users can change it.\nfoo();\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(format(input, options)).resolves.toBe(input);
		await expect(
			format(input, { ...options, tsCommentWrap: 'full-line' })
		).resolves.toBe(input);
	});

	test.each([
		{
			edit: 'converting a directive',
			input: 'const files = kind === "all" && (\n  <kbd>src</kbd>\n); // src/* only\n// eslint-disable no-console\nfoo();\n',
			output: 'const files = kind === "all" && <kbd>src</kbd>; // src/* only\n// eslint-disable no-console\nfoo();\n',
		},
		{
			edit: 'wrapping prose',
			input: 'render(\n  "mac",\n  <kbd>x</kbd>,\n); // ` is the default\n// Open the developer console on a US keyboard with the backtick key (`). Users can change it.\nfoo();\n',
			output: 'render("mac", <kbd>x</kbd>); // ` is the default\n// Open the developer console on a US keyboard with the backtick key (`). Users can change it.\nfoo();\n',
		},
	])(
		'skips $edit to preserve JSX after Prettier joins lines',
		async ({ input, output }) => {
			const options = {
				filepath: 'foo.vue',
				parser,
				plugins: [pluginTypeScript],
			};

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(output);
			await expect(format(input, options)).resolves.toBe(output);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('moves and wraps comments when a backtick precedes the first JSX element', async () => {
		const input =
			'// Use `render` for the label.\nconst key = <kbd>x</kbd>; // keyboard shortcut\n// This paragraph is long enough to wrap onto another line.\nfoo();\n';
		const expected =
			'// Use `render` for the label.\n//\n// keyboard shortcut\nconst key = <kbd>x</kbd>;\n// This paragraph is long enough to wrap\n// onto another line.\nfoo();\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
			printWidth: 40,
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('moves prose and converts a directive after JSX in one pass', async () => {
		const input =
			'const el = <Panel>text</Panel>;\nfoo(); // ordinary note\n// eslint-disable-next-line no-console\nconsole.log(1);\n';
		const expected =
			'const el = <Panel>text</Panel>;\n// ordinary note\nfoo();\n/* eslint-disable-next-line no-console */\nconsole.log(1);\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('preserves JSX when Prettier moves `// src/* only` past the closing tag', async () => {
		const input =
			'const files =\n  kind === "all" && // src/* only\n  <kbd>src</kbd>;\n// The build copies all of the files that match this pattern below src: */ + 1; users can change it.\nfoo();\n';
		const expected =
			'const files = kind === "all" && <kbd>src</kbd>; // src/* only\n// The build copies all of the files that match this pattern below src: */ + 1; users can change it.\nfoo();\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('preserves a type assertion when moving a comment would turn it into JSX', async () => {
		const input =
			'const value = <T>input; // string -> T\n// closes </T>\nfoo();\n';
		const options = { parser, plugins: [pluginTypeScript] };

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(format(input, options)).resolves.toBe(input);
	});

	test('preserves a type assertion when Prettier prints `<T,>` in an arrow function', async () => {
		const input =
			'const value = <T>input; // string -> T\n// closes </T>\nconst identity = <T>(x: T) => x;\n';
		const expected =
			'const value = <T>input; // string -> T\n// closes </T>\nconst identity = <T,>(x: T) => x;\n';
		const options = { parser, plugins: [pluginTypeScript] };

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test.each(['all', 'full-line'] as const)(
		'keeps braces on separate comment lines to avoid JSX in `%s` mode',
		async (tsCommentWrap) => {
			const input =
				'const value = <T>input;\n// Accepts { name\n// } as input.\n// closes </T>\nfoo();\n';
			const options = {
				parser,
				plugins: [pluginTypeScript],
				tsCommentWrap,
			};

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(input);
			await expect(format(input, options)).resolves.toBe(input);
		}
	);

	test('preserves a generic arrow function when moving a comment would enable JSX', async () => {
		const input =
			"x // ordinary note\n// close <a />\nconst wrap = <T>(value: T, open = '{') => open + value + '}';\n// It's closed by </T>\nfoo();\n";
		const expected =
			'x // ordinary note\n// close <a />\nconst wrap = <T,>(value: T, open = "{") => open + value + "}"\n// It\'s closed by </T>\nfoo()\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
			semi: false,
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test.each([
		{
			effect: 'disabling',
			input: "const tag = 'a'; // close <a />\nconst test = foo('b', <T>b</T>/g);\n",
			output: 'const tag = "a"; // close <a />\nconst test = foo("b", <T>b</T> / g);\n',
		},
		{
			effect: 'enabling',
			input: "const tag = 'a'; // close </a>\nconst test = foo('b', <T>b</T>/g);\n",
			output: 'const tag = "a"; // close </a>\nconst test = foo("b", <T>b < /T>/g);\n',
		},
	])(
		'leaves a trailing comment in place to avoid $effect JSX',
		async ({ input, output }) => {
			const options = {
				filepath: 'foo.vue',
				parser,
				plugins: [pluginTypeScript],
			};

			await expect(
				format(input, { ...options, tsCommentWrap: 'none' })
			).resolves.toBe(output);
			await expect(format(input, options)).resolves.toBe(output);
			await expect(format(output, options)).resolves.toBe(output);
		}
	);

	test('leaves a comment in place when moving it would enable JSX on a later line', async () => {
		const input =
			"x // ordinary note\n// close <a />\nconst test = foo('b', <T>b</T>/g);\n";
		const expected =
			'x // ordinary note\n// close <a />\nconst test = foo("b", <T>b < /T>/g)\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
			semi: false,
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('keeps JSX detection stable when a block expands onto separate lines', async () => {
		const input =
			"{} // ordinary note\n// close <a />\nconst test = foo('b', <T>b</T>/g);\n";
		const expected =
			'{\n} // ordinary note\n// close <a />\nconst test = foo("b", <T>b < /T>/g)\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
			semi: false,
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('moves comments that mention tags in code without JSX or type assertions', async () => {
		const input =
			'const isOpen = ref(false); // toggles <Modal />\nconst count = ref(0); // number of clicks\n';
		const expected =
			'// toggles <Modal />\nconst isOpen = ref(false);\n// number of clicks\nconst count = ref(0);\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	});

	test('wraps a comment with a closing tag in `.ts` and leaves it intact in `.vue`', async () => {
		const input =
			"// Use 'text' before the closing </a> tag.\nconst test = foo('b', <T>b</T>/g);\n";
		const expected =
			'// Use \'text\' before the closing </a> tag.\nconst test = foo(\n  "b",\n  <T>b < /T>/g,\n);\n';
		const options = {
			filepath: 'foo.vue',
			parser,
			plugins: [pluginTypeScript],
			printWidth: 25,
		};

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);

		const tsOptions = { ...options, filepath: 'foo.ts' };
		const output = await format(input, tsOptions);

		expect(output).toBe(
			'// Use \'text\' before the\n// closing </a> tag.\nconst test = foo(\n  "b",\n  <T>b < /T>/g,\n);\n'
		);
		await expect(format(output, tsOptions)).resolves.toBe(output);
	});
});

describe.each(['oxc-ts', 'typescript'])('`%s` abstract methods', (parser) => {
	const options = { parser, plugins: [pluginTypeScript], printWidth: 37 };
	const sentence = 'Remember to close the handle once the process exits.';
	const wrapped =
		'// Remember to close the handle\n  // once the process exits.';

	test.each([
		{ input: sentence, joined: sentence, final: wrapped },
		{
			input: 'Close the\n  // handle.',
			joined: 'Close the handle.',
			final: '// Close the handle.',
		},
	])(
		'preserves “$joined” as the return type comment moves past it',
		async ({ final, input, joined }) => {
			const source = `abstract class A {\n  abstract y\n  // ${input}\n  ()\n  /* sync */\n  : void;\n}\n`;
			const plain = { ...options, tsCommentWrap: 'none' as const };
			let output = await format(source, options);

			expect(output).toBe(
				`abstract class A {\n  abstract y() /* sync */\n  // ${joined}\n  : void;\n}\n`
			);

			for (let pass = 0; pass < 2; pass++) {
				const next = await format(output, options);

				expect(next).toBe(await format(output, plain));

				output = next;
			}

			const result = await format(output, options);

			expect(result).toBe(
				`abstract class A {\n  ${final}\n  abstract y /* sync */(): void;\n}\n`
			);
			await expect(format(result, options)).resolves.toBe(result);
		}
	);

	test('wraps prose when the return type has no comment', async () => {
		const input = `abstract class A {\n  abstract y\n  // ${sentence}\n  () : void;\n}\n`;
		const output = await format(input, options);

		expect(output).toBe(
			`abstract class A {\n  abstract y(): void;\n  ${wrapped}\n}\n`
		);
		await expect(format(output, options)).resolves.toBe(output);
	});
});

test.each([
	{
		context: 'independent trailing prose before a suppressed statement',
		input: 'foo(); // independent prose long enough to wrap at this width\n/* eslint-disable-line no-console */ console.log(1);\n',
		output: '// independent prose long enough to wrap\n// at this width\nfoo();\n/* eslint-disable-line no-console */ console.log(\n\t1,\n);\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'an inline link after `@see`',
		input: '/** @see [the title](https://example.test) for details. */\nfunction foo() {}\n',
		output: '/**\n * @see [the title](https://example.test) for details.\n */\nfunction foo() {}\n',
		settings: {},
	},
	{
		context: 'a line break after a URL in `@see`',
		input: '/**\n * @see https://example.com\n * Always remember to check which data the script can actually process.\n */\nfunction foo() {}\n',
		output: '/**\n * @see https://example.com\n * Always remember to check which data the script can actually process.\n */\nfunction foo() {}\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'an independent directive before a suppressed statement',
		input: 'function foo() {\n\t/* Setup */\n\t// eslint-disable no-console\n\tconsole.log(1);\n\tdebugger; // eslint-disable-line no-debugger\n}\n',
		output: 'function foo() {\n\t/* Setup */\n\t/* eslint-disable no-console */\n\tconsole.log(1);\n\tdebugger; // eslint-disable-line no-debugger\n}\n',
		settings: {},
	},
	{
		context: 'directive conversion inside a member chain',
		input: 'foo()\n// why\n// eslint-disable-line x\n.bar()\n',
		output: 'foo()\n\t// why\n\t/* eslint-disable-line x */\n\t.bar();\n',
		settings: {},
	},
	{
		context: 'a standalone tag after a list item',
		input: '/**\n * 10. An item.\n * <span>\n *     ```sh\n *     echo   foo\n *     ```\n */\nfunction foo() {}\n',
		output: '/**\n * 10. An item.\n * <span>\n *     ```sh\n *     echo   foo\n *     ```\n */\nfunction foo() {}\n',
		settings: {},
	},
	{
		context: 'a hyphenated name in `@see`',
		input: '/** @see Foo-barVeryLongIdentifierThatAlmostFillsTheLine for details. */\nfunction foo() {}\n',
		output: '/**\n * @see Foo-barVeryLongIdentifierThatAlmostFillsTheLine for details.\n */\nfunction foo() {}\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'the description of a member reference in `@see`',
		input: '/** @see AVeryLongIdentifierThatAlmostFillsTheLine#foo for details. */\nfunction foo() {}\n',
		output: '/**\n * @see AVeryLongIdentifierThatAlmostFillsTheLine#foo for details.\n */\nfunction foo() {}\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a list fence after inline HTML',
		input: '// 10. An item.\n// <span>More text</span>\n//     ```sh\n//     echo   foo\n//     ```\nfoo();\n',
		output: '// 10. An item. <span>More text</span>\n//     ```sh\n//     echo   foo\n//     ```\nfoo();\n',
		settings: {},
	},
	{
		context: 'a space before a tab in a code fence',
		input: '/**\n * ```ts\n * bar();\n *\tbaz();\n * \tqux();\n * ```\n */\nfoo();',
		output: '/**\n * ```ts\n * bar();\n *\tbaz();\n * \tqux();\n * ```\n */\nfoo();\n',
		settings: {},
	},
	{
		context: 'blank lines in indented code',
		input: '/**\n *     foo();\n *\n *\n *     bar();\n */\nfoo()',
		output: '/**\n *     foo();\n *\n *\n *     bar();\n */\nfoo();\n',
		settings: {},
	},
	{
		context: 'a code fence after a list continuation',
		input: '/**\n * 1. Run these commands from the root\n * of the repository:\n *     ```sh\n *     pnpm   install\n *     pnpm build\n *     ```\n * 2. Done.\n */\nfoo()',
		output: '/**\n * 1. Run these commands from the root of the repository:\n *     ```sh\n *     pnpm   install\n *     pnpm build\n *     ```\n * 2. Done.\n */\nfoo();\n',
		settings: {},
	},
	{
		context: 'independent prose around a suppressed function',
		input: '// eslint-disable-next-line no-console\nfunction foo() {\n\t/* Setup. */\n\tbar(); // short\n}\n\nbaz(); // independent prose long enough to wrap at this width\n',
		output: '/* eslint-disable-next-line no-console */\nfunction foo() {\n\t/* Setup. */\n\t// short\n\tbar();\n}\n\n// independent prose long enough to wrap\n// at this width\nbaz();\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'a no-break space in the comment above moved prose',
		input: 'function foo() { // Set up the\u00A0cache.\n\tbar(); // Independent note\n}\n',
		output: 'function foo() {\n\t// Set up the\u00A0cache.\n\t// Independent note\n\tbar();\n}\n',
		settings: {},
	},
	{
		context: 'a paragraph break after a comment on an opening brace',
		input: 'function foo() { // Set up the cache.\n\tbar(); // Independent note\n}\n',
		output: 'function foo() {\n\t// Set up the cache.\n\t//\n\t// Independent note\n\tbar();\n}\n',
		settings: {},
	},
	{
		context:
			'a separator containing a no-break space after a brace comment',
		input: 'if (foo) { // First.\n\t//\u00A0\n\t// Second.\n\tbar();\n}\n',
		output: 'if (foo) {\n\t// First.\n\t//\n\t// Second.\n\tbar();\n}\n',
		settings: {},
	},
	{
		context: 'a paragraph break beside a no-break space inside a line',
		input: '// First.\n//\n// Second\u00A0line.\n//\n// Third.\nfoo();',
		output: '// First.\n//\n// Second\u00A0line.\n//\n// Third.\nfoo();\n',
		settings: {},
	},
	{
		context: 'a paragraph break after a trailing no-break space',
		input: '// First.\u00A0\n//\n// Second.\nfoo();',
		output: '// First.\n//\n// Second.\nfoo();\n',
		settings: {},
	},
	{
		context: 'a paragraph break after a trailing comment',
		input: '// Ordinary prose that definitely needs to wrap because it is long.\nconst foo = 1;\nif (foo) { // First.\n//\n// Second.\nbar();\n}\n',
		output: '// Ordinary prose that definitely needs\n// to wrap because it is long.\nconst foo = 1;\nif (foo) {\n\t// First.\n\t//\n\t// Second.\n\tbar();\n}\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'the first word after a long `@see` name',
		input: '/** @see AVeryLongIdentifierThatAlmostFillsTheWholeLineOfTheCommentOnItsOwnOkay for the details. */\nfunction foo() {}\n',
		output: '/**\n * @see AVeryLongIdentifierThatAlmostFillsTheWholeLineOfTheCommentOnItsOwnOkay for the details.\n */\nfunction foo() {}\n',
		settings: {},
	},
	{
		context: 'a separator in a copyright block',
		input: '//! Copyright 2026\n//\nconst foo = 1; // trailing prose that should definitely wrap at forty columns\n',
		output: '//! Copyright 2026\n//\nconst foo = 1; // trailing prose that should definitely wrap at forty columns\n',
		settings: { printWidth: 40 },
	},
	{
		context: 'the boundary between a converted directive and moved prose',
		input: '// eslint-disable no-debugger\nconst foo = 1; // trailing\u00A0comment',
		output: '/* eslint-disable no-debugger */\n// trailing\u00A0comment\nconst foo = 1;\n',
		settings: {},
	},
	{
		context: 'the boundary between global configuration and moved prose',
		input: '// global foo\nconst bar = 1; // trailing\u00A0comment',
		output: '/* global foo */\n// trailing\u00A0comment\nconst bar = 1;\n',
		settings: {},
	},
	{
		context:
			'the boundary between a triple-slash directive and moved prose',
		input: '/// eslint-disable no-console\nconst foo = 1; // trailing\u3000comment',
		output: '/// eslint-disable no-console\n// trailing\u3000comment\nconst foo = 1;\n',
		settings: {},
	},
	{
		context: 'a directive in a nested closing tag',
		input: '<><b></b\n// @ts-ignore\n></>;',
		output: '<>\n\t<b></b>\n\t// @ts-ignore\n</>;\n',
		settings: { filepath: 'x.tsx' },
	},
	{
		context: 'a doc comment in a nested closing tag',
		input: '<><b></b\n/** x */\n></>;',
		output: '<>\n\t<b></b>\n\t/** x */\n</>;\n',
		settings: { filepath: 'x.tsx' },
	},
	{
		context: 'line breaks around an encoded JSX line feed',
		input: '<a b="&#10;" c={console.log(1)} />; // oxlint-disable-line no-console',
		output: '<a\n\tb="&#10;"\n\tc={console.log(1)}\n/>; // oxlint-disable-line no-console\n',
		settings: { filepath: 'x.tsx' },
	},
])(
	'preserves $context',
	async ({ input, output: expectedOutput, settings }) => {
		for (const [, parser] of PARSERS) {
			const options = {
				parser,
				plugins: [pluginTypeScript],
				printWidth: 80,
				tabWidth: 4,
				useTabs: true,
				...settings,
			};
			const output = await format(input, options);

			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
		}
	}
);

test('wraps independent prose after ambiguous JSX with no semicolon', async () => {
	const input =
		'x=("a"&&<i>/</i>); // note\nfoo()\nconst s = "</b>" // independent prose long enough to wrap at this width\nbar()\n';

	for (const parser of ['typescript', 'oxc-ts']) {
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 40,
			semi: false,
			tabWidth: 4,
			useTabs: true,
		};
		const output = await format(input, options);

		expect(output).toBe(
			'x = "a" && <i>/</i> // note\nfoo()\n// independent prose long enough to wrap\n// at this width\nconst s = "</b>"\nbar()\n'
		);

		const next = await format(output, options);

		await expect(
			format(output, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(next);
		await expect(format(next, options)).resolves.toBe(output);
	}
});
