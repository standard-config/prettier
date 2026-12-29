import type { CommentBlockOptions, CommentSyntax } from '../types/index.ts';
import { util } from 'prettier';

export type CommentUnit =
	| string
	| {
			continuation: string;
			parts: string[];
	  };

export type CommentLayout = Omit<
	CommentBlockOptions,
	'indentation' | 'printWidth'
>;

type BlockNode =
	| {
			continuation: string;
			lines: string[];
			prefix: string;
			texts: string[];
			type: 'item';
	  }
	| {
			continuation?: string;
			lines: string[];
			texts: string[];
			type: 'paragraph';
			words: string;
	  }
	| { line: string; type: 'directive' | 'kept' | 'verbatim' }
	| { type: 'empty' };

const EMPTY_NODE: BlockNode = { type: 'empty' };

// A backtick fence can’t have a backtick in its info string, even after
// `U+2028` or `U+2029`.
export const FENCE_PATTERN = /^(?:`{3,}(?![^\n\r]*`)|~{3,})/;

const HARD_BREAK_PATTERN = /(?: {2,}|(?<!\\)(?:\\\\)*\\)$/;

const HTML_BLOCK_TAG_PATTERN =
	/^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[ \t>]|\/>|$)/i;

const HTML_COMPLETE_TAG_PATTERN =
	/^(?:<\/[A-Za-z][\w-]*[ \t]*>|<[A-Za-z][\w-]*(?:[ \t]+[A-Za-z_:][\w.:-]*(?:[ \t]*=[ \t]*(?:"[^"]*"|'[^']*'|[^ \t"'=<>`]+))?)*[ \t]*\/?>)[ \t]*$/;

// CommonMark HTML block types 1–5 end at a delimiter rather than a blank line.
const HTML_DELIMITERS: ReadonlyArray<readonly [RegExp, RegExp]> = [
	[
		/^<(?:pre|script|style|textarea)(?=[ \t>]|$)/i,
		/<\/(?:pre|script|style|textarea)>/i,
	],
	[/^<!--/, /-->/],
	[/^<\?/, /\?>/],
	[/^<![A-Z]/i, />/],
	[/^<!\[CDATA\[/, /\]\]>/],
];

// A backslash followed by `U+2028` or `U+2029` is still inside the link label.
const LINK_DEFINITION_PATTERN = /^\[(?:\\[^\n\r]|[^[\]\\])+\]:[ \t]*/;

export const LIST_MARKER_PATTERN = /^([*+-]|\d+[).])(?:[ \t]+|$)/;

export const MARKDOWN_LIST_MARKER_PATTERN = /^([*+-]|\d{1,9}[).])(?:[ \t]+|$)/;

const MARKDOWN_SINGLE_LINE_PATTERN =
	/^(?:#{1,6}(?=[ \t]|$)|>|(?:-{2,}|=+)[ \t]*$)/;

const SETEXT_UNDERLINE_PATTERN = /^(?:-{2,}|=+)[ \t]*$/;

export const TABLE_DELIMITER_PATTERN =
	/^(?=.*\|)\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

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
	return getCommentUnits(lines, options, fits).flatMap((unit) =>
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
	options: CommentLayout,
	fits?: (line: string) => boolean
): CommentUnit[] {
	if (lines.some((line) => options.syntax.isBlockKept(line))) {
		return [...lines];
	}

	const nodes = separateNodes(parseNodes(lines, options));
	const { syntax } = options;
	const markerPattern = getMarkerPattern(syntax.marker);

	return nodes.flatMap<CommentUnit>((node) => {
		if (!('lines' in node)) {
			return node.type === 'empty' ? syntax.marker : node.line;
		}

		const continuation = node.continuation ?? `${syntax.marker} `;
		const prefix = node.type === 'item' ? node.prefix : continuation;
		const unit = getCommentParagraph(
			node.texts.join(' '),
			prefix,
			continuation,
			syntax,
			fits
		);
		const starts = unit.parts.map((part, index) =>
			index === 0 ? part : continuation + part
		);

		if (
			isUnsafeMarkdownReflow(
				starts.map((line, index) =>
					index === 0
						? line.slice(prefix.length)
						: line.replace(markerPattern, '')
				)
			) ||
			syntax.isUnsafeReflow?.(
				fits ? starts : [...starts, unit.parts.join(' ')]
			)
		) {
			return node.lines;
		}

		return unit;
	});
}

/**
 * Finds code fences and raw HTML blocks, including blocks nested in list items.
 * Skips `canOpenListItem` on lines that continue or close an open block.
 */
export function findLiteralBlockLines(
	lines: ReadonlyArray<string>,
	{ isDirectiveTag, marker }: CommentSyntax,
	canOpenListItem?: (index: number) => boolean
): Set<number> {
	const markerPattern = getMarkerPattern(marker);
	const listMarkerPattern = canOpenListItem
		? MARKDOWN_LIST_MARKER_PATTERN
		: LIST_MARKER_PATTERN;
	const itemIndentations = [0];
	const literalLines = new Set<number>();
	let block:
		| { end: RegExp; indentation: number; kind: 'fence' | 'html' }
		| undefined;
	let inParagraph = false;
	let lastIndented = -1;

	for (const [index, line] of lines.entries()) {
		const content = line.replace(markerPattern, '').replace(/^ /, '');
		const text = content.replace(/^[ \t]*/, '');
		const indentation = getLineWidth(
			content.slice(0, content.length - text.length),
			4
		);

		if (block && (text === '' || indentation >= block.indentation)) {
			literalLines.add(index);

			// In a list, measure the closing fence’s three-column limit from
			// the start of the item’s content.
			const closes =
				block.kind === 'html'
					? block.end.test(content)
					: indentation - block.indentation <= 3 &&
						block.end.test(text);

			if (closes) {
				block = undefined;
			}

			continue;
		}

		block = undefined;

		if (text.startsWith('<') && isDirectiveTag?.(line)) {
			inParagraph = false;
			itemIndentations.length = 1;
			continue;
		}

		// Unindented prose can continue a list item. A standalone tag below the
		// item’s indentation can instead start a separate HTML block.
		let htmlBlockEnd = getHTMLBlockEnd(
			text,
			!inParagraph || indentation < itemIndentations.at(-1)!
		);

		if (
			text !== '' &&
			(!inParagraph ||
				listMarkerPattern.test(text) ||
				FENCE_PATTERN.test(text) ||
				htmlBlockEnd !== undefined ||
				MARKDOWN_SINGLE_LINE_PATTERN.test(text))
		) {
			while (indentation < itemIndentations.at(-1)!) {
				itemIndentations.pop();
			}
		}

		let itemIndentation = itemIndentations.at(-1)!;
		const canOpenBlock = indentation - itemIndentation < 4;
		let blockText = text;

		if (canOpenListItem?.(index) !== false && canOpenBlock) {
			let width = 0;

			for (;;) {
				const marker = listMarkerPattern.exec(blockText);

				if (!marker || marker[0] === marker[1]) {
					break;
				}

				width = getLineWidth(marker[0], 4, width);
				itemIndentation = indentation + width;
				itemIndentations.push(itemIndentation);
				blockText = blockText.slice(marker[0].length);
			}
		}

		// Blank lines between indented code lines belong to the code.
		if (text !== '') {
			if (!canOpenBlock && lastIndented !== -1) {
				for (let blank = lastIndented + 1; blank < index; blank++) {
					literalLines.add(blank);
				}
			}

			lastIndented = canOpenBlock || inParagraph ? -1 : index;
		}

		if (blockText !== text) {
			htmlBlockEnd = getHTMLBlockEnd(blockText, true);
		}

		if (canOpenBlock && htmlBlockEnd) {
			// An HTML block can start and end on the same line.
			if (!htmlBlockEnd.test(blockText)) {
				block = {
					end: htmlBlockEnd,
					indentation: itemIndentation,
					kind: 'html',
				};
			}

			literalLines.add(index);
			inParagraph = false;
			continue;
		}

		// A fence can open a list item, even a nested one.
		const fence = canOpenBlock && FENCE_PATTERN.exec(blockText)?.[0];

		if (fence) {
			block = {
				end: new RegExp(`^${fence[0]!}{${fence.length},}[ \\t]*$`),
				indentation: itemIndentation,
				kind: 'fence',
			};
			literalLines.add(index);
			inParagraph = false;
			continue;
		}

		inParagraph =
			blockText !== '' &&
			!MARKDOWN_SINGLE_LINE_PATTERN.test(blockText) &&
			!LINK_DEFINITION_PATTERN.test(blockText) &&
			(canOpenBlock || inParagraph);
	}

	return literalLines;
}

/**
 * Returns the closing pattern for a Markdown HTML block that can start here.
 */
function getHTMLBlockEnd(
	text: string,
	canStartTypeSeven: boolean
): RegExp | undefined {
	if (!text.startsWith('<')) {
		return undefined;
	}

	return (
		HTML_DELIMITERS.find(([start]) => start.test(text))?.[1] ??
		(HTML_BLOCK_TAG_PATTERN.test(text) ||
		(canStartTypeSeven && HTML_COMPLETE_TAG_PATTERN.test(text))
			? /^[ \t]*$/
			: undefined)
	);
}

/**
 * Keeps line breaks that carry Markdown structure or inline formatting.
 */
export function isMarkdownLineKept(line: string): boolean {
	const text = line.trimStart();

	return (
		HARD_BREAK_PATTERN.test(line) ||
		LINK_DEFINITION_PATTERN.test(text) ||
		MARKDOWN_SINGLE_LINE_PATTERN.test(text)
	);
}

/**
 * Checks whether reflow starts a block inside an ordinary paragraph.
 */
export function isUnsafeMarkdownReflow(lines: ReadonlyArray<string>): boolean {
	return lines.some((line, index) => {
		const text = line.trimStart();

		return (
			FENCE_PATTERN.test(text) ||
			getHTMLBlockEnd(text, index === 0) !== undefined ||
			LINK_DEFINITION_PATTERN.test(text) ||
			SETEXT_UNDERLINE_PATTERN.test(text)
		);
	});
}

/**
 * Checks for a pipe outside code spans and inline tags.
 */
export function hasPipeOutsideInlineMarkup(text: string): boolean {
	if (!text.includes('|')) {
		return false;
	}

	const findEnd = createInlineSpanEndFinder(text);

	for (let index = 0; index < text.length; index += 1) {
		if (text[index] === '|') {
			return true;
		}

		const end = findEnd(index);

		if (end !== -1) {
			index = end;
		}
	}

	return false;
}

/**
 * Returns line ranges of multi-line code spans in a paragraph, joining ranges
 * where two spans share a line.
 */
export function findMultilineCodeSpanRanges(
	text: string
): Array<[number, number]> {
	const spans: Array<[number, number]> = [];
	const findEnd = createInlineSpanEndFinder(text);
	let line = 0;
	let nextLine = text.indexOf('\n');

	for (let index = 0; index < text.length; index += 1) {
		const end = findEnd(index);
		const startLine = line;

		while (nextLine !== -1 && nextLine <= Math.max(index, end)) {
			line += 1;
			nextLine = text.indexOf('\n', nextLine + 1);
		}

		if (end !== -1) {
			if (text[index] === '`' && startLine !== line) {
				const previous = spans.at(-1);

				if (previous?.[1] === startLine) {
					previous[1] = line;
				} else {
					spans.push([startLine, line]);
				}
			}

			index = end;
		}
	}

	return spans;
}

/**
 * Finds breaks that preserve indentation or prevent reflow from creating
 * directives or Markdown list items.
 */
export function findReflowBoundaryLines(
	lines: ReadonlyArray<string>,
	options: CommentLayout
): Set<number> {
	const boundaries = new Set<number>();
	parseNodes(lines, options, boundaries);
	return boundaries;
}

/**
 * Reads comment lines into paragraphs, list items, and lines kept as written,
 * such as those in code fences.
 */
function parseNodes(
	lines: ReadonlyArray<string>,
	{ getMarkdownBlock, keepCodeSpanLine, syntax }: CommentLayout,
	boundaries?: Set<number>
): BlockNode[] {
	const { marker } = syntax;
	const markerPattern = getMarkerPattern(marker);
	const nodes: BlockNode[] = [];
	const literalLines = getMarkdownBlock
		? undefined
		: findLiteralBlockLines(lines, syntax);
	const isLiteral = (index: number) =>
		getMarkdownBlock?.(index) === 'literal' ||
		literalLines?.has(index) === true;
	const texts = lines.map((line, index) =>
		isLiteral(index)
			? ''
			: line.replace(markerPattern, '').replace(/^[ \t]*/, '')
	);
	let openNode: Extract<BlockNode, { texts: string[] }> | undefined;
	let keptItemContinuation: string | undefined;
	let inTable = false;

	for (const [index, line] of lines.entries()) {
		const previousContinuation = keptItemContinuation;
		keptItemContinuation = undefined;
		const rest = line.replace(markerPattern, '');
		const [indentation] = /^[ \t]*/.exec(rest)!;
		const text = rest.slice(indentation.length);
		const linePrefix = marker + indentation;

		// A list item can contain a table header. In the delimiter and body
		// rows, a list marker starts a new item instead.
		const nextText = texts[index + 1] ?? '';
		inTable =
			marker !== '*' &&
			((inTable && !LIST_MARKER_PATTERN.test(text)) ||
				(TABLE_DELIMITER_PATTERN.test(nextText) &&
					!LIST_MARKER_PATTERN.test(nextText))) &&
			!MARKDOWN_SINGLE_LINE_PATTERN.test(text) &&
			hasPipeOutsideInlineMarkup(texts[index]!);

		// Keep literal lines as written. An empty one already separates the
		// block from a following directive.
		if (isLiteral(index)) {
			nodes.push({ line, type: text === '' ? 'kept' : 'verbatim' });
			openNode = undefined;
			continue;
		}

		if (text === '') {
			nodes.push(EMPTY_NODE);
			openNode = undefined;
			continue;
		}

		const markerMatch = (
			getMarkdownBlock
				? MARKDOWN_LIST_MARKER_PATTERN
				: LIST_MARKER_PATTERN
		).exec(text);
		const listMarker =
			getMarkdownBlock && getMarkdownBlock(index) !== 'item'
				? null
				: markerMatch;
		const keepLine = inTable || syntax.isLineKept(texts, index, lines);
		const itemText = text.slice(listMarker?.[0].length ?? 0);
		const isBlockItem =
			listMarker !== null &&
			(listMarker[0].length - listMarker[1]!.length > 4 ||
				MARKDOWN_LIST_MARKER_PATTERN.test(itemText) ||
				isMarkdownLineKept(itemText));

		// Joining text onto a genuine empty item would give it a body.
		if (getMarkdownBlock && listMarker?.[0].length === text.length) {
			nodes.push({ line, type: 'kept' });
			openNode = undefined;
			continue;
		}

		// A kept code span can still start or continue a list item.
		if (
			keepLine ||
			isMarkdownLineKept(rest) ||
			isBlockItem ||
			keepCodeSpanLine?.(index) === true ||
			syntax.hasLineSensitiveMarker?.(line)
		) {
			if (!keepLine && !syntax.isDirective(text)) {
				const continuation =
					openNode?.continuation ?? previousContinuation;

				if (listMarker) {
					const padding = listMarker[0].slice(listMarker[1]!.length);

					// Extra padding can begin a Markdown code block.
					if (/^ {1,4}$/.test(padding)) {
						keptItemContinuation = `${linePrefix}${' '.repeat(listMarker[0].length)}`;
					}
				} else if (continuation?.startsWith(linePrefix)) {
					keptItemContinuation = continuation;
				}
			}

			nodes.push({ line, type: 'kept' });
			openNode = undefined;
			continue;
		}

		if (listMarker) {
			const itemIndentation = indentation || ' ';
			const prefix =
				listMarker[0] === listMarker[1]
					? `${listMarker[0]} `
					: listMarker[0];
			openNode = {
				continuation: `${marker}${itemIndentation}${' '.repeat(prefix.length)}`,
				lines: [line],
				prefix: `${marker}${itemIndentation}${prefix}`,
				texts: [text.slice(listMarker[0].length)],
				type: 'item',
			};
			nodes.push(openNode);
			continue;
		}

		const isIndented = indentation.length > 1 || indentation === '\t';

		if (syntax.isDirective(text)) {
			nodes.push({ line, type: 'directive' });
			openNode = undefined;
			continue;
		}

		// An ordinary list item can include lazy continuations, while prose
		// that resumes below a kept line uses the item’s continuation indent.
		if (openNode?.type === 'item') {
			openNode.lines.push(line);
			openNode.texts.push(text);
			continue;
		}

		const isContinuation =
			(openNode?.continuation ?? previousContinuation) === linePrefix;

		if (isIndented && !isContinuation) {
			boundaries?.add(index);
			nodes.push({ line, type: 'verbatim' });
			openNode = undefined;
			continue;
		}

		const words = splitWords(text).join(' ');
		const paragraph =
			openNode?.type === 'paragraph' &&
			(openNode.continuation === undefined || isContinuation)
				? openNode
				: undefined;
		const paragraphWords = paragraph
			? `${paragraph.words} ${words}`
			: words;
		const paragraphPrefix = isContinuation ? linePrefix : `${marker} `;

		// Keep the line as written on its own when joining lines or collapsing
		// spaces would turn the paragraph into a directive, as with `c8`
		// followed by `ignore next`, or `cspell:` followed by `words`.
		if (
			syntax.isDirective(paragraphWords) ||
			syntax.hasLineSensitiveMarker?.(paragraphPrefix + paragraphWords)
		) {
			boundaries?.add(index);
			nodes.push({ line, type: 'kept' });
			openNode = undefined;
			continue;
		}

		if (paragraph) {
			paragraph.lines.push(line);
			paragraph.texts.push(text);
			paragraph.words = paragraphWords;
			continue;
		}

		// A marker separated from its paragraph can start a list item.
		const startsWithLiteralMarker =
			getMarkdownBlock !== undefined && markerMatch !== null;

		if (startsWithLiteralMarker) {
			boundaries?.add(index);
		}

		if (startsWithLiteralMarker || syntax.isUnsafeParagraphStart(line)) {
			nodes.push({ line, type: 'kept' });
			openNode = undefined;
			continue;
		}

		openNode = {
			continuation: isContinuation ? linePrefix : undefined,
			lines: [line],
			texts: [text],
			type: 'paragraph',
			words,
		};
		nodes.push(openNode);
	}

	return nodes;
}

/**
 * Trims and collapses blank lines. Adds blank lines around groups of directives
 * except next to `kept` lines.
 */
function separateNodes(nodes: ReadonlyArray<BlockNode>): BlockNode[] {
	const result: BlockNode[] = [];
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
		}

		result.push(node);
		blank = false;
	}

	// Removing every line can leave a stray blank line that a later formatting
	// pass collapses.
	return result.length > 0 ? result : [EMPTY_NODE];
}

