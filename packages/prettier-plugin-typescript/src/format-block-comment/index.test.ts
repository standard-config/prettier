import { doc } from 'prettier';
import { expect, test } from 'vite-plus/test';
import { printBlockComments } from '../print-comments/index.ts';
import formatBlockComments from './index.ts';

function formatComment(
	input: string,
	{ indentation = '', printWidth = 80 } = {}
): string | undefined {
	const blocks = formatBlockComments(input, { tabWidth: 4 });

	if (!blocks) {
		return undefined;
	}
	return doc.printer.printDocToString(printBlockComments(blocks), {
		printWidth: printWidth - indentation.replaceAll('\t', '    ').length,
		tabWidth: 4,
		useTabs: false,
	}).formatted;
}

test('reflows doc comment descriptions', () => {
	expect(
		formatComment('/**\n * foo bar\n * baz qux quux corge\n */', {
			printWidth: 17,
		})
	).toBe('/**\n * foo bar baz\n * qux quux corge\n */');
	expect(formatComment('/**\n * foo\n * bar\n *\n *\n * baz\n */')).toBe(
		'/**\n * foo bar\n *\n * baz\n */'
	);
});

test('keeps descriptions that start below a tag on their own lines', () => {
	const inputWithCode =
		'/**\n * @param {string} foo\n *         deeply indented code block\n */';
	const inputWithProse =
		'/**\n * @returns {string}\n *   A description that starts below the tag.\n */';
	const options = { printWidth: 24 };

	expect(formatComment(inputWithCode, options)).toBe(inputWithCode);
	expect(formatComment(inputWithProse, options)).toBe(inputWithProse);
});

test('keeps a list aligned with a tag description that cannot wrap', () => {
	const input =
		'/**\n * @param foo foo bar baz\n * grault grault <div> garply\n * - first\n * - second\n */';

	expect(formatComment(input, { printWidth: 24 })).toBe(input);
});

test('keeps list markers at the gutter when the items start with HTML', () => {
	const input =
		'/**\n * @param foo foo bar baz\n * grault grault <div> garply\n *\n * - <div> for blocks\n */';

	expect(formatComment(input, { printWidth: 24 })).toBe(input);
});

test('keeps an HTML list aligned with an HTML description', () => {
	const input =
		'/**\n * @param foo <details>text</details>\n *\n * 1. <p>First</p>\n * 2. <p>Second</p>\n */';

	expect(formatComment(input, { printWidth: 40 })).toBe(input);
});

test('keeps a code fence at the gutter below an unwrapped description', () => {
	const input =
		'/**\n * @param foo foo bar baz\n * grault grault <div> garply\n *\n * ```\n * - code\n * ```\n */';

	expect(formatComment(input, { printWidth: 40 })).toBe(input);
});

test('aligns a list with a thematic break on the tag line', () => {
	const input = '/**\n * @param foo ---\n *\n * - first\n * - second\n */';

	expect(formatComment(input, { printWidth: 24 })).toBe(input);
});

test('keeps a separated list and the following paragraph at the gutter', () => {
	const input =
		'/**\n * @param foo foo bar baz\n * grault grault <div> garply\n *\n * - first\n * - second\n *\n * foo bar baz qux quux corge grault garply waldo\n */';
	const options = { printWidth: 24 };
	const output = formatComment(input, options);

	expect(output).toBe(input);
});

test('opens single-line doc comments into several lines', () => {
	expect(formatComment('/** foo */')).toBe('/**\n * foo\n */');
	expect(formatComment('/** @type {Foo} */')).toBe(
		'/**\n * @type {Foo}\n */'
	);
});

test('formats empty doc comments as one empty line', () => {
	expect(formatComment('/***/')).toBeUndefined();
	expect(formatComment('/** */')).toBe('/**\n *\n */');
	expect(formatComment('/**\n *\n *\n */')).toBe('/**\n *\n */');
});

test('counts the indentation and gutter toward the print width', () => {
	expect(
		formatComment('/** foo bar baz */', {
			indentation: '\t',
			printWidth: 14,
		})
	).toBe('/**\n * foo bar\n * baz\n */');
});

