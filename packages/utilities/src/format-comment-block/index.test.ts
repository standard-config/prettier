import type { CommentSyntax } from '../types/index.ts';
import { parsers } from 'prettier/plugins/markdown';
import { expect, test, vi } from 'vite-plus/test';
import formatCommentBlock, {
	findLiteralBlockLines,
	formatLeadingParagraph,
} from './index.ts';

const TEST_SYNTAX: CommentSyntax = {
	isBlockKept: (line) => line.startsWith('#!') || /^#[ \t]*kept$/.test(line),
	isDirective: (text) => /^(?:directive|marker$|split line\b)/.test(text),
	isLineKept: (texts, index) =>
		texts[index]!.startsWith('| ') ||
		texts.slice(0, index).includes('| kept'),
	isUnsafeLineStart: (word) => word === 'directive' || word === 'marker',
	isUnsafeParagraphStart: () => false,
	marker: '#',
};

function formatComment(
	input: string,
	{
		indentation = '',
		printWidth = 80,
		syntax = TEST_SYNTAX,
		tabWidth = 2,
	} = {}
): string {
	return formatCommentBlock(input.split('\n'), {
		indentation,
		printWidth,
		syntax,
		tabWidth,
	}).join('\n');
}

test('fills paragraphs up to the print width', () => {
	expect(
		formatComment('# foo bar baz qux quux corge grault', { printWidth: 20 })
	).toBe('# foo bar baz qux\n# quux corge grault');
});

test('parses plain prose once but reparses wrapped list items', () => {
	using parse = vi.spyOn(parsers.markdown, 'parse');
	const options = { printWidth: 17 };

	expect(formatComment('# Retry 3 times before exiting.', options)).toBe(
		'# Retry 3 times\n# before exiting.'
	);
	expect(parse).toHaveBeenCalledTimes(1);

	parse.mockClear();

	expect(formatComment('# - Retry 3 times before exiting.', options)).toBe(
		'# - Retry 3 times\n#   before\n#   exiting.'
	);
	expect(parse).toHaveBeenCalledTimes(2);
});

test('joins lines that end before the print width', () => {
	expect(formatComment('# foo\n# bar\n# baz')).toBe('# foo bar baz');
});

test('preserves tables in list items and table rows that look like link definitions', () => {
	const list =
		'# - Code | Meaning\n#   :--- | :---\n#   1 | Usage error\n#   2 | Network error';
	const table =
		'# Ref | Note\n# :--- | :---\n# [foo]: /x | y\n# 1 | one\n# 2 | two';

	expect(formatComment(list, { printWidth: 30 })).toBe(list);
	expect(formatComment(table, { printWidth: 30 })).toBe(table);
});

test('wraps prose and list items with pipes next to a Markdown table', () => {
	const table = '# Code | Meaning\n# --- | ---\n# 1 | Usage error';
	const input = `# Choose foo | bar here.\n${table}\n# Read the output of \`foo | bar\` here.`;
	const options = { printWidth: 20 };

	expect(formatComment(input, options)).toBe(
		`# Choose foo | bar\n# here.\n${table}\n# Read the output of \`foo | bar\` here.`
	);
	expect(
		formatComment(
			`${table}\n#\n# Read the output of \`foo | bar\` here.`,
			options
		)
	).toBe(`${table}\n#\n# Read the output of\n# \`foo | bar\` here.`);
	expect(formatComment(`${table}\n# - Choose foo | bar here.`, options)).toBe(
		`${table}\n# - Choose foo | bar\n#   here.`
	);
	expect(
		formatComment(`${table}\n# ## A | B\n# Choose foo | bar here.`, options)
	).toBe(`${table}\n# ## A | B\n# Choose foo | bar\n# here.`);
});

test('gives list markers precedence over table delimiters', () => {
	const input =
		'# Exit codes:\n# Code | Meaning\n# - | -\n# 1 | Usage error\n# 2 | Network error';
	const options = { printWidth: 40 };
	const output = formatComment(input, options);

	expect(output).toBe(
		'# Exit codes: Code | Meaning\n# - | - 1 | Usage error 2 | Network\n#   error'
	);
	expect(formatComment(output, options)).toBe(output);
});

test('counts indentation toward the print width', () => {
	expect(
		formatComment('# foo bar baz qux quux', {
			indentation: '    ',
			printWidth: 20,
		})
	).toBe('# foo bar baz\n# qux quux');
});