/**
 * Splits text at spaces and tabs outside code spans and inline tags such as
 * `{@link …}`, which stay whole.
 */
function splitWords(text: string): string[] {
	const findEnd = createInlineSpanEndFinder(text);
	const words: string[] = [];
	let word = '';

	for (let index = 0; index < text.length; index += 1) {
		const end = findEnd(index);

		if (end !== -1) {
			word += text.slice(index, end + 1);
			index = end;
			continue;
		}

		const character = text[index]!;

		if (character === ' ' || character === '\t') {
			if (word !== '') {
				words.push(word);
				word = '';
			}

			continue;
		}

		word += character;
	}

	if (word !== '') {
		words.push(word);
	}

	return words;
}

/**
 * Creates a finder for code spans and inline tags. From a given start offset,
 * the finder returns the closing character’s offset or `-1` if neither matches.
 */
function createInlineSpanEndFinder(text: string): (index: number) => number {
	let codeSpanEnds: Map<number, number> | undefined;

	return (index) => {
		const character = text[index];

		if (character === '`') {
			codeSpanEnds ??= findCodeSpanEnds(text);

			return codeSpanEnds.get(index) ?? -1;
		}

		return character === '{' && text[index + 1] === '@'
			? text.indexOf('}', index + 1)
			: -1;
	};
}