test('indents wrapped tag text by four spaces', () => {
	expect(
		formatComment(
			'/**\n * @param foo bar baz qux\n * quux\n * @returns corge grault\n */',
			{ printWidth: 22 }
		)
	).toBe(
		'/**\n * @param foo bar baz\n *     qux quux\n *\n * @returns corge\n *     grault\n */'
	);
});

test('keeps tag types and names on the first line', () => {
	expect(
		formatComment('/**\n * @param {{ foo: bar }} [baz] - qux\n */', {
			printWidth: 20,
		})
	).toBe('/**\n * @param {{ foo: bar }} [baz] -\n *     qux\n */');
	expect(
		formatComment('/**\n * @typedef {{ foo: bar, baz: qux }} Quux\n */', {
			printWidth: 20,
		})
	).toBe('/**\n * @typedef {{ foo: bar, baz: qux }} Quux\n */');
});

test('keeps tags whose type continues past their line as written', () => {
	const input =
		'/**\n * @typedef {{\n *   id: string,\n *   name: string,\n * }} User\n */';

	expect(formatComment(input, { printWidth: 20 })).toBe(input);
});

test('skips escaped quotes in optional names', () => {
	expect(
		formatComment('/**\n * @param [foo="a\\"]b c"] bar baz\n */', {
			printWidth: 30,
		})
	).toBe('/**\n * @param [foo="a\\"]b c"] bar\n *     baz\n */');
});

test('keeps optional names and type parameter lists on the first line', () => {
	expect(
		formatComment('/**\n * @param [foo="a]b c"] bar baz\n */', {
			printWidth: 20,
		})
	).toBe('/**\n * @param [foo="a]b c"] bar\n *     baz\n */');
	expect(
		formatComment('/**\n * @template Foo, Bar, Baz qux quux\n */', {
			printWidth: 20,
		})
	).toBe('/**\n * @template Foo, Bar, Baz qux\n *     quux\n */');
});

test('keeps tags without a name on one line', () => {
	expect(formatComment('/**\n * @param   {Foo}\n */')).toBe(
		'/**\n * @param {Foo}\n */'
	);
});

test('treats unbalanced type and name brackets as text', () => {
	expect(formatComment('/**\n * @param {foo bar\n */')).toBe(
		'/**\n * @param {foo bar\n */'
	);
	expect(formatComment('/**\n * @param [foo bar\n */')).toBe(
		'/**\n * @param [foo bar\n */'
	);
});

test('separates the description and tags of different kinds', () => {
	expect(
		formatComment(
			'/**\n * foo\n * @param bar\n *\n * @param baz\n * @returns qux\n */'
		)
	).toBe(
		'/**\n * foo\n *\n * @param bar\n * @param baz\n *\n * @returns qux\n */'
	);
});

test('keeps the body of a standalone tag as written', () => {
	expect(formatComment('/**\n * @remarks\n * foo\n * bar\n */')).toBe(
		'/**\n * @remarks\n * foo\n * bar\n */'
	);
	expect(formatComment('/**\n * @internal\n */')).toBe(
		'/**\n * @internal\n */'
	);
});

test('ends tag text at an empty line or a list', () => {
	const belowDash = '/**\n * @param foo -\n * - first\n * - second\n */';

	expect(formatComment(belowDash)).toBe(belowDash);
	expect(
		formatComment(
			'/**\n * @param foo bar\n *     baz\n *\n *     qux   quux\n * @param corge One of:\n *     - grault\n */'
		)
	).toBe(
		'/**\n * @param foo bar baz\n *\n *     qux   quux\n * @param corge One of:\n *     - grault\n */'
	);
});

test('preserves later paragraphs of a tag description', () => {
	expect(
		formatComment(
			'/**\n * @returns foo\n *\n * bar baz qux quux corge grault\n */',
			{ printWidth: 24 }
		)
	).toBe('/**\n * @returns foo\n *\n * bar baz qux quux corge grault\n */');
	expect(
		formatComment('/**\n * @returns foo\n *\n * bar\n *\n * baz\n */')
	).toBe('/**\n * @returns foo\n *\n * bar\n *\n * baz\n */');
});

