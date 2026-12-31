import {
	getParagraphText,
	isInlineText,
	preservesCodeSpans,
} from '../parse-markdown/index.ts';

const INLINE_TAG_DELIMITER_PATTERN = /[$`\\\n]/;

/**
 * Hides `@` inside inline tags and other examples. Preserves the surrounding
 * text so the opening brace in `@param{@link Foo}` still ends the tag name.
 */
export function getBlockTagText(contents: ReadonlyArray<string>): {
	ambiguous: ReadonlySet<number>;
	texts: string[];
} {
	const { ambiguous, lines } = getParagraphText(maskInlineTags(contents));
	const texts = contents.map((line, index) =>
		line.replaceAll('@', (_, column: number) =>
			lines[index]![column] === '@' ? '@' : '.'
		)
	);
	return { ambiguous, texts };
}

/**
 * Hides punctuation such as the pipe in a link label from the Markdown parser.
 * Periods keep a tag in angle brackets from looking like an HTML element.
 * Records line breaks inside a tag so the whole tag wraps as one word.
 */
export default function maskInlineTags(
	lines: ReadonlyArray<string>,
	joined?: Set<number>
): string[] {
	const text = lines.join('\n');

	// TypeScript allows an opening brace in the label. Only a closing brace
	// ends the tag.
	const pattern = /\{@[A-Za-z][\w-]*(?=[\s}])(?:\\[^\n]|[^}\\])*\}/g;
	let batchEnd = 0;
	let hasBacktick = false;
	let masked = '';
	let offset = 0;

	// Resolve tags in source order. A backtick inside an earlier tag must stay
	// hidden while the parser checks the next one.
	for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
		const { 0: tag, index } = match;
		const between = text.slice(offset, index);
		const before = masked + between;
		hasBacktick ||= between.includes('`');

		if (
			hasBacktick &&
			index >= batchEnd &&
			!INLINE_TAG_DELIMITER_PATTERN.test(tag)
		) {
			const { end, masked: prefix } = maskSingleLineTags(
				text,
				before,
				tag,
				pattern
			);
			batchEnd = end;

			if (prefix !== undefined) {
				masked = prefix;
				offset = end;
				pattern.lastIndex = end;
				continue;
			}
		}

		// A closing brace can belong to a later block. Keep backticks and
		// dollar signs visible in the probe because a math span can contain
		// what would otherwise be the opening backtick of a code span.
		if (tag.includes('\n') || hasBacktick) {
			const probe = tag.replace(/^[^\n]+/, (line) =>
				line.replaceAll(/[^$`\\]/g, '.')
			);

			if (
				!isInlineText(
					before + probe + text.slice(pattern.lastIndex),
					index,
					pattern.lastIndex
				)
			) {
				// An example of an opener can precede a real tag.
				pattern.lastIndex = index + 2;
				continue;
			}
		}

		masked = before;
		offset = pattern.lastIndex;

		if (joined && tag.includes('\n')) {
			const first = masked.split('\n').length;
			const count = tag.split('\n').length - 1;

			for (let line = first; line < first + count; line += 1) {
				joined.add(line);
			}
		}

		masked += tag.replaceAll(/[^\n]/g, '.');
	}

	return (masked + text.slice(offset)).split('\n');
}

/**
 * Checks consecutive single-line tags in one parse. Stops before a tag whose
 * delimiters could affect the next one. If the check fails, the caller checks
 * each tag separately.
 */
function maskSingleLineTags(
	text: string,
	before: string,
	tag: string,
	pattern: RegExp
): { end: number; masked?: string } {
	let probe = before + '.'.repeat(tag.length);
	let end = pattern.lastIndex;

	// `matchAll` starts at `lastIndex` without advancing it for the caller.
	for (const { 0: next, index } of text.matchAll(pattern)) {
		if (INLINE_TAG_DELIMITER_PATTERN.test(next)) {
			break;
		}

		probe += text.slice(end, index) + '.'.repeat(next.length);
		end = index + next.length;
	}

	if (
		end !== pattern.lastIndex &&
		preservesCodeSpans(
			before + text.slice(before.length),
			probe + text.slice(end),
			end
		)
	) {
		return { end, masked: probe };
	}

	return { end };
}