/**
 * Maps each possible code span opener to the end of its first matching closer.
 */
function findCodeSpanEnds(text: string): Map<number, number> {
	const ends = new Map<number, number>();
	const starts = new Map<number, number[]>();

	for (const { 0: delimiter, index } of text.matchAll(/`+/g)) {
		const { length } = delimiter;
		const matchingStarts = starts.get(length);

		if (matchingStarts) {
			for (const start of matchingStarts) {
				ends.set(start, index + length - 1);
			}

			matchingStarts.length = 0;
		}

		// Escapes consume a backtick only when checking for an opener.
		let start = index;

		while (text[start - 1] === '\\') {
			start -= 1;
		}

		const escaped = (index - start) % 2;
		const openingLength = length - escaped;

		if (openingLength === 0) {
			continue;
		}

		const opening = index + escaped;
		const pendingStarts = starts.get(openingLength);

		// Several shortened openers can wait for the same full-length closer.
		if (pendingStarts) {
			pendingStarts.push(opening);
		} else {
			starts.set(openingLength, [opening]);
		}
	}

	return ends;
}

/**
 * Keeps words together when a break would create markup or a directive.
 */
export function getCommentParagraph(
	text: string,
	prefix: string,
	continuation: string,
	syntax: CommentSyntax,
	fits?: (line: string) => boolean
): Exclude<CommentUnit, string> {
	const markerPattern = getMarkerPattern(syntax.marker);
	const words = splitWords(text);

	if (words.length === 0) {
		return { continuation, parts: [prefix.trimEnd()] };
	}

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
			LIST_MARKER_PATTERN.test(word) ||
			/^(?:>|#{1,6}$)/.test(word) ||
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
function getLineWidth(line: string, tabWidth: number, start = 0): number {
	let width = start;

	for (const [index, segment] of line.split('\t').entries()) {
		if (index > 0) {
			width += tabWidth - (width % tabWidth);
		}

		width += util.getStringWidth(segment);
	}

	return width;
}