test('ends tag text at a code fence with a language', () => {
	const input =
		'/**\n * @returns foo\n * ```ts\n * const bar =   1;\n * ```\n */';

	expect(formatComment(input)).toBe(
		'/**\n * @returns foo\n * ```ts\n * const bar =   1;\n * ```\n */'
	);
});

test('keeps tags in code fences as text', () => {
	const input =
		'/**\n * foo:\n *\n * ````md\n * ```\n * @returns bar\n * ```\n * ````\n */';

	expect(formatComment(input)).toBe(input);
});

test('keeps trailing spaces in examples', () => {
	const input = '/**\n * @example\n * const foo = `bar  \n * baz`;\n */';

	expect(formatComment(input)).toBe(input);
});

test('keeps examples and code fences as written', () => {
	const input =
		'/**\n * foo:\n *\n * ```js\n * @bar\n * baz(  )\n * ```\n *\n * @example\n * qux(  )\n *\n *   quux\n */';

	expect(formatComment(input)).toBe(input);
});

test('keeps `@import` tags as written', () => {
	const inputWithNamedImports =
		'/**\n * @import { foo, bar } from "./baz/qux.js"\n */';
	const inputWithNamespaceImport =
		'/**\n * @import * as foo from "./bar/baz.js"\n */';
	const inputWithDefaultImport =
		'/**\n * @import Foo from "./bar/baz.js"\n */';
	const inputWithAttributes =
		'/**\n * @import { foo } from "./bar.js" with { "resolution-mode": "import" }\n */';
	const inputWithContinuation =
		'/**\n * @import { foo, bar }\n *     from "./baz.js"\n */';

	expect(formatComment(inputWithNamedImports, { printWidth: 30 })).toBe(
		inputWithNamedImports
	);
	expect(formatComment(inputWithNamespaceImport, { printWidth: 30 })).toBe(
		inputWithNamespaceImport
	);
	expect(formatComment(inputWithDefaultImport, { printWidth: 30 })).toBe(
		inputWithDefaultImport
	);
	expect(formatComment(inputWithAttributes, { printWidth: 30 })).toBe(
		inputWithAttributes
	);
	expect(formatComment(inputWithContinuation)).toBe(inputWithContinuation);
});

test('ignores case when keeping `@import` tags as written', () => {
	const input = '/**\n * @IMPORT { foo, bar } from "./baz/qux.js"\n */';

	expect(formatComment(input, { printWidth: 30 })).toBe(input);
});

test('wraps the description and other tags around `@import` tags', () => {
	expect(
		formatComment(
			'/**\n * foo bar\n * baz qux quux\n * @import { corge } from "./grault.js"\n * @param garply waldo fred plugh xyzzy\n */',
			{ printWidth: 20 }
		)
	).toBe(
		'/**\n * foo bar baz qux\n * quux\n *\n * @import { corge } from "./grault.js"\n *\n * @param garply waldo\n *     fred plugh\n *     xyzzy\n */'
	);
});

test('reads only words that end at whitespace or a type as tags', () => {
	expect(
		formatComment(
			'/**\n * Shared helpers from\n * @standard-config/utilities.\n */'
		)
	).toBe('/**\n * Shared helpers from @standard-config/utilities.\n */');
	expect(
		formatComment(
			'/**\n * @example\n * @Component({})\n * class Foo {}\n */'
		)
	).toBe('/**\n * @example\n * @Component({})\n * class Foo {}\n */');
	expect(formatComment('/**\n * @param{string} foo\n */')).toBe(
		'/**\n * @param {string} foo\n */'
	);
});

