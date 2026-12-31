import type { ParserOptions } from 'prettier';
import { parsers } from 'prettier/plugins/markdown';

type Point = { column: number; line: number };

type Span = { end: Point; start: Point; type: string };

type MarkdownNode = {
	checked?: unknown;
	children?: MarkdownNode[];
	position: {
		end: Point & { offset: number };
		start: Point & { offset: number };
	};
	type: string;
	value?: string;
};

/**
 * A paragraph or a block to preserve. Lines and columns start at zero.
 */
export type MarkdownBlock = {
	first: number;
	last: number;
	/**
	 * Source before the first block or checkbox in the enclosing list item.
	 * Later paragraphs can use different whitespace for the same indentation.
	 */
	listPrefix: string;
	/**
	 * Lines that end in hard breaks or start code spans with literal spaces or
	 * tabs after a line break.
	 */
	protectedLines: ReadonlySet<number>;
	/**
	 * Inline markup with whitespace to preserve, in source order.
	 */
	spans: ReadonlyArray<Readonly<Span>>;
	/**
	 * Starting column for reflow. In list paragraphs, this skips the list
	 * marker and any checkbox.
	 */
	start: number;
	type: string;
};

const EMPHASIS_TYPES = new Set(['delete', 'emphasis', 'strong']);

const INLINE_TYPES = new Set([
	'html',
	'image',
	'imageReference',
	'inlineCode',
	'inlineMath',
	'liquidNode',
]);

const LITERAL_TYPES = new Set(['code', 'html', 'math', 'table']);

/**
 * Finds Markdown blocks in source order. The caller uses their positions to
 * wrap the original text.
 */
export default function parseMarkdown(
	texts: ReadonlyArray<string>
): MarkdownBlock[] {
	const blocks: MarkdownBlock[] = [];

	const visit = (node: MarkdownNode, listPrefix = ''): void => {
		const { children = [], position, type } = node;

		if (type === 'root' || type === 'list' || type === 'listItem') {
			const prefix =
				type === 'listItem' ? getListPrefix(node, texts) : listPrefix;

			for (const child of children) {
				visit(child, prefix);
			}
			return;
		}

		// A heading’s position can include the link definition above it.
		const { column, line } = toPoint(position.start);
		const first = Math.max((blocks.at(-1)?.last ?? -1) + 1, line);
		const last = toPoint(position.end).line;

		if (first <= last) {
			// A paragraph’s range can include the checkbox before its first
			// inline node. That node can also start on the next line.
			let start = type === 'paragraph' ? 0 : column;

			if (listPrefix && type === 'paragraph') {
				const word = toPoint(children[0]!.position.start);
				start =
					word.line === first ? word.column : texts[first]!.length;
			}

			blocks.push({
				...readInline(node),
				first,
				last,
				listPrefix,
				start,
				type,
			});
		}
	};

	visit(parse(texts.join('\n')));
	return blocks;
}

/**
 * Checks whether every top-level block is a paragraph. Hard breaks and link
 * titles can prevent wrapping without changing the block type.
 */
export function hasOnlyParagraphs(texts: ReadonlyArray<string>): boolean {
	return parse(texts.join('\n')).children!.every(
		({ type }) => type === 'paragraph'
	);
}

/**
 * Returns paragraph text where a tag can start, including emphasized text.
 * Preserves source columns while skipping links and other inline markup. Marks
 * lines in headings, HTML blocks, and tables that can hide block tags.
 */
export function getParagraphText(texts: ReadonlyArray<string>): {
	ambiguous: ReadonlySet<number>;
	lines: string[];
} {
	const ambiguous = new Set<number>();
	const lines = texts.map(() => '');

	const visit = (
		{ children = [], position, type }: MarkdownNode,
		inParagraph = false,
		quoteStart?: number
	): void => {
		if (type === 'heading' || type === 'html' || type === 'table') {
			const first = toPoint(position.start).line;
			const last = toPoint(position.end).line;

			for (let line = first; line <= last; line += 1) {
				ambiguous.add(line);
			}

			return;
		}

		const prose = inParagraph || type === 'paragraph';
		const quote =
			type === 'blockquote' ? toPoint(position.start).line : quoteStart;

		for (const child of children) {
			if (!prose || EMPHASIS_TYPES.has(child.type)) {
				visit(child, prose, quote);
			} else if (child.type === 'text') {
				const start = toPoint(child.position.start);
				const end = toPoint(child.position.end);

				for (let { line } = start; line <= end.line; line += 1) {
					// The first quote marker can follow a list marker. Later
					// lines without a quote marker can start a real tag.
					if (
						quote !== undefined &&
						(line === quote ||
							texts[line]!.trimStart().startsWith('>'))
					) {
						continue;
					}

					const from = line === start.line ? start.column : 0;
					const to = line === end.line ? end.column : undefined;
					lines[line] =
						lines[line]!.padEnd(from, '.') +
						texts[line]!.slice(from, to);
				}
			}
		}
	};

	visit(parse(texts.join('\n')));
	return { ambiguous, lines };
}

