import type { CommentBlockOptions } from '../types/index.d.ts';
import { util } from 'prettier';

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
	| { isDirective: boolean; line: string; type: 'verbatim' }
	| { line: string; type: 'kept' }
	| { type: 'empty' };

type LastLineReflowCheck = (
	line: string,
	countSourceLines: () => number
) => boolean;

const EMPTY_NODE: BlockNode = { type: 'empty' };
// An opening backtick fence can’t hold a backtick after its marker
const FENCE_PATTERN = /^(?:`{3,}(?!.*`)|~{3,})/;

const HARD_BREAK_PATTERN = /(?: {2,}|(?<!\\)(?:\\\\)*\\)$/;

const HTML_BLOCK_TAG_PATTERN =
	/^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[ \t>]|\/>|$)/i;
const HTML_COMPLETE_TAG_PATTERN =
	/^(?:<\/[A-Za-z][\w-]*[ \t]*>|<[A-Za-z][\w-]*(?:[ \t]+[A-Za-z_:][\w.:-]*(?:[ \t]*=[ \t]*(?:"[^"]*"|'[^']*'|[^ \t"'=<>`]+))?)*[ \t]*\/?>)[ \t]*$/;
// CommonMark HTML block types 1–5 end at a delimiter rather than a blank line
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

const LINK_DEFINITION_PATTERN = /^\[(?:\\.|[^[\]\\])+\]:[ \t]*/;

export const LIST_MARKER_PATTERN = /^([*+-]|\d+[).])(?:[ \t]+|$)/;

const LIST_MARKERS_PATTERN = /^(?:(?:[*+-]|\d+[).])[ \t]+)+/;

export const MARKDOWN_LIST_MARKER_PATTERN = /^([*+-]|\d{1,9}[).])(?:[ \t]+|$)/;

const MARKDOWN_LIST_MARKERS_PATTERN = /^(?:(?:[*+-]|\d{1,9}[).])[ \t]+)+/;