test('keeps relative indentation after the first paragraph of tag text', () => {
	const input =
		'/**\n * @returns foo\n *\n *     ```py\n *     if bar:\n *         baz()\n *     ```\n *\n *     - qux\n *       - quux\n */';

	expect(formatComment(input)).toBe(input);
	expect(
		formatComment('/**\n * @returns foo\n *\n * - bar\n *   - baz\n */')
	).toBe('/**\n * @returns foo\n *\n * - bar\n *   - baz\n */');
	expect(
		formatComment(
			'/**\n * @returns foo\n * ```ts\n * if (bar) {\n *   baz();\n * }\n * ```\n */'
		)
	).toBe(
		'/**\n * @returns foo\n * ```ts\n * if (bar) {\n *   baz();\n * }\n * ```\n */'
	);
	expect(
		formatComment(
			'/**\n * @returns foo\n *\n *   bar = 1\n *   baz = 2\n */'
		)
	).toBe('/**\n * @returns foo\n *\n *   bar = 1\n *   baz = 2\n */');
	expect(
		formatComment(
			'/**\n * @returns foo\n *\n * - bar:\n *\n *     ```sh\n *     baz\n *     ```\n */'
		)
	).toBe(
		'/**\n * @returns foo\n *\n * - bar:\n *\n *     ```sh\n *     baz\n *     ```\n */'
	);

	const inputWithGutterParagraph =
		'/**\n * @returns foo\n *\n *     bar\n *\n * baz   qux\n */';
	const inputWithGutterListItem =
		'/**\n * @returns foo\n *\n * - bar\n *     baz\n */';

	expect(formatComment(inputWithGutterParagraph)).toBe(
		inputWithGutterParagraph
	);
	expect(formatComment(inputWithGutterListItem)).toBe(
		inputWithGutterListItem
	);
});

test('keeps indented lines that look like tags as written', () => {
	const input = '/**\n * foo\n *\t@param   bar baz\n */';
	const inputWithDecorator =
		'/**\n * foo:\n *\n *     @sealed\n *     class Bar {}\n */';
	const inputInExample =
		'/**\n * @example\n *     @sealed\n *     class Foo {}\n */';
	const inputInTagText = '/**\n * @param foo   bar\n *\t@param baz qux\n */';
	const inputAtHangingIndent =
		'/**\n * @param foo   bar\n *     @param baz qux\n *     @param quux corge\n */';

	expect(formatComment(input)).toBe(input);
	expect(formatComment(inputWithDecorator)).toBe(inputWithDecorator);
	expect(formatComment(inputInExample)).toBe(inputInExample);
	expect(formatComment(inputInTagText)).toBe(inputInTagText);
	expect(formatComment(inputAtHangingIndent)).toBe(inputAtHangingIndent);
});

test('keeps tabs after the gutter in content kept as written', () => {
	const input =
		'/**\n * foo:\n *\n * ```js\n *\tif (bar) {\n *\t\tbaz();\n *\t}\n * ```\n *\n * @example\n *\tqux(  );\n */';

	expect(formatComment(input)).toBe(input);
});

test('keeps words that would start a tag with the word before them', () => {
	expect(formatComment('/** foo bar @baz */', { printWidth: 12 })).toBe(
		'/**\n * foo\n * bar @baz\n */'
	);
});

test('reflows block comments with a gutter', () => {
	expect(formatComment('/*\n *\n *\n */')).toBe('/*\n *\n */');
	expect(
		formatComment('/*\n * foo bar baz\n * qux\n */', { printWidth: 13 })
	).toBe('/*\n * foo bar\n * baz qux\n */');
});

test('keeps other block comments as written', () => {
	expect(formatComment('/* foo   bar */')).toBeUndefined();
	expect(formatComment('/*\n  foo   bar\n*/')).toBeUndefined();
	expect(formatComment('/**\n  foo   bar\n */')).toBeUndefined();
	expect(formatComment('/*!\n * foo   bar\n */')).toBeUndefined();
	expect(
		formatComment('/**\n * @license MIT\n * foo   bar\n */')
	).toBeUndefined();
	expect(formatComment('/* @preserve\n * foo   bar\n */')).toBeUndefined();
});

test('keeps banners as written', () => {
	expect(
		formatComment('/*********\n * foo   bar\n *********/')
	).toBeUndefined();
	expect(formatComment('/***\n * foo   bar\n */')).toBeUndefined();
	expect(formatComment('/*\n * foo   bar\n **/')).toBeUndefined();
});