test('measures characters by their display width', () => {
	expect(formatComment('# 文字 文字 文字', { printWidth: 12 })).toBe(
		'# 文字 文字\n# 文字'
	);
});

test('advances tabs to the next tab stop', () => {
	expect(
		formatComment('# foo bar baz', {
			indentation: ' \t',
			printWidth: 13,
			tabWidth: 4,
		})
	).toBe('# foo bar\n# baz');
	expect(
		formatComment('#\t- foo bar baz qux', { printWidth: 14, tabWidth: 4 })
	).toBe('#\t- foo bar baz qux');
});

test('collapses whitespace between words', () => {
	expect(formatComment('# foo   bar\tbaz')).toBe('# foo bar baz');
});

test('separates paragraphs with one empty comment line', () => {
	expect(formatComment('# foo\n#\n#\n# bar')).toBe('# foo\n#\n# bar');
});

test('removes empty comment lines at the edges of a block', () => {
	expect(formatComment('#\n# foo\n#')).toBe('# foo');
});

test('keeps one empty comment line for a block without text', () => {
	expect(formatComment('#\n#')).toBe('#');
});

test('normalizes comment markers', () => {
	expect(formatComment('#- foo')).toBe('# - foo');
});

test('normalizes comment markers of more than one character', () => {
	const syntax = { ...TEST_SYNTAX, marker: '//' };

	expect(formatComment('//// foo\n//\n///bar\n/////', { syntax })).toBe(
		'// foo\n//\n// bar'
	);
	expect(formatComment('//- foo', { syntax })).toBe('// - foo');
});

test('keeps code spans on one line', () => {
	expect(formatComment('# foo bar baz `qux quux`', { printWidth: 20 })).toBe(
		'# foo bar baz\n# `qux quux`'
	);
});

test('keeps whitespace inside code spans', () => {
	expect(formatComment('# `foo  bar`')).toBe('# `foo  bar`');
});

test('keeps code spans that continue on the next line together', () => {
	expect(
		formatComment('# foo bar baz `qux\n# quux`', { printWidth: 20 })
	).toBe('# foo bar baz\n# `qux quux`');
});

test('keeps inline tags on one line', () => {
	expect(
		formatComment('# See {@link X | the\n# #guide} after a label', {
			printWidth: 14,
		})
	).toBe('# See\n# {@link X | the #guide}\n# after a\n# label');
	expect(
		formatComment('# foo bar baz {@link qux | quux}', { printWidth: 20 })
	).toBe('# foo bar baz\n# {@link qux | quux}');
	expect(
		formatComment(
			'# See {@link Foo | `the full guide} with `some   text` after',
			{ printWidth: 18 }
		)
	).toBe(
		'# See\n# {@link Foo | `the full guide}\n# with\n# `some   text`\n# after'
	);
});

test('batches inline tags after a code span during reflow', () => {
	const intro = '# See `value` and';
	const tags = Array.from(
		{ length: 20 },
		(_, index) => `{@link Option${index} | the full guide}`
	);
	const input = [intro, ...tags].join(' ');
	const expected = [intro, ...tags.map((tag) => `# ${tag}`)].join('\n');
	const options = { printWidth: 40 };
	using parse = vi.spyOn(parsers.markdown, 'parse');

	// Both the input and the wrapped paragraph need at most one parse for the
	// code span and one for the masked Markdown.
	const output = formatComment(input, options);

	expect(output).toBe(expected);
	expect(parse.mock.calls.length).toBeLessThanOrEqual(4);

	parse.mockClear();

	expect(formatComment(output, options)).toBe(output);
	expect(parse.mock.calls.length).toBeLessThanOrEqual(2);
});

test('keeps tag examples in code spans next to a table delimiter', () => {
	const input =
		'# `{@link A | one}\n# {@link B | two}` `{@link C | three}` {@link D | four}\n# ---|---';

	expect(formatComment(input, { printWidth: 20 })).toBe(input);
});

test('keeps a heading separate from an incomplete inline tag', () => {
	const input = '# See {@link X | the\n# # guide} after a label';

	expect(formatComment(input)).toBe(input);
});

test('finds a complete tag in the item after an incomplete one', () => {
	expect(
		formatComment(
			'# - See {@link Foo for details\n# - Read {@link Bar | some { example  here} for the rest',
			{ printWidth: 30 }
		)
	).toBe(
		'# - See {@link Foo for details\n# - Read\n#   {@link Bar | some { example  here}\n#   for the rest'
	);
});

