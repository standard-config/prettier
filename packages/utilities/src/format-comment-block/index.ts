import type { MarkdownBlock } from '../parse-markdown/index.ts';
import type { CommentBlockOptions, CommentSyntax } from '../types/index.ts';
import { util } from 'prettier';
import maskInlineTags from '../inline-tags/index.ts';
import parseMarkdown, { isLiteralBlock } from '../parse-markdown/index.ts';

export type CommentUnit =
	| string
	| {
			continuation: string;
			parts: string[];
	  };

type CommentSource = {
	blocks: MarkdownBlock[];
	/**
	 * Lines that continue a Markdown code span.
	 */
	codeContinuations: ReadonlySet<number>;
	/**
	 * The Markdown source of each line, without the comment marker.
	 */
	contents: ReadonlyArray<string>;
	/**
	 * Whether the first line has a prefix, such as a documentation tag.
	 */
	hasLeadingText: boolean;
	/**
	 * Lines that continue inline markup from the preceding line.
	 */
	joined: ReadonlySet<number>;
	lines: ReadonlyArray<string>;
	/**
	 * Markdown with inline tags hidden from the parser.
	 */
	markdown: ReadonlyArray<string>;
	/**
	 * Markdown with spaces masked where inline markup must stay together.
	 */
	masked: ReadonlyArray<string>;
	/**
	 * Text for `isLineKept` to check on each line.
	 */
	texts: ReadonlyArray<string>;
	isUnsafeJoin?: (line: string, insideCode: boolean) => boolean;
};

/**
 * Consecutive lines of a paragraph that wrap together.
 */
type Prose = {
	/**
	 * Markdown preceding the first possible break.
	 */
	context: string[];
	/**
	 * Whether a list marker or a documentation tag comes before the text. The
	 * lines below can then have any indentation.
	 */
	hangs: boolean;
	indent: string;
	last: number;
	/**
	 * The indentation or list markers before the text.
	 */
	lead: string;
	lines: string[];
	masked: string;
	text: string;
	type: 'prose';
};

type KeptType = 'directive' | 'kept' | 'verbatim';

type CommentNode =
	| Prose
	| { inList?: boolean; lines: string[]; type: KeptType }
	| { type: 'empty' };

const DIVIDER_PATTERN = /^[-=]+[ \t]*$/;

const EMPTY_NODE: CommentNode = { type: 'empty' };

// An inline tag counts as one word, so a `$$` after whitespace can still be
// inside the tag. A backtick fence can’t have a backtick in its info string,
// even after `U+2028` or `U+2029`.
const FENCE_PATTERN = /^(?:\$\$(?![^ \t\n\r]*\$\$)|`{3,}(?![^\n\r]*`)|~{3,})/;

const HARD_BREAK_PATTERN = /(?: {2,}|(?<!\\)(?:\\\\)*\\)$/;