test('keeps TypeScript suppressions on the last line as written', () => {
	expect(
		formatComment('/*\n * foo   bar\n * @ts-expect-error */')
	).toBeUndefined();
	expect(formatComment('/**\n * @ts-ignore -- foo */')).toBeUndefined();
	expect(formatComment('/*\n * foo   bar\n * @ts-ignore\n */')).toBe(
		'/*\n * foo bar @ts-ignore\n */'
	);
});

test.each([
	'@jsxImportSource preact',
	'eslint',
	'eslint foo: 1',
	'eslint foo:',
	'eslint-disable',
	'eslint-disable-next-line foo',
	'eslint-enable',
	'eslint-env node',
	'exported foo',
	'global foo',
	'globals foo',
	'oxlint-disable',
	'oxlint-enable foo',
])('keeps directives that start with `%s` as written', (directive) => {
	expect(formatComment(`/* ${directive}\n * foo   bar\n */`)).toBeUndefined();
	expect(
		formatComment(`/** ${directive}\n * foo   bar\n */`)
	).toBeUndefined();
});

test('reads directives and pragmas around extra whitespace', () => {
	expect(formatComment('/* prettier-ignore  \n */')).toBeUndefined();
	expect(
		formatComment('/*\teslint-disable\n * foo   bar\n */')
	).toBeUndefined();
	expect(
		formatComment('/**\n * foo   bar\n *\t@format\n */')
	).toBeUndefined();
});

test('keeps active V8 coverage hints as written', () => {
	const docHint = '/** istanbul ignore next\n * foo   bar\n */';
	const literalHint = '/* c8 ignore nextline\n * foo   bar\n */';

	expect(formatComment(docHint)).toBeUndefined();
	expect(formatComment(literalHint)).toBeUndefined();
});

test('reflows prose naming inactive lint directives', () => {
	const input = '/* deno-lint-ignore-file foo\n * bar   baz\n */';

	expect(formatComment(input)).toBe(
		'/*\n * deno-lint-ignore-file foo bar baz\n */'
	);
});

test('keeps an otherwise empty comment with a Semgrep marker on the closing line', () => {
	expect(formatComment('/*\n * nosemgrep */')).toBeUndefined();
});

test('keeps a block comment with a Semgrep marker on its closing line', () => {
	const input = '/*\n * foo   bar\n * TODO nosemgrep: */';

	expect(formatComment(input)).toBeUndefined();
});

test('avoids creating an inline Semgrep marker when collapsing a tab', () => {
	const input =
		'/**\n * foo\tnosemgrep: local.demo\n * bar\n *\n * baz   qux\n */';

	expect(formatComment(input)).toBe(
		'/**\n * foo\tnosemgrep: local.demo\n * bar\n *\n * baz qux\n */'
	);
});

test('reflows prose with an inactive Semgrep mention', () => {
	const input = '/**\n * foo   bar baz qux `nosemgrep` quux\n */';

	expect(formatComment(input, { printWidth: 20 })).toBe(
		'/**\n * foo bar baz\n * qux `nosemgrep`\n * quux\n */'
	);
});

test('keeps a starred block comment with a coverage range marker on its opener', () => {
	const start = 'start';
	const input = `/* c8 ignore ${start}\n *\n * foo   bar\n */`;

	expect(formatComment(input)).toBeUndefined();
	expect(formatComment(`/* c8 ignore ${start}\n */`)).toBeUndefined();
});

test('keeps a doc comment with a coverage range marker in a tag continuation', () => {
	const stop = 'stop';
	const input = `/**\n * @returns foo bar baz\n * qux v8 ignore ${stop} and quux\n * corge   grault\n */`;

	expect(formatComment(input, { printWidth: 31 })).toBeUndefined();
});