test('joins soft breaks inside successive inline tags', () => {
	expect(
		formatComment(
			'# One {@link A | the\n# first link} then {@link B | the\n# second link} today',
			{ printWidth: 14 }
		)
	).toBe(
		'# One\n# {@link A | the first link}\n# then\n# {@link B | the second link}\n# today'
	);
});

test('wraps lists after incomplete tag examples in code blocks', () => {
	for (const example of ['# ~~~\n# {@link Foo\n# ~~~', '#     {@link Foo']) {
		expect(
			formatComment(`${example}\n# - words   words\n# - } then words`)
		).toBe(`${example}\n# - words words\n# - } then words`);
	}
});

test('keeps the first word after a checkbox with its marker', () => {
	expect(formatComment('# - [ ] `first thing` end', { printWidth: 14 })).toBe(
		'# - [ ] `first thing`\n#   end'
	);
	expect(
		formatComment('# - [ ]\n#   `foo bar baz` long end', { printWidth: 14 })
	).toBe('# - [ ]\n#   `foo bar baz`\n#   long end');
});

test('keeps code spans after a leading byte order mark intact', () => {
	expect(
		formatComment('# \uFEFFfoo  `hey  abc` end', { printWidth: 14 })
	).toBe('# \uFEFFfoo\n# `hey  abc`\n# end');
});

test('preserves hard breaks in link labels', () => {
	const comment = '# see [first  \n# next `word`](x) and more';

	expect(formatComment(comment, { printWidth: 14 })).toBe(
		'# see [first  \n# next\n# `word`](x)\n# and more'
	);
});

test('wraps link labels and keeps their references intact', () => {
	expect(
		formatComment(
			'# See [a long label for our link][reference id] now\n#\n# [reference id]: example.org',
			{ printWidth: 24 }
		)
	).toBe(
		'# See [a long label for\n# our\n# link][reference id]\n# now\n#\n# [reference id]: example.org'
	);
	expect(
		formatComment('# See [](url "title  with spaces") later', {
			printWidth: 24,
		})
	).toBe('# See\n# [](url "title  with spaces")\n# later');
});

test('keeps inline Liquid expressions intact while wrapping prose', () => {
	expect(
		formatComment('# See {{ some   name }} and another example here', {
			printWidth: 24,
		})
	).toBe('# See {{ some   name }}\n# and another example\n# here');
});

test('keeps link titles and HTML attributes intact', () => {
	expect(
		formatComment('# foo 😀 `a  b` [ab](c "d e")', { printWidth: 18 })
	).toBe('# foo 😀 `a  b`\n# [ab](c "d e")');
	expect(
		formatComment('# foo <em class="space    text">tag</em> end', {
			printWidth: 20,
		})
	).toBe('# foo\n# <em class="space    text">tag</em>\n# end');
});

test('treats unmatched backticks as text', () => {
	expect(formatComment('# foo ` bar baz qux quux', { printWidth: 20 })).toBe(
		'# foo ` bar baz qux\n# quux'
	);
	expect(formatComment('# foo `` bar   baz``` qux', { printWidth: 15 })).toBe(
		'# foo `` bar\n# baz``` qux'
	);
});

test('puts words that fit on no line on a line of their own', () => {
	expect(
		formatComment('# foo barbazquxquuxcorgegrault garply', {
			printWidth: 20,
		})
	).toBe('# foo\n# barbazquxquuxcorgegrault\n# garply');
});

test('keeps words that would read as markup with the word before them', () => {
	const options = { printWidth: 13 };

	expect(formatComment('# foo bar baz - qux', options)).toBe(
		'# foo bar baz -\n# qux'
	);
	expect(formatComment('# foo bar baz * qux', options)).toBe(
		'# foo bar baz *\n# qux'
	);
	expect(formatComment('# foo bar baz + qux', options)).toBe(
		'# foo bar baz +\n# qux'
	);
	expect(formatComment('# foo bar baz 1. qux', options)).toBe(
		'# foo bar baz 1.\n# qux'
	);
	expect(formatComment('# foo bar baz 1) qux', options)).toBe(
		'# foo bar baz 1)\n# qux'
	);
	expect(formatComment('# foo bar baz directive qux', options)).toBe(
		'# foo bar baz directive\n# qux'
	);
});

test('keeps the word after a leading marker on its line', () => {
	expect(formatComment('# marker foobarbazqux', { printWidth: 12 })).toBe(
		'# marker foobarbazqux'
	);
	expect(formatComment('# kept foobarbazqux', { printWidth: 12 })).toBe(
		'# kept foobarbazqux'
	);
});