const MARKDOWN_SINGLE_LINE_PATTERN =
	/^(?:#{1,6}(?=[ \t]|$)|>|(?:-{2,}|=+)[ \t]*$)/;
const SETEXT_UNDERLINE_PATTERN = /^(?:-{2,}|=+)[ \t]*$/;

/**
 * Formats one comment block without its indentation. The final-line check can
 * preserve the last paragraph or list item as written.
 */
export default function formatCommentBlock(
	lines: ReadonlyArray<string>,
	options: CommentBlockOptions,
	isUnsafeLastLine?: LastLineReflowCheck
): string[] {
	if (lines.some((line) => options.syntax.isBlockKept(line))) {
		return [...lines];
	}

	const nodes = separateNodes(parseNodes(lines, options));
	const markerPattern = getMarkerPattern(options.syntax.marker);

	return nodes.flatMap((node, index) => {
		const formatted = printNode(node, options);

		return 'lines' in node &&
			(isUnsafeMarkdownReflow(
				formatted.map((line, index) =>
					index === 0 && node.type === 'item'
						? line.slice(node.prefix.length)
						: line.replace(markerPattern, '')
				)
			) ||
				options.syntax.isUnsafeReflow?.(formatted) === true ||
				(index === nodes.length - 1 &&
					isUnsafeLastLine?.(formatted.at(-1)!, () =>
						countLastLineSources(
							node,
							formatted,
							options.syntax.marker
						)
					)))
			? node.lines
			: formatted;
	});
}

/**
 * Finds code fences and raw HTML blocks, including blocks nested in list items.
 * Skips `canOpenListItem` on lines that continue or close an open block.
 */
export function findLiteralBlockLines(
	lines: ReadonlyArray<string>,
	marker: string,
	canOpenListItem?: (index: number) => boolean
): Set<number> {
	const markerPattern = getMarkerPattern(marker);
	const listMarkersPattern = canOpenListItem
		? MARKDOWN_LIST_MARKERS_PATTERN
		: LIST_MARKERS_PATTERN;
	const literalLines = new Set<number>();
	let closingFencePattern: RegExp | undefined;
	let fenceIndentation = 0;
	let htmlEnd: RegExp | undefined;
	let htmlIndentation = 0;
	let inParagraph = false;
	let itemIndentation = 0;

	for (const [index, line] of lines.entries()) {
		const content = line.replace(markerPattern, '').replace(/^ /, '');
		const text = content.replace(/^[ \t]*/, '');
		const indentation = getLineWidth(
			content.slice(0, content.length - text.length),
			4
		);

		if (
			closingFencePattern &&
			(text === '' || indentation >= fenceIndentation)
		) {
			literalLines.add(index);

			if (
				indentation <= fenceIndentation + 3 &&
				closingFencePattern.test(text)
			) {
				closingFencePattern = undefined;
			}

			continue;
		}

		closingFencePattern = undefined;

		if (htmlEnd && (text === '' || indentation >= htmlIndentation)) {
			literalLines.add(index);

			if (htmlEnd.test(content)) {
				htmlEnd = undefined;
			}
			continue;
		}

		htmlEnd = undefined;

		if (text !== '' && indentation < itemIndentation) {
			itemIndentation = 0;
		}

		const canOpenItem = canOpenListItem?.(index) !== false;
		const listPrefix = canOpenItem
			? (listMarkersPattern.exec(text)?.[0] ?? '')
			: '';
		const canOpenBlock = indentation - itemIndentation < 4;
		const blockText = text.slice(listPrefix.length);

		if (canOpenBlock && listPrefix !== '') {
			itemIndentation = indentation + getLineWidth(listPrefix, 4);
		}

		const htmlBlockEnd = canOpenBlock
			? getHTMLBlockEnd(blockText, !inParagraph || listPrefix !== '')
			: undefined;

		if (htmlBlockEnd) {
			literalLines.add(index);
			htmlIndentation = itemIndentation;
			htmlEnd = htmlBlockEnd.test(blockText) ? undefined : htmlBlockEnd;
			inParagraph = false;
			continue;
		}

		// A fence can open a list item, even a nested one
		const [fence] = canOpenBlock
			? (FENCE_PATTERN.exec(blockText) ?? [])
			: [];

		if (fence) {
			literalLines.add(index);
			fenceIndentation = itemIndentation;
			inParagraph = false;
			closingFencePattern = new RegExp(
				`^${fence[0]!}{${fence.length},}[ \\t]*$`
			);
		} else {
			inParagraph =
				blockText !== '' &&
				!MARKDOWN_SINGLE_LINE_PATTERN.test(blockText) &&
				!LINK_DEFINITION_PATTERN.test(blockText) &&
				(canOpenBlock || inParagraph);
		}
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
 * Counts the original lines that supply words to a node’s last rendered line.
 */
function countLastLineSources(
	node: Extract<BlockNode, { texts: string[] }>,
	formatted: ReadonlyArray<string>,
	marker: string
): number {
	if (formatted.length === 1) {
		return node.lines.length;
	}

	const starts: number[] = [];
	const words = splitWords(node.texts.join(' '), starts);
	const prefix = node.continuation ?? `${marker} `;
	let remainingLength = formatted.at(-1)!.length - prefix.length;
	let wordIndex = words.length - 1;

	// The rendered line contains a suffix of the words, separated by spaces
	while (remainingLength > words[wordIndex]!.length) {
		remainingLength -= words[wordIndex]!.length + 1;
		wordIndex -= 1;
	}

	let offset = starts[wordIndex]!;
	const firstSourceIndex = node.texts.findIndex((text) => {
		offset -= text.length + 1;
		return offset < 0;
	});

	return node.lines.length - firstSourceIndex;
}

/**
 * Fills lines greedily using the print width as a target, starting the first
 * line with a prefix and later lines with a continuation prefix.
 */
export function fillCommentText(
	text: string,
	prefix: string,
	continuation: string,
	options: CommentBlockOptions
): string[] {
	return fillWords(splitWords(text), prefix, continuation, options);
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
	options: CommentBlockOptions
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
	{ getMarkdownBlock, keepCodeSpanLine, syntax }: CommentBlockOptions,
	boundaries?: Set<number>
): BlockNode[] {
	const { marker } = syntax;
	const markerPattern = getMarkerPattern(marker);
	const nodes: BlockNode[] = [];
	const literalLines = getMarkdownBlock
		? undefined
		: findLiteralBlockLines(lines, marker);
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

	for (const [index, line] of lines.entries()) {
		const previousContinuation = keptItemContinuation;
		keptItemContinuation = undefined;
		const rest = line.replace(markerPattern, '');
		const [indentation] = /^[ \t]*/.exec(rest)!;
		const text = rest.slice(indentation.length);
		const linePrefix = marker + indentation;

		// These blocks keep their content as written, including empty lines
		if (isLiteral(index)) {
			nodes.push({ isDirective: false, line, type: 'verbatim' });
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
		const keepLine = syntax.isLineKept(texts, index, lines);
		const itemText = text.slice(listMarker?.[0].length ?? 0);
		const isBlockItem =
			listMarker !== null &&
			(listMarker[0].length - listMarker[1]!.length > 4 ||
				MARKDOWN_LIST_MARKER_PATTERN.test(itemText) ||
				isMarkdownLineKept(itemText));

		// Joining text onto a genuine empty item would give it a body
		if (getMarkdownBlock && listMarker?.[0].length === text.length) {
			nodes.push({ line, type: 'kept' });
			openNode = undefined;
			continue;
		}

		// A kept code span can still start or continue a list item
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

					// Extra padding can begin a Markdown code block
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
			openNode = {
				continuation: `${marker}${itemIndentation}${' '.repeat(listMarker[1]!.length + 1)}`,
				lines: [line],
				prefix: `${marker}${itemIndentation}${listMarker[1]!} `,
				texts: [text.slice(listMarker[0].length)],
				type: 'item',
			};
			nodes.push(openNode);
			continue;
		}

		const isIndented = indentation.length > 1 || indentation === '\t';

		if (syntax.isDirective(text)) {
			nodes.push({ isDirective: true, line, type: 'verbatim' });
			openNode = undefined;
			continue;
		}

		// An ordinary list item can include lazy continuations, while prose
		// that resumes below a kept line uses the item’s continuation indent
		if (openNode?.type === 'item') {
			openNode.lines.push(line);
			openNode.texts.push(text);
			continue;
		}

		const isContinuation =
			(openNode?.continuation ?? previousContinuation) === linePrefix;

		if (isIndented && !isContinuation) {
			boundaries?.add(index);
			nodes.push({ isDirective: false, line, type: 'verbatim' });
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
		// followed by `ignore next`, or `cspell:` followed by `words`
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

		// A marker separated from its paragraph can start a list item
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
 * Surrounds directives with empty comment lines, except next to lines the
 * syntax keeps, then removes repeated empty lines and those at either end of
 * the block.
 */
function separateNodes(nodes: ReadonlyArray<BlockNode>): BlockNode[] {
	const separatedNodes: BlockNode[] = [];

	for (const [index, node] of nodes.entries()) {
		const previousNode = nodes[index - 1];

		if (
			previousNode &&
			isDirective(node) !== isDirective(previousNode) &&
			![node.type, previousNode.type].some(
				(type) => type === 'empty' || type === 'kept'
			)
		) {
			separatedNodes.push(EMPTY_NODE);
		}

		if (node.type !== 'empty' || separatedNodes.at(-1)?.type !== 'empty') {
			separatedNodes.push(node);
		}
	}

	while (separatedNodes[0]?.type === 'empty') {
		separatedNodes.shift();
	}

	while (separatedNodes.at(-1)?.type === 'empty') {
		separatedNodes.pop();
	}

	// Removing every line can leave a stray blank line that a later formatting
	// pass collapses
	return separatedNodes.length > 0 ? separatedNodes : [EMPTY_NODE];
}

/**
 * Checks whether a node is a directive.
 */
function isDirective(node: BlockNode): boolean {
	return node.type === 'verbatim' && node.isDirective;
}

/**
 * Prints a node as comment lines.
 */
function printNode(node: BlockNode, options: CommentBlockOptions): string[] {
	const { marker } = options.syntax;

	switch (node.type) {
		case 'empty':
			return [marker];

		case 'item':
			return fillWords(
				splitWords(node.texts.join(' ')),
				node.prefix,
				node.continuation,
				options
			);

		case 'paragraph': {
			const prefix = node.continuation ?? `${marker} `;

			return fillWords(
				splitWords(node.texts.join(' ')),
				prefix,
				prefix,
				options
			);
		}

		case 'kept':

		case 'verbatim':
			return [node.line];
	}
}

/**
 * Splits text at spaces and tabs outside code spans and inline tags such as
 * `{@link …}`, which stay whole.
 */
function splitWords(text: string, starts?: number[]): string[] {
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
				starts?.push(index - word.length);
				words.push(word);
				word = '';
			}

			continue;
		}

		word += character;
	}

	if (word !== '') {
		starts?.push(text.length - word.length);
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

		// Escapes consume a backtick only when checking for an opener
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

		// Several shortened openers can wait for the same full-length closer
		if (pendingStarts) {
			pendingStarts.push(opening);
		} else {
			starts.set(openingLength, [opening]);
		}
	}

	return ends;
}

/**
 * Fills lines greedily without starting new markup or directives.
 */
function fillWords(
	words: ReadonlyArray<string>,
	prefix: string,
	continuation: string,
	{ indentation, printWidth, syntax, tabWidth }: CommentBlockOptions
): string[] {
	const markerPattern = getMarkerPattern(syntax.marker);
	const fits = (line: string) =>
		getLineWidth(indentation + line, tabWidth) <= printWidth;

	if (words.length === 0) {
		return [prefix.trimEnd()];
	}

	const lines: string[] = [];
	const lastWordIndex = words.findLastIndex((word) => word.trim() !== '');
	let line = prefix + words[0]!;

	for (const [index, word] of words.entries().drop(1)) {
		const extendedLine = `${line} ${word}`;

		// A break can start markup or a directive on the next line. It can also
		// leave a marker like `prettier-ignore` alone on the current line
		if (
			fits(extendedLine) ||
			HARD_BREAK_PATTERN.test(line) ||
			syntax.isBlockKept(line) ||
			syntax.isDirective(
				line.replace(markerPattern, '').replace(/^[ \t]*/, '')
			) ||
			FENCE_PATTERN.test(word) ||
			LIST_MARKER_PATTERN.test(word) ||
			/^(?:>|#{1,6}$)/.test(word) ||
			syntax.isUnsafeLineStart(
				word,
				index === lastWordIndex,
				words.slice(index + 1, index + 3)
			)
		) {
			line = extendedLine;
		} else {
			lines.push(line);
			line = continuation + word;
		}
	}

	lines.push(line);
	return lines;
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