test('keeps Markdown structure after reflowing prose below protected list lines', () => {
	const input = `/**
 * - foo
 *   bar gitleaks:allow
 *   baz gitleaks:allow
 *   qux   quux
 *   > corge gitleaks:allow
 *   grault   garply
 * - waldo
 *   fred gitleaks:allow
 *   plugh   xyzzy
 *       thud   foo
 */`;

	expect(formatComment(input)).toBe(`/**
 * - foo
 *   bar gitleaks:allow
 *   baz gitleaks:allow
 *   qux quux
 *   > corge gitleaks:allow
 *   grault   garply
 * - waldo
 *   fred gitleaks:allow
 *   plugh xyzzy
 *       thud   foo
 */`);
});

test('reflows list prose below a protected lazy continuation', () => {
	const input = `/**
 * - foo
 * bar gitleaks:allow
 *   baz   qux
 */`;

	expect(formatComment(input)).toBe(`/**
 * - foo
 * bar gitleaks:allow
 *   baz qux
 */`);
});

test('keeps code indentation in lists with protected lines', () => {
	const input = `/**
 * -     foo gitleaks:allow
 *       bar   baz
 * - qux gitleaks:allow
 *   quux   corge
 *   \`\`\`text
 *   grault   garply
 *   \`\`\`
 *
 *   waldo   fred
 */`;

	expect(formatComment(input)).toBe(`/**
 * -     foo gitleaks:allow
 *       bar   baz
 * - qux gitleaks:allow
 *   quux corge
 *   \`\`\`text
 *   grault   garply
 *   \`\`\`
 *
 *   waldo fred
 */`);
});

test('keeps list items and tag text from creating coverage range markers', () => {
	const inputWithList =
		'/**\n * - foo node:coverage ignore\n *   stop\n * - bar   baz\n */';
	const inputWithTag =
		'/**\n * @returns foo c8\n * ignore start\n *\n * bar   baz\n */';
	const inputWithTagBlock =
		'/**\n * @remarks\n * foo c8\n * ignore start\n *\n * bar   baz\n */';

	expect(formatComment(inputWithList)).toBe(
		'/**\n * - foo node:coverage ignore\n *   stop\n * - bar baz\n */'
	);
	expect(formatComment(inputWithTag)).toBe(
		'/**\n * @returns foo c8\n * ignore start\n *\n * bar   baz\n */'
	);
	expect(formatComment(inputWithTagBlock)).toBe(
		'/**\n * @remarks\n * foo c8\n * ignore start\n *\n * bar   baz\n */'
	);
});

test.each([
	['# bar', 'foo bar', 'baz qux'],
	['* * *', 'foo bar', 'baz qux'],
	['--', 'foo   bar', 'baz qux'],
	['---', 'foo   bar', 'baz qux'],
	['==', 'foo   bar', 'baz qux'],
	['> bar', 'foo bar', 'baz   qux'],
])(
	'wraps only the prose outside the Markdown block containing `%s`',
	(block, before, after) => {
		expect(
			formatComment(`/**\n * foo   bar\n * ${block}\n * baz   qux\n */`)
		).toBe(`/**\n * ${before}\n * ${block}\n * ${after}\n */`);
		expect(
			formatComment(`/*\n * foo   bar\n * ${block}\n * baz   qux\n */`)
		).toBe(`/*\n * ${before}\n * ${block}\n * ${after}\n */`);
		expect(
			formatComment(
				`/**\n * @returns foo\n *\n *     bar   baz\n *     ${block}\n */`
			)
		).toBe(
			`/**\n * @returns foo\n *\n *     bar   baz\n *     ${block}\n */`
		);
		expect(formatComment(`/**\n * @returns foo\n * ${block}\n */`)).toBe(
			`/**\n * @returns foo\n * ${block}\n */`
		);
	}
);

test('wraps prose containing pipes outside Markdown tables', () => {
	expect(formatComment("/**\n * foo\n * 'a' | 'b'\n * bar   baz\n */")).toBe(
		"/**\n * foo 'a' | 'b' bar baz\n */"
	);
	expect(formatComment('/*\n * foo   bar\n * a | b\n * baz   qux\n */')).toBe(
		'/*\n * foo bar a | b baz qux\n */'
	);
	expect(formatComment('/**\n * @returns foo\n * a | b\n */')).toBe(
		'/**\n * @returns foo a | b\n */'
	);

	const example =
		'/**\n * @returns foo\n *\n *     bar   baz\n *     a | b\n */';

	expect(formatComment(example)).toBe(example);
});