test('detects directives after the same whitespace as when parsing', () => {
	expect(
		formatComment('# \u00A0directive foo bar baz', { printWidth: 13 })
	).toBe('# \u00A0directive\n# foo bar baz');
});

test('aligns list item continuation lines with the item text', () => {
	expect(
		formatComment(
			'# - foo bar baz qux quux\n# * corge\n# 10. grault garply waldo fred',
			{ printWidth: 20 }
		)
	).toBe(
		'# - foo bar baz qux\n#   quux\n# * corge\n# 10. grault garply\n#     waldo fred'
	);
});

test('keeps empty list items separate from the paragraph below', () => {
	expect(
		formatComment('# -\n# foo bar baz qux quux', { printWidth: 20 })
	).toBe('# -\n# foo bar baz qux\n# quux');
	expect(formatComment('# 1.')).toBe('# 1.');
});

test('starts list items at `+` and `N)` markers', () => {
	expect(
		formatComment('# + foo bar baz qux\n# 1) quux', { printWidth: 14 })
	).toBe('# + foo bar\n#   baz qux\n# 1) quux');
});

test('continues list items with the lines that follow them', () => {
	expect(formatComment('# - foo\n# bar\n#   baz')).toBe('# - foo bar baz');
});

test('keeps nested list items indented', () => {
	expect(
		formatComment('# - foo\n#   - bar baz qux', { printWidth: 14 })
	).toBe('# - foo\n#   - bar baz\n#     qux');
});

test('ends list items at empty comment lines', () => {
	expect(formatComment('# - foo\n#\n# bar')).toBe('# - foo\n#\n# bar');
});

test('keeps indented lines as written', () => {
	const input = '# foo:\n#   bar  baz qux quux\n#\tcorge';

	expect(formatComment(input, { printWidth: 10 })).toBe(input);
});

test('starts a paragraph after indented lines', () => {
	expect(formatComment('#   foo\n# bar\n# baz')).toBe('#   foo\n# bar baz');
});

test('keeps lines that the syntax keeps as written on lines of their own', () => {
	const inputInParagraph = '# foo\n# | bar   baz |\n# qux';
	const inputAfterListItem = '# - foo\n# | bar |';
	const inputBelowKeptLine = '# | kept\n# foo   bar';
	const inputBetweenDirectives =
		'# directive foo\n# | bar |\n# directive baz';

	expect(formatComment(inputInParagraph)).toBe(inputInParagraph);
	expect(formatComment(inputAfterListItem)).toBe(inputAfterListItem);
	expect(formatComment(inputBelowKeptLine)).toBe(inputBelowKeptLine);
	expect(formatComment(inputBetweenDirectives)).toBe(inputBetweenDirectives);

	expect(formatComment('# ```\n# | kept\n# ```\n# foo   bar')).toBe(
		'# ```\n# | kept\n# ```\n# foo bar'
	);
});

test('keeps lines that the syntax can’t start a paragraph with as written', () => {
	const syntax = {
		...TEST_SYNTAX,
		isUnsafeParagraphStart: (line: string) =>
			/^\/\/\/[ \t]*opener/.test(line),
		marker: '//',
	};
	const input = '/// opener   foo\n// bar';
	const inputAfterEmptyLine = '// foo\n//\n/// opener   bar\n// baz';
	const inputAfterIndentedLine = '//   foo\n/// opener   bar\n// baz';

	expect(formatComment(input, { syntax })).toBe(input);
	expect(formatComment(inputAfterEmptyLine, { syntax })).toBe(
		inputAfterEmptyLine
	);
	expect(formatComment(inputAfterIndentedLine, { syntax })).toBe(
		inputAfterIndentedLine
	);

	expect(formatComment('// opener   foo\n// bar', { syntax })).toBe(
		'// opener foo bar'
	);
	expect(formatComment('// foo\n/// opener   bar\n// baz', { syntax })).toBe(
		'// foo opener bar baz'
	);
	expect(formatComment('// - foo\n/// opener   bar', { syntax })).toBe(
		'// - foo opener bar'
	);
});

test('keeps directives as written', () => {
	const input = '# directive foo   bar baz qux quux';

	expect(formatComment(input, { printWidth: 20 })).toBe(input);
});

test('keeps lines from joining into a directive', () => {
	expect(formatComment('# split\n# line   foo\n# bar   baz')).toBe(
		'# split\n# line   foo\n# bar baz'
	);
	expect(formatComment('# split \n# line')).toBe('# split\n# line');
	expect(formatComment('# not split\n# line')).toBe('# not split line');
	expect(formatComment('# split\n# foo\n# line')).toBe('# split foo line');
});