/**
 * Checks whether masking leaves each code span intact and accounts for every
 * backtick before the end of the range.
 */
export function preservesCodeSpans(
	text: string,
	masked: string,
	end: number
): boolean {
	let next = text.indexOf('`');

	const visit = ({ children, position, type }: MarkdownNode): boolean => {
		if (type === 'code' || type === 'inlineCode') {
			// The parser sees an empty line before the fragment.
			const start = position.start.offset - 1;
			const stop = position.end.offset - 1;

			if (text.slice(start, stop) !== masked.slice(start, stop)) {
				return false;
			}

			if (start === next) {
				next = text.indexOf('`', stop);
			}
		}

		return children?.every(visit) ?? true;
	};

	return visit(parse(masked)) && (next === -1 || next >= end);
}

/**
 * Checks whether a range starts outside code and, if it spans lines, stays in
 * one paragraph.
 */
export function isInlineText(
	text: string,
	start: number,
	end: number
): boolean {
	// The parser sees an empty line before the fragment.
	const offset = start + 1;
	let node: MarkdownNode | undefined = parse(text);
	let paragraph = false;

	while (node) {
		if (node.type === 'code' || node.type === 'inlineCode') {
			return false;
		}

		if (node.type === 'paragraph') {
			paragraph = node.position.end.offset >= end + 1;
		}

		node = node.children?.find(
			({ position }) =>
				position.start.offset <= offset && offset < position.end.offset
		);
	}

	return paragraph || !text.slice(start, end).includes('\n');
}

function parse(source: string): MarkdownNode {
	// A comment is a Markdown fragment. A blank first line preserves a leading
	// `U+FEFF` and keeps `---` from opening front matter.
	const text = `\n${source}`;
	return parsers.markdown.parse(text, {
		originalText: text,
	} as ParserOptions) as MarkdownNode;
}

/**
 * Checks for blocks where a directive or documentation tag is literal text.
 */
export function isLiteralBlock({ type }: MarkdownBlock): boolean {
	return LITERAL_TYPES.has(type);
}

/**
 * Returns the list marker and its surrounding whitespace.
 */
function getListPrefix(
	{ checked, children: [child] = [], position }: MarkdownNode,
	texts: ReadonlyArray<string>
): string {
	if (!child) {
		return '';
	}

	const { column, line } = toPoint(child.position.start);
	const text = texts[line]!;
	const end =
		typeof checked === 'boolean'
			? text.indexOf('[', toPoint(position.start).column)
			: column;

	return text.slice(0, end);
}

/**
 * Finds inline markup and lines that must stay intact within a paragraph.
 */
function readInline(
	block: MarkdownNode
): Pick<MarkdownBlock, 'protectedLines' | 'spans'> {
	const protectedLines = new Set<number>();
	const spans: Span[] = [];

	const visit = ({ children, position, type, value }: MarkdownNode) => {
		// In nested lists even partial indentation can be literal. The parser
		// has already removed the spaces that belong to the list markers.
		if (
			type === 'break' ||
			(type === 'inlineCode' && /\n[ \t]/.test(value!))
		) {
			protectedLines.add(toPoint(position.start).line);
		}

		if (INLINE_TYPES.has(type)) {
			spans.push({
				end: toPoint(position.end),
				start: toPoint(position.start),
				type,
			});
			return;
		}

		for (const child of children ?? []) {
			visit(child);
		}

		// Wrap the label as prose. Keep the destination, title, or reference
		// after the label together, even when it contains spaces.
		if (type === 'link' || type === 'linkReference') {
			spans.push({
				end: toPoint(position.end),
				start: toPoint(
					children!.at(-1)?.position.end ?? position.start
				),
				type,
			});
		}
	};

	if (block.type === 'paragraph') {
		visit(block);
	}
	return { protectedLines, spans };
}

/**
 * Converts a parser position to zero-based offsets in the original fragment,
 * accounting for the empty first line.
 */
function toPoint({ column, line }: Point): Point {
	return { column: column - 1, line: line - 2 };
}