// Words and bare numbers can’t interrupt a Markdown paragraph.
const PLAIN_LINE_PATTERN = /^(?:\p{L}[\p{L}\p{N} '’.,!?-]*|\p{N}+)$/u;

// Three or more identical markers on their own line can form a thematic break
// even with spaces between them.
const SPACED_THEMATIC_BREAK_PATTERN =
	/(?:^|[ \t])([*_-])(?=\1*[ \t]+\1)(?:[ \t]*\1){2,}(?=[ \t]|$)/;

// Wrapping can put a delimiter row below a header containing `|`. Each cell
// must end at whitespace, a pipe, or the end of the line, so `--yaml` is safe.
const TABLE_BREAK_PATTERN =
	/[ \t](?:\|[ \t]*:?-+:?(?=[ \t|]|$)|:?-+:?[ \t]*\||(?::-+:?|-+:)(?=[ \t]|$))/;

// A one-column table header needs no pipe.
const TABLE_CELL_PATTERN = /^\|?[ \t]*:?-+:?[ \t]*\|?$/;

const UNSAFE_LINE_START_PATTERN =
	/^(?:>|\{[%{]|(?:#{1,6}|[*+-]|\*{3,}|\d+[).]|_{3,})$)/;

/**
 * Formats one comment block without its indentation.
 */
export default function formatCommentBlock(
	lines: ReadonlyArray<string>,
	options: CommentBlockOptions
): string[] {
	const fits = (line: string) =>
		getLineWidth(options.indentation + line, options.tabWidth) <=
		options.printWidth;
	return getCommentUnits(lines, options.syntax, { fits }).flatMap((unit) =>
		typeof unit === 'string'
			? unit
			: unit.parts.map((part, index) =>
					index === 0 ? part : unit.continuation + part
				)
	);
}

/**
 * Separates verbatim lines from paragraphs with safe break points. The caller
 * chooses the breaks at the indentation where the paragraph prints.
 */
export function getCommentUnits(
	lines: ReadonlyArray<string>,
	syntax: CommentSyntax,
	{
		fits,
		isUnsafeJoin,
	}: {
		isUnsafeJoin?: CommentSource['isUnsafeJoin'];
		fits?: (line: string) => boolean;
	} = {}
): CommentUnit[] {
	if (lines.some((line) => syntax.isBlockKept(line))) {
		return [...lines];
	}

	const read = (input: ReadonlyArray<string>) => ({
		...readComment(input, syntax),
		isUnsafeJoin,
	});
	const source = read(lines);
	const original = selectNodes(source, syntax);
	const initial = separateDirectives(original);
	let { nodes } = initial;

	// A blank line can end a list, start a paragraph in a list item, or turn
	// indented directives into code blocks. Check directive boundaries with the
	// new spacing before wrapping prose.
	if (initial.addedSeparator) {
		const separated = nodes.flatMap((node) =>
			node.type === 'empty' ? syntax.marker : node.lines
		);
		const spaced = read(separated);
		// If a separator would break a list, leave its directives in place.
		// Still normalize blank lines and separate unrelated directives.
		const selected = keepsListBlocks(source, spaced)
			? selectNodes(spaced, syntax)
			: original.map((node): CommentNode =>
					node.type === 'directive' && node.inList
						? { lines: node.lines, type: 'kept' }
						: node
				);

		({ nodes } = separateDirectives(selected));
	}

	return nodes.flatMap<CommentUnit>((node) => {
		if (node.type === 'empty') {
			return syntax.marker;
		}

		if (node.type !== 'prose') {
			return node.lines;
		}

		// Keep the paragraph intact. Depending on the reader, a tab after the
		// marker can separate it from prose or indent a code block.
		if (
			syntax.tabSeparator &&
			node.lines[0]!.startsWith(`${syntax.marker}\t`)
		) {
			return node.lines;
		}

		const prefix = toCommentLine(node.lead, syntax);
		const continuation = toCommentLine(node.indent, syntax);
		return (
			wrapProse(node, { continuation, prefix }, syntax, fits) ??
			node.lines
		);
	});
}

/**
 * Wraps the leading paragraph after a prefix. `contents` holds the Markdown for
 * each original line without the prefix or continuation indent. The result
 * replaces lines zero through `last`, inclusive.
 */
export function formatLeadingParagraph(
	lines: ReadonlyArray<string>,
	syntax: CommentSyntax,
	{
		codeSpanMargin,
		contents,
		continuation,
		prefix,
	}: {
		codeSpanMargin?: string;
		contents: ReadonlyArray<string>;
		continuation: string;
		prefix: string;
	}
): { last: number; unit: Exclude<CommentUnit, string> } | undefined {
	const source = readComment(lines, syntax, contents);
	const [block] = source.blocks;

	// Prose can start just below a separator. A list that starts on a later
	// line keeps its own indentation.
	if (
		block?.type !== 'paragraph' ||
		(block.first > 0 && block.listPrefix !== '') ||
		block.first > (contents[0] === '' ? 1 : 0)
	) {
		return undefined;
	}

	const [prose] = selectProse(source, block, syntax);

	if (prose?.type !== 'prose') {
		return undefined;
	}

	// A continued code span can contain literal whitespace beyond the original
	// margin. Check both source offsets and Markdown columns.
	for (const index of source.codeContinuations) {
		const line = lines[index]!;
		const margin = line.slice(0, line.length - contents[index]!.length);

		if (
			index <= prose.last &&
			(codeSpanMargin === undefined ||
				margin.length > codeSpanMargin.length ||
				getLineWidth(margin, 4) > getLineWidth(codeSpanMargin, 4))
		) {
			return undefined;
		}
	}

	// Keep a list marker and its first word together.
	const unit = wrapProse(
		prose,
		{ continuation, prefix: prefix + prose.lead.trimStart() },
		syntax
	);
	return unit && { last: prose.last, unit };
}

/**
 * Wraps prose after a first-line prefix. Returns `undefined` if wrapping could
 * change the meaning.
 */
function wrapProse(
	{ context, indent, lead, lines, masked, text }: Prose,
	{ continuation, prefix }: { continuation: string; prefix: string },
	syntax: CommentSyntax,
	fits?: (line: string) => boolean
): Exclude<CommentUnit, string> | undefined {
	const unit = getCommentParagraph(text, prefix, continuation, syntax, {
		fits,
		masked,
	});
	const { parts } = unit;
	const starts = parts.map((part, index) =>
		index === 0 ? part : continuation + part
	);

	// With final line breaks, text that stays the same needs no check.
	if (fits && starts.join('\n') === lines.join('\n')) {
		return unit;
	}

	// A line that stays as written above the paragraph can become a heading or
	// a table header if the first break leaves a delimiter below it.
	const first = parts[0]!.slice(prefix.length);
	return !DIVIDER_PATTERN.test(first) &&
		!TABLE_CELL_PATTERN.test(first) &&
		!SPACED_THEMATIC_BREAK_PATTERN.test(lead + text) &&
		isParagraph([first, ...parts.slice(1)], lead, indent, context) &&
		syntax.isUnsafeReflow?.(
			fits ? starts : [...starts, parts.join(' ')]
		) !== true
		? unit
		: undefined;
}

/**
 * Finds the lines where a directive is literal text.
 */
export function findLiteralBlockLines(
	lines: ReadonlyArray<string>,
	syntax: CommentSyntax
): Set<number> {
	const { blocks, joined } = readMarkdown(lines, syntax);
	const literal = getLiteralLines(blocks);

	// A directive at the start of a line can be part of an inline tag or
	// Markdown span that began on an earlier line.
	for (const index of joined) {
		literal.add(index);
	}

	for (const { spans } of blocks) {
		for (const { end, start, type } of spans) {
			// Inline math can span ordinary identifiers such as `$$props`.
			if (type === 'inlineMath') {
				continue;
			}

			for (let index = start.line + 1; index <= end.line; index += 1) {
				literal.add(index);
			}
		}
	}

	return literal;
}

/**
 * Parses the comment or just the tag description as Markdown.
 */
function readMarkdown(
	lines: ReadonlyArray<string>,
	{ isDirectiveTag, marker, tabSeparator }: CommentSyntax,
	description?: ReadonlyArray<string>
) {
	const markerPattern = getMarkerPattern(marker);
	const contents =
		description ??
		lines.map((line) => {
			const text = line.replace(markerPattern, '');
			return tabSeparator && text.startsWith('\t')
				? text.slice(1)
				: text.replace(/^ (?! *\t)/, '');
		});

	// A directive like a TypeScript triple-slash reference takes precedence
	// over an HTML block. Keep source columns intact inside inline tags.
	const joined = new Set<number>();
	const markdown = maskInlineTags(contents, joined);
	const blocks = parseMarkdown(
		markdown.map((content, index) =>
			isDirectiveTag?.(lines[index]!) === true ? '' : content
		)
	);
	return { blocks, contents, joined, markdown };
}

/**
 * Marks spaces and line breaks that must stay inside inline markup.
 */
function readComment(
	lines: ReadonlyArray<string>,
	syntax: CommentSyntax,
	description?: ReadonlyArray<string>
): CommentSource {
	const { blocks, contents, joined, markdown } = readMarkdown(
		lines,
		syntax,
		description
	);
	const codeContinuations = new Set<number>();
	const masked = [...markdown];

	for (const { spans } of blocks) {
		for (const { end, start, type } of spans) {
			for (let index = start.line; index <= end.line; index += 1) {
				const line = masked[index]!;
				const from = index === start.line ? start.column : 0;
				const to = index === end.line ? end.column : line.length;

				// The parser reads prose between two mentions of `$$` as inline
				// math. Allow breaks at single spaces and existing line breaks.
				const mask =
					type === 'inlineMath'
						? line
								.slice(from, to)
								.replaceAll(/[ \t]{2,}|\t/g, (space) =>
									'x'.repeat(space.length)
								)
						: 'x'.repeat(to - from);
				masked[index] = line.slice(0, from) + mask + line.slice(to);

				if (index !== start.line && type !== 'inlineMath') {
					joined.add(index);

					if (type === 'inlineCode') {
						codeContinuations.add(index);
					}
				}
			}
		}
	}

	const literalLines = getLiteralLines(blocks);
	const texts = contents.map((content, index) =>
		literalLines.has(index) ? '' : content.replace(/^[ \t]+/, '')
	);

	return {
		blocks,
		codeContinuations,
		contents,
		hasLeadingText: description !== undefined,
		joined,
		lines,
		markdown,
		masked,
		texts,
	};
}

/**
 * Selects the prose to wrap from the comment’s paragraphs. Every other line
 * stays as written.
 */
function selectNodes(
	source: CommentSource,
	syntax: CommentSyntax
): CommentNode[] {
	const { blocks, contents, lines } = source;
	const { preserveFrom = Number.POSITIVE_INFINITY } = syntax;
	const nodes: CommentNode[] = [];
	let next = 0;

	const selectBetweenBlocks = (end: number) => {
		for (; next < end; next += 1) {
			nodes.push(
				next < preserveFrom && contents[next]!.trim() === ''
					? EMPTY_NODE
					: {
							lines: [lines[next]!],
							type: getKeptType(source, next, syntax) ?? 'kept',
						}
			);
		}
	};

	for (const [index, block] of blocks.entries()) {
		let { last } = block;

		selectBetweenBlocks(block.first);

		// Blank lines separate blocks. If an unclosed fence reaches the end of
		// the comment, its trailing blank lines are part of the code.
		while (
			last > block.first &&
			last < lines.length - 1 &&
			contents[last]!.trim() === ''
		) {
			last -= 1;
		}

		if (block.type === 'paragraph') {
			nodes.push(
				...selectProse(source, block, syntax, blocks[index - 1])
			);
		} else {
			nodes.push({
				lines: lines.slice(block.first, last + 1),
				type: isLiteralBlock(block) ? 'verbatim' : 'kept',
			});
		}

		next = last + 1;
	}

	selectBetweenBlocks(lines.length);
	return nodes;
}

/**
 * Splits a paragraph at protected lines. Lines that share an inline span must
 * either wrap together or all stay as written.
 */
function selectProse(
	source: CommentSource,
	block: MarkdownBlock,
	syntax: CommentSyntax,
	previous?: MarkdownBlock
): CommentNode[] {
	const { contents, hasLeadingText, joined, lines, masked, texts } = source;
	const nodes: CommentNode[] = [];

	// Joining lines can change HTML attributes, link titles, or image titles.
	if (
		block.spans.some(
			({ end, start, type }) =>
				start.line !== end.line &&
				type !== 'inlineCode' &&
				type !== 'inlineMath'
		)
	) {
		return [
			{
				lines: lines.slice(block.first, block.last + 1),
				type: 'verbatim',
			},
		];
	}

	// Markdown uses four columns per tab stop regardless of the host’s tab
	// width. A tab after a list marker can span several columns.
	const listWidth = getLineWidth(block.listPrefix, 4);
	let continuation = listWidth;
	let prose: Prose | undefined;

	// Either the header or the delimiter can be on a line that stays as
	// written. Check the whole paragraph before splitting it at those lines.
	const paragraph = source.markdown
		.slice(block.first, block.last + 1)
		.join(' ');
	const pipe = paragraph.indexOf('|');
	const couldCreateTable =
		pipe !== -1 && TABLE_BREAK_PATTERN.test(paragraph.slice(pipe + 1));

	for (let { first } = block; first <= block.last;) {
		let last = first;

		while (last < block.last && joined.has(last + 1)) {
			last += 1;
		}

		const [indent] = /^[ \t]*/.exec(contents[first]!)!;
		const lead =
			first === block.first && block.start
				? contents[first]!.slice(0, block.start)
				: indent;
		const hangs =
			lead.trim() !== '' || (hasLeadingText && first === block.first);

		// After a protected list line, only join lines that share the
		// continuation indent. A directive can start back at the gutter.
		if (prose && !prose.hangs && indent !== prose.indent) {
			prose = undefined;
		}

		const original = lines.slice(first, last + 1);
		let type: KeptType | undefined;
		let text = '';
		let mask = '';

		for (let index = first; index <= last; index += 1) {
			const content = contents[index]!;
			const [whitespace] = /^[ \t]*/.exec(content)!;
			const start = index === first ? lead.length : whitespace.length;
			text += content.slice(start);
			mask += masked[index]!.slice(start);

			// A continuation inside inline markup becomes a space that the word
			// splitter cannot break.
			if (index < last) {
				text += ' ';
				mask += 'x';
			}

			const kept = getKeptType(source, index, syntax);
			const insideCode =
				index > first && source.codeContinuations.has(index);

			// A checkbox may occupy the entire first line of a paragraph.
			if (
				kept !== undefined ||
				block.protectedLines.has(index) ||
				start >= content.length
			) {
				type =
					first === last && kept === 'directive'
						? 'directive'
						: 'kept';

				if (
					syntax.isDirective(texts[index]!) ||
					syntax.isLineKept(texts, index, lines)
				) {
					continuation = 0;
				}
			} else if (
				couldCreateTable ||
				((insideCode || (index === first && prose !== undefined)) &&
					source.isUnsafeJoin?.(lines[index]!, insideCode) ===
						true) ||
				// A space before a tab can belong to the comment gutter.
				// Removing it can change which tab stop the reader sees.
				(index > first && /^ +\t/.test(whitespace)) ||
				// Extra indentation inside a code span is literal whitespace.
				((index > first || (!hangs && !prose?.hangs)) &&
					getLineWidth(whitespace, 4) > continuation)
			) {
				type = 'verbatim';
			}
		}

		if (!type && !hangs && !prose?.hangs) {
			// Joining lines or collapsing spaces can form a directive, as with
			// `c8` followed by `ignore next`.
			const words = `${prose?.text ?? ''} ${text}`
				.replaceAll(/[ \t]+/g, ' ')
				.replaceAll(/^ | $/g, '');

			if (
				syntax.isDirective(words) ||
				syntax.hasLineSensitiveMarker?.(
					toCommentLine(indent + words, syntax)
				) === true ||
				(!prose && syntax.isUnsafeParagraphStart(lines[first]!))
			) {
				type = 'kept';
				continuation = 0;
			} else if (getLineWidth(indent, 4) < listWidth) {
				// A less-indented continuation can escape the list if a break
				// leaves an HTML tag on a line of its own.
				type = 'verbatim';
			}
		}

		if (type) {
			nodes.push({ inList: listWidth > 0, lines: original, type });
			prose = undefined;
		} else if (prose) {
			prose.text += ` ${text}`;
			prose.masked += ` ${mask}`;
			prose.last = last;
			prose.lines.push(...original);
		} else {
			// A break can complete markup on a retained line or in the
			// preceding block. Check list text relative to the item.
			let context: string[] = [];

			if (first > block.first) {
				const line = source.markdown[first - 1]!;
				context = [
					first - 1 === block.first
						? line.slice(block.start)
						: line.trimStart(),
				];
			} else if (previous?.type === 'definition') {
				context = source.markdown
					.slice(previous.first, first)
					.map((line, index) =>
						index === 0
							? line.slice(previous.start)
							: line.trimStart()
					);
			} else if (!listWidth && previous?.type === 'paragraph') {
				context = source.markdown.slice(previous.first, first);
			}

			prose = {
				context,
				hangs,
				indent: hangs
					? block.listPrefix.replaceAll(/\S/g, ' ')
					: indent,
				last,
				lead,
				lines: original,
				masked: mask,
				text,
				type: 'prose',
			};
			nodes.push(prose);
		}

		first = last + 1;
	}

	return nodes;
}

/**
 * Classifies lines that must stay separate from the surrounding prose.
 */
function getKeptType(
	{ contents, lines, texts }: CommentSource,
	index: number,
	syntax: CommentSyntax
): KeptType | undefined {
	const text = contents[index]!.replace(/^[ \t]+/, '');

	// Keep comment dividers separate so the prose below can wrap independently.
	if (
		index >= (syntax.preserveFrom ?? Number.POSITIVE_INFINITY) ||
		DIVIDER_PATTERN.test(text) ||
		syntax.isLineKept(texts, index, lines) ||
		syntax.hasLineSensitiveMarker?.(lines[index]!) === true
	) {
		return 'kept';
	}

	return syntax.isDirective(text) ? 'directive' : undefined;
}

function getLiteralLines(blocks: ReadonlyArray<MarkdownBlock>): Set<number> {
	return new Set(
		blocks
			.filter(isLiteralBlock)
			.flatMap(({ first, last }) => getRange(first, last))
	);
}

function getRange(first: number, last: number): number[] {
	return Array.from(
		{ length: last - first + 1 },
		(_, index) => first + index
	);
}

/**
 * Checks whether wrapped lines still read as one paragraph.
 */
function isParagraph(
	texts: ReadonlyArray<string>,
	lead: string,
	indent: string,
	context: string[]
): boolean {
	// Prettier already identified the paragraph. Without surrounding markup,
	// wrapping plain prose can’t change its Markdown structure.
	if (
		!lead &&
		!indent &&
		context.length === 0 &&
		texts.every((line) => PLAIN_LINE_PATTERN.test(line))
	) {
		return true;
	}

	const masked = maskInlineTags(texts);

	if (context.length > 0) {
		const last = parseMarkdown([...context, ...masked]).at(-1);

		if (last?.type !== 'paragraph' || last.first > context.length) {
			return false;
		}
	}

	// Check the item relative to its parent. Without the parent list, its outer
	// indentation could make the parser read the item as code.
	const marker = lead.trimStart();
	const continuation = indent.slice(lead.length - marker.length);
	const [block] = parseMarkdown(
		marker
			? masked.map(
					(text, index) =>
						(index === 0 ? marker : continuation) + text
				)
			: masked
	);
	return (
		block?.type === 'paragraph' &&
		block.listPrefix.length === continuation.length &&
		// Collapsing spaces can create a checkbox after the list marker.
		block.start === marker.length &&
		block.first === 0 &&
		block.last === texts.length - 1
	);
}

// Separating a directive can split a paragraph. It must not turn a nested list
// or a fenced example into code outside the list.
function keepsListBlocks(
	source: CommentSource,
	spaced: CommentSource
): boolean {
	// A continuation paragraph can follow the directive out of the list. Keep
	// the item markers and the other blocks nested under them.
	const items = source.blocks.filter(
		({ first, listPrefix, type }) =>
			listPrefix &&
			(type !== 'paragraph' ||
				source.contents[first]!.startsWith(listPrefix))
	);
	let index = 0;

	for (const block of spaced.blocks) {
		const item = items[index];

		if (
			item &&
			item.type === block.type &&
			item.listPrefix === block.listPrefix &&
			source.contents[item.first] === spaced.contents[block.first]
		) {
			index += 1;
		}
	}
	return index === items.length;
}

/**
 * Trims and collapses blank lines. Adds blank lines around groups of directives
 * except next to `kept` lines.
 */
function separateDirectives(nodes: CommentNode[]): {
	addedSeparator: boolean;
	nodes: CommentNode[];
} {
	const result: CommentNode[] = [];
	let addedSeparator = false;
	let blank = false;

	for (const node of nodes) {
		if (node.type === 'empty') {
			blank = true;
			continue;
		}

		const previous = result.at(-1);
		const separateDirective =
			previous?.type !== 'kept' &&
			node.type !== 'kept' &&
			(previous?.type === 'directive') !== (node.type === 'directive');

		if (previous && (blank || separateDirective)) {
			result.push(EMPTY_NODE);
			addedSeparator ||= !blank;
		}

		result.push(node);
		blank = false;
	}

	// Removing every line can leave a stray blank line that a later formatting
	// pass collapses.
	return { addedSeparator, nodes: result.length > 0 ? result : [EMPTY_NODE] };
}

/**
 * Keeps words together when a break would create markup or a directive.
 */
function getCommentParagraph(
	text: string,
	prefix: string,
	continuation: string,
	syntax: CommentSyntax,
	{
		fits,
		masked,
	}: {
		masked: string;
		fits?: (line: string) => boolean;
	}
): Exclude<CommentUnit, string> {
	const markerPattern = getMarkerPattern(syntax.marker);
	const words = masked
		.matchAll(/[^ \t]+/g)
		.map(({ 0: word, index }) => text.slice(index, index + word.length))
		.toArray();

	const parts: string[] = [];
	const lastWordIndex = words.findLastIndex((word) => word.trim() !== '');
	let line = prefix + words[0]!;

	for (const [index, word] of words.entries().drop(1)) {
		// A break can start markup or a directive on the next line. It can also
		// leave a marker like `prettier-ignore` alone on the current line.
		if (
			fits?.(`${line} ${word}`) === true ||
			HARD_BREAK_PATTERN.test(line) ||
			syntax.isBlockKept(line) ||
			syntax.isDirective(
				line.replace(markerPattern, '').replace(/^[ \t]*/, '')
			) ||
			FENCE_PATTERN.test(word) ||
			UNSAFE_LINE_START_PATTERN.test(word) ||
			syntax.isUnsafeLineStart(word, index === lastWordIndex)
		) {
			line += ` ${word}`;
		} else {
			parts.push(
				parts.length === 0 ? line : line.slice(continuation.length)
			);
			line = continuation + word;
		}
	}

	parts.push(parts.length === 0 ? line : line.slice(continuation.length));
	return { continuation, parts };
}

/**
 * Adds the comment marker while preserving a tab after it.
 */
export function toCommentLine(
	text: string,
	{ marker }: Pick<CommentSyntax, 'marker'>
): string {
	return /^ *\t/.test(text) ? `${marker}${text}` : `${marker} ${text}`;
}

/**
 * Returns a pattern for the marker that starts a comment line. Slash and
 * asterisk gutters can repeat, while a shell comment begins with one `#`.
 */
function getMarkerPattern(marker: string): RegExp {
	if (marker === '#') {
		return /^#/;
	}

	return new RegExp(
		`^${RegExp.escape(marker)}${RegExp.escape(marker.at(-1)!)}*`
	);
}

/**
 * Measures a line in columns, advancing each tab to the next tab stop.
 */
function getLineWidth(line: string, tabWidth: number): number {
	let width = 0;

	for (const [index, segment] of line.split('\t').entries()) {
		if (index > 0) {
			width += tabWidth - (width % tabWidth);
		}

		width += util.getStringWidth(segment);
	}

	return width;
}