test('keeps lines as written when collapsing their spaces would form a directive', () => {
	expect(formatComment('# split   line')).toBe('# split   line');
});

test('separates directives from the rest of the block', () => {
	expect(formatComment('# foo\n# directive\n# bar')).toBe(
		'# foo\n#\n# directive\n#\n# bar'
	);
	expect(formatComment('# - foo\n#   directive')).toBe(
		'# - foo\n#\n#   directive'
	);
});

test('keeps consecutive directives together', () => {
	const input = '# directive foo\n# directive bar';

	expect(formatComment(input)).toBe(input);
});

test('keeps blocks as written when the syntax requires it', () => {
	const input = '# foo   bar\n#!baz\n## qux';

	expect(formatComment(input)).toBe(input);
});

test('keeps code fences as written', () => {
	const input =
		'# foo:\n#\n# ```sh\n# bar  baz\n#\n#\n# qux\n# ```\n# quux\n# corge';

	expect(formatComment(input)).toBe(
		'# foo:\n#\n# ```sh\n# bar  baz\n#\n#\n# qux\n# ```\n# quux corge'
	);
});

test('ends code fences at a closing marker at least as long', () => {
	expect(formatComment('# ~~~~\n# ~~~\n# foo\n# ~~~~~\n# bar\n# baz')).toBe(
		'# ~~~~\n# ~~~\n# foo\n# ~~~~~\n# bar baz'
	);
});

test('ends code fences only at the marker character that opened them', () => {
	expect(formatComment('# ~~~\n# ```\n# foo\n# ~~~\n# bar\n# baz')).toBe(
		'# ~~~\n# ```\n# foo\n# ~~~\n# bar baz'
	);
});

test('keeps code fences open past lines with text after a marker', () => {
	const input = '# ```\n# ``` foo\n# bar\n# baz';

	expect(formatComment(input)).toBe(input);
});

test('keeps code fences that open list items as written', () => {
	expect(
		formatComment('# - ```sh\n#   foo  bar\n#   ```\n# baz\n# qux')
	).toBe('# - ```sh\n#   foo  bar\n#   ```\n# baz qux');
	expect(
		formatComment('# - - ```sh\n#     foo  bar\n#     ```\n# baz\n# qux')
	).toBe('# - - ```sh\n#     foo  bar\n#     ```\n# baz qux');
});

test('keeps a fence in an outer item when several lists open on one line', () => {
	const input =
		'# - - - foo\n#     ~~~\n#     bar  baz\n#     ~~~\n# qux\n# quux';

	expect(formatComment(input)).toBe(
		'# - - - foo\n#     ~~~\n#     bar  baz\n#     ~~~\n# qux quux'
	);
});

test('ends code fences only at a closing marker without a list marker', () => {
	expect(
		formatComment('# ```md\n# - ```\n# foo  bar\n# ```\n# baz\n# qux')
	).toBe('# ```md\n# - ```\n# foo  bar\n# ```\n# baz qux');
});

test('treats lines that start with inline code as text', () => {
	expect(formatComment('# ```foo``` bar\n# baz')).toBe('# ```foo``` bar baz');
});

test('keeps words that would open a code fence with the word before them', () => {
	expect(formatComment('# foo bar baz ```qux', { printWidth: 13 })).toBe(
		'# foo bar baz ```qux'
	);
	expect(formatComment('# foo bar baz ~~~qux', { printWidth: 13 })).toBe(
		'# foo bar baz ~~~qux'
	);
});

test('finds the lines of code fences', () => {
	expect(
		findLiteralBlockLines(
			['# foo', '# ```', '# bar', '# ```', '# baz'],
			TEST_SYNTAX
		)
	).toStrictEqual(new Set([1, 2, 3]));
});

test('keeps the prefix and continuation for a paragraph', () => {
	const paragraph = formatLeadingParagraph(
		['# foo bar baz', '#     qux quux', '#', '# Another paragraph.'],
		TEST_SYNTAX,
		{
			contents: ['bar baz', 'qux quux', '', 'Another paragraph.'],
			continuation: '#     ',
			prefix: '# foo ',
		}
	);

	expect(paragraph).toStrictEqual({
		last: 1,
		unit: {
			continuation: '#     ',
			parts: ['# foo bar', 'baz', 'qux', 'quux'],
		},
	});
});
