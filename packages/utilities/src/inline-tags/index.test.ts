import { parsers } from 'prettier/plugins/markdown';
import { expect, test, vi } from 'vite-plus/test';
import parseMarkdown from '../parse-markdown/index.ts';
import maskInlineTags from './index.ts';

test('shares the Markdown parse across inline tags after code spans', () => {
	const lines = Array.from(
		{ length: 20 },
		(_, index) =>
			`- Use \`value\` with {@link Option${index} | the full guide} here.`
	);
	using parse = vi.spyOn(parsers.markdown, 'parse');

	const markdown = maskInlineTags(lines);
	const blocks = parseMarkdown(markdown);

	expect(blocks).toHaveLength(lines.length);
	expect(markdown.join('\n')).not.toContain('|');
	expect(parse.mock.calls.length).toBeLessThanOrEqual(2);
});

test('resumes sharing the Markdown parse after a tag that spans two lines', () => {
	const lines = [
		'The `first` example uses {@link A | one} and {@link B | two} then {@link C | a',
		'long label} before {@link D | four} or {@link E | five}.',
	];
	using parse = vi.spyOn(parsers.markdown, 'parse');

	const joined = new Set<number>();
	const markdown = maskInlineTags(lines, joined);
	const blocks = parseMarkdown(markdown);

	expect(blocks).toHaveLength(1);
	expect(joined).toStrictEqual(new Set([1]));
	expect(markdown.join('\n')).not.toContain('|');
	expect(parse.mock.calls.length).toBeLessThanOrEqual(4);
});

test('masks tags in prose and leaves a fenced example intact', () => {
	const markdown = maskInlineTags([
		'`x` {@link A} {@link B}',
		'~~~',
		'{@link C}',
		'~~~',
	]);

	expect(markdown[0]).not.toContain('{@');
	expect(markdown[2]).toBe('{@link C}');
});
