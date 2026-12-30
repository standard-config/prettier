import { expect, test } from 'vite-plus/test';
import parseMarkdown, { isInlineText, preservesCodeSpans } from './index.ts';

test('checks for unmatched backticks up to the last tag', () => {
	const tags = '{@link A} {@link B}';
	const mask = '......... .........';
	const before = `😀 \`\n\n\`foo\` ${tags}`;
	const after = `😀 \`foo\` ${tags} \``;

	expect(
		preservesCodeSpans(before, before.replace(tags, mask), before.length)
	).toBe(false);
	expect(
		preservesCodeSpans(after, after.replace(tags, mask), after.length - 2)
	).toBe(true);
});

test('distinguishes prose from tag examples by source offset', () => {
	const text = '😀 `{@link Foo`{@link Bar}';
	const example = '```\n{@link Bar}';
	const blocks = `😀 {@link Foo\n\n${example}`;
	const heading = '# {@link Bar}';

	expect(isInlineText(text, 4, 14)).toBe(false);
	expect(isInlineText(text, 15, text.length)).toBe(true);
	expect(isInlineText(blocks, 3, blocks.length)).toBe(false);
	expect(isInlineText(example, 4, example.length)).toBe(false);
	expect(isInlineText(heading, 2, heading.length)).toBe(true);
});

test('keeps a heading separate from the link definition above it', () => {
	const blocks = parseMarkdown(['[foo]: /bar', 'baz', '---']);

	expect(
		blocks.map(({ first, last, type }) => ({ first, last, type }))
	).toStrictEqual([
		{ first: 0, last: 0, type: 'definition' },
		{ first: 1, last: 2, type: 'heading' },
	]);
});

test('includes checkboxes in the content of list items', () => {
	const blocks = parseMarkdown(['- [ ] foo', '  - [x]  bar', '- baz']);

	expect(blocks.map(({ listPrefix }) => listPrefix)).toStrictEqual([
		'- ',
		'  - ',
		'- ',
	]);
});

test('retains the original list marker across paragraphs', () => {
	const blocks = parseMarkdown(['-\ta', '', '    b', '', '10. c', '', '\td']);

	expect(blocks.map(({ listPrefix }) => listPrefix)).toStrictEqual([
		'-\t',
		'-\t',
		'10. ',
		'10. ',
	]);
});

test('locates inline markup after a character with two UTF-16 code units', () => {
	const [paragraph] = parseMarkdown(['foo 😀 `a  b` [ab](c "d e")']);

	expect(paragraph!.spans).toStrictEqual([
		{
			end: { column: 13, line: 0 },
			start: { column: 7, line: 0 },
			type: 'inlineCode',
		},
		{
			end: { column: 27, line: 0 },
			start: { column: 17, line: 0 },
			type: 'link',
		},
	]);
});