test('keeps Markdown table rows on lines of their own', () => {
	const tagInTable =
		'/**\n * key | value\n * --- | ---\n * @first  |   second\n */';

	const input = '/**\n * a | b\n * --- | ---\n * 1 | 2\n * 3 | 4\n */';
	const inputWithEdgePipes =
		'/**\n * | a | b |\n * |:--|--:|\n * | 1 | 2 |\n */';
	const inputWithOneColumn = '/**\n * | Name\n * | ---\n * | Foo\n */';
	const inputInTag =
		'/**\n * @returns foo\n *\n *     a | b\n *     --- | ---\n *     1 | 2\n */';

	expect(formatComment(tagInTable)).toBe(tagInTable);
	expect(formatComment(input)).toBe(input);
	expect(formatComment(inputWithEdgePipes)).toBe(inputWithEdgePipes);
	expect(formatComment(inputWithOneColumn)).toBe(inputWithOneColumn);
	expect(formatComment(inputInTag)).toBe(inputInTag);

	expect(
		formatComment(
			'/**\n * foo   bar\n * a | b\n * --- | ---\n * baz   qux\n *\n * quux   corge\n */'
		)
	).toBe(
		'/**\n * foo bar\n * a | b\n * --- | ---\n * baz   qux\n *\n * quux corge\n */'
	);
	expect(
		formatComment('/**\n * foo   bar:\n * Baz\n * | ---\n * | Qux\n */')
	).toBe('/**\n * foo bar:\n * Baz\n * | ---\n * | Qux\n */');
	expect(
		formatComment(
			'/**\n * @returns foo   bar:\n * Baz\n * | ---\n * | Qux\n */'
		)
	).toBe('/**\n * @returns foo bar:\n * Baz\n * | ---\n * | Qux\n */');

	const tableUnderTag =
		'/**\n * @returns foo bar baz qux\n * | ---\n * | quux\n */';

	expect(formatComment(tableUnderTag, { printWidth: 20 })).toBe(
		tableUnderTag
	);
	expect(
		formatComment(
			'/**\n * ```md\n * | foo |\n * |-----|\n * ```\n * bar   baz\n * qux\n */'
		)
	).toBe(
		'/**\n * ```md\n * | foo |\n * |-----|\n * ```\n * bar baz qux\n */'
	);
	expect(
		formatComment(
			'/**\n * foo `a | b`   bar\n * {@link Baz | baz}   qux\n */'
		)
	).toBe('/**\n * foo `a | b` bar {@link Baz | baz} qux\n */');
});

test('reflows comments around content kept as written', () => {
	expect(
		formatComment(
			"/**\n * Picks the   mode.\n *\n * @param {\n *   | 'a'\n *   | 'b'\n * } mode\n */"
		)
	).toBe(
		"/**\n * Picks the mode.\n *\n * @param {\n *   | 'a'\n *   | 'b'\n * } mode\n */"
	);
	expect(formatComment('/**\n * foo   bar\n *\n *     # baz\n */')).toBe(
		'/**\n * foo bar\n *\n *     # baz\n */'
	);
	expect(
		formatComment('/**\n * foo   bar\n *\n * ```sh\n * # baz\n * ```\n */')
	).toBe('/**\n * foo bar\n *\n * ```sh\n * # baz\n * ```\n */');
	expect(
		formatComment(
			'/**\n * foo   bar\n *\n * @example\n * # baz\n * | qux |\n * |-----|\n */'
		)
	).toBe(
		'/**\n * foo bar\n *\n * @example\n * # baz\n * | qux |\n * |-----|\n */'
	);
	expect(formatComment('/**\n * foo #bar --- baz\n */')).toBe(
		'/**\n * foo #bar --- baz\n */'
	);
});

test.each(['##', '***', '---', '==', '>', '___'])(
	'keeps `%s` with the preceding word',
	(marker) => {
		expect(
			formatComment(`/**\n * foo bar ${marker} baz\n */`, {
				printWidth: 11,
			})
		).toBe(`/**\n * foo\n * bar ${marker}\n * baz\n */`);
	}
);

test('keeps prose from wrapping into standalone thematic breaks', () => {
	const options = { printWidth: 16 };
	const input = '/**\n * foo bar corge _ _ _ continuation\n */';
	const inputWithBreakAtStart = '/**\n * _ _ _ continuation\n */';
	const inputWithBreakAtEnd = '/**\n * foo bar corge _ _ _\n */';
	const inputWithAsterisks = '/**\n * foo bar corge ** * continuation\n */';

	expect(formatComment(input, options)).toBe(input);
	expect(formatComment(inputWithBreakAtStart, options)).toBe(
		inputWithBreakAtStart
	);
	expect(formatComment(inputWithBreakAtEnd, options)).toBe(
		inputWithBreakAtEnd
	);
	expect(formatComment(inputWithAsterisks, options)).toBe(inputWithAsterisks);
});

test('keeps list items from wrapping into thematic breaks', () => {
	const input = '/**\n * - foo bar corge _ _ _ continuation\n */';
	const inputWithNestedList = '/**\n * 1. - _ _ _ continuation\n */';

	expect(formatComment(input, { printWidth: 18 })).toBe(input);
	expect(formatComment(inputWithNestedList, { printWidth: 16 })).toBe(
		inputWithNestedList
	);
});

test('keeps an existing thematic break in a nested list', () => {
	const input = '/**\n * 1. - _ _ _\n */';

	expect(formatComment(input, { printWidth: 9 })).toBe(input);
});

test('preserves thematic breaks and prose in tag descriptions', () => {
	const input = '/**\n * @returns _ _ _ continuation text\n */';
	const inputWithContinuation =
		'/**\n * @returns foo bar corge foo bar _ _ _ continuation\n */';

	expect(formatComment(input, { printWidth: 19 })).toBe(input);
	expect(formatComment(inputWithContinuation, { printWidth: 21 })).toBe(
		inputWithContinuation
	);
	expect(formatComment('/**\n * @returns _ _ _\n * foo   bar\n */')).toBe(
		'/**\n * @returns _ _ _\n * foo   bar\n */'
	);
});

test('preserves the `c8 ignore if` coverage hint', () => {
	expect(formatComment('/** c8 ignore if */')).toBeUndefined();
});

test('keeps doc comments with a pragma on any line as written', () => {
	// Keep Vitest from selecting the fixture’s environment for this file.
	const jestPragma = '@jest-environment';
	const vitestPragma = '@vitest-environment';

	expect(
		formatComment('/**\n * foo   bar\n * @jsxFrag Fragment\n */')
	).toBeUndefined();
	expect(formatComment('/** @format */')).toBeUndefined();
	expect(
		formatComment(`/**\n * foo   bar\n * ${jestPragma} jsdom\n */`)
	).toBeUndefined();
	expect(
		formatComment('/**\n * foo   bar\n * @jsxRuntime automatic\n */')
	).toBeUndefined();
	expect(
		formatComment('/**\n * foo   bar\n * @noformat\n */')
	).toBeUndefined();
	expect(
		formatComment('/**\n * foo   bar\n * @noprettier\n */')
	).toBeUndefined();
	expect(
		formatComment(`/**\n * foo   bar\n * ${vitestPragma} jsdom\n */`)
	).toBeUndefined();
	expect(
		formatComment('/*\n * foo   bar\n * @jsxImportSource preact\n */')
	).toBeUndefined();
	expect(
		formatComment('/**\n * foo\n * @jsx h\n * bar\n */')
	).toBeUndefined();
	expect(
		formatComment('/**\n * foo   bar\n *\n * @format\n * @module baz\n */')
	).toBeUndefined();
});

test('reflows comments that only start like directives', () => {
	expect(formatComment('/* eslint-disabled\n * foo   bar\n */')).toBe(
		'/*\n * eslint-disabled foo bar\n */'
	);
	expect(formatComment('/* globalThis\n * foo   bar\n */')).toBe(
		'/*\n * globalThis foo bar\n */'
	);
});
