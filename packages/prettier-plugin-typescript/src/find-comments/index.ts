import type { Options, ParserOptions, Printer } from 'prettier';
import type { ParserName, TextRange } from '../types/index.d.ts';
import { GITLEAKS_ALLOW_MARKER } from '@standard-config/utilities/constants';
import { AsyncLocalStorage } from 'node:async_hooks';
import { format, formatWithCursor, getSupportInfo } from 'prettier';
import { COVERAGE_RANGE_PATTERN } from '../constants/index.ts';
import { hasSameLineLintDirective } from '../create-comment-syntax/index.ts';

export type FoundComment = {
	/**
	 * The end offset points just past the comment.
	 */
	end: number;
	/**
	 * The indentation contains the spaces and tabs that begin the printed line.
	 */
	indentation: string;
	/**
	 * This flag is set when code precedes the comment on its printed line.
	 */
	isTrailing: boolean;
	/**
	 * The start offset points to the first character of the comment.
	 */
	start: number;
};

export type FoundComments = {
	blockCommentRanges: TextRange[];
	comments: FoundComment[];
	/**
	 * Linters look for fall-through comments at these offsets. They check the
	 * start of each later clause and the closing brace when the preceding
	 * clause consists of a single block.
	 */
	fallThroughOffsets: Set<number>;
	/**
	 * This flag is set when Prettier moves a `//` comment off a line of code or
	 * changes its position relative to an opening brace.
	 */
	hasRelocatedLineComment: boolean;
	/**
	 * This flag is set when the code before a trailing `//` comment changes
	 * during printing, ignoring whitespace.
	 */
	hasRewrittenLines: boolean;
	/**
	 * These ranges cover JSX elements and fragments.
	 */
	jsxElementRanges: TextRange[];
	/**
	 * These ranges cover JSX text, where Prettier can join or split lines.
	 */
	jsxTextRanges: TextRange[];
	/**
	 * For single-line comments at the end of a printed line, this map records
	 * the line prefix and suppression status by source offset.
	 */
	lineEndComments: Map<number, LineEndComment>;
	/**
	 * Insertions inside these strings, template text, or block comments would
	 * become part of the text.
	 */
	textRanges: TextRange[];
};

type LineEndComment = {
	hasSameLineSuppression: boolean;
	prefix: string;
};

type SwitchStatement = {
	cases: Array<{ consequent: Array<{ type: string }> }>;
};

// Prettier handles pragmas, the cursor, and ranges outside the parser.
const EXCLUDED_OPTIONS = new Set([
	'checkIgnorePragma',
	'cursorOffset',
	'insertPragma',
	'parser',
	'plugins',
	'rangeEnd',
	'rangeStart',
	'requirePragma',
]);

// Prettier counts control characters as zero columns wide, so marks made of
// them leave the layout unchanged.
/* oxlint-disable-next-line no-control-regex */
const MARK_PATTERN = /\u0001([\u0010-\u0019]+)\u0002/g;

const findingComments = new AsyncLocalStorage<true>();

/**
 * Finds full-line comments and trailing `//` comments that Prettier prints,
 * along with the source ranges needed to move them safely. Skips comments that
 * Prettier leaves as written.
 */
export default async function findComments(
	text: string,
	name: ParserName,
	options: ParserOptions
): Promise<FoundComments> {
	const printer = options.printer as Printer;
	const markedComments: Array<Pick<FoundComment, 'end' | 'start'>> = [];
	let blockCommentRanges: TextRange[] = [];
	let fallThroughOffsets = new Set<number>();
	let jsxElementRanges: TextRange[] = [];
	let jsxTextRanges: TextRange[] = [];
	let textRanges: TextRange[] = [];

	// Code that holds a mark character can’t be marked reliably.
	if (text.includes('\u0001')) {
		return {
			blockCommentRanges,
			comments: [],
			fallThroughOffsets,
			hasRelocatedLineComment: false,
			hasRewrittenLines: false,
			jsxElementRanges,
			jsxTextRanges,
			lineEndComments: new Map(),
			textRanges,
		};
	}

	// Mark comments as Prettier prints them so it parses the original code.
	const markingPrinter: Printer = {
		...printer,
		preprocess(ast: unknown, printOptions) {
			if (printOptions.originalText === text) {
				({
					blockCommentRanges,
					fallThroughOffsets,
					jsxElementRanges,
					jsxTextRanges,
					textRanges,
				} = collectNodes(ast, printOptions));
			}

			return printer.preprocess
				? (printer.preprocess(ast, printOptions) as unknown)
				: ast;
		},
		printComment(path, printOptions) {
			const printed = printer.printComment!(path, printOptions);
			const start = printOptions.locStart(path.node);
			const end = printOptions.locEnd(path.node);

			// Code embedded in the code, such as in an HTML template, has
			// offsets of its own.
			if (
				printOptions.originalText !== text ||
				!/^\/[*/]/.test(text.slice(start, end))
			) {
				return printed;
			}

			markedComments.push({ end, start });
			return [createMark(markedComments.length - 1), printed];
		},
	};

	let markedCode: string;

	try {
		markedCode = await findingComments.run(true, async () =>
			format(text, {
				...(await getFormatOptions(options)),
				// Prettier applies line endings when it prints, so the code it
				// parses always uses `\n`.
				endOfLine: 'lf',
				parser: name,
				plugins: [
					...options.plugins,
					{
						printers: {
							[options.astFormat as string]: markingPrinter,
						},
					},
				],
			})
		);
	} catch {
		// Prettier reports errors in the code when it parses the code itself.
		return {
			blockCommentRanges,
			comments: [],
			fallThroughOffsets,
			hasRelocatedLineComment: false,
			hasRewrittenLines: false,
			jsxElementRanges,
			jsxTextRanges,
			lineEndComments: new Map(),
			textRanges,
		};
	}

	const comments = new Map<number, FoundComment>();
	const lineEndComments = new Map<number, LineEndComment>();
	let hasRelocatedLineComment = false;
	let hasRewrittenLines = false;
	let lastLintDirectiveEnd = -1;

	for (const match of markedCode.matchAll(MARK_PATTERN)) {
		const index = match[1]!
			.split('')
			.map((digit) => digit.codePointAt(0)! - 0x10)
			.join('');
		const comment = markedComments[Number(index)]!;
		const lineStart = markedCode.lastIndexOf('\n', match.index - 1) + 1;

		// A line can hold several comments, each with its own mark.
		const linePrefix = markedCode
			.slice(lineStart, match.index)
			.replaceAll(MARK_PATTERN, '');
		const [indentation] = /^[ \t]*/.exec(linePrefix)!;
		const isTrailing = linePrefix.trim() !== '';
		// Prettier prints `//` comments without trailing whitespace.
		const commentText = text.slice(comment.start, comment.end).trimEnd();
		const printedEnd = match.index + match[0].length + commentText.length;

		if (hasSameLineLintDirective(commentText)) {
			lastLintDirectiveEnd = printedEnd;
		}

		if (
			!commentText.includes('\n') &&
			/^[ \t]*(?:\n|$)/.test(markedCode.slice(printedEnd))
		) {
			// A line break can separate code from its Gitleaks marker or move
			// it into or out of a coverage range.
			lineEndComments.set(comment.start, {
				hasSameLineSuppression:
					lastLintDirectiveEnd >= lineStart ||
					linePrefix.includes(GITLEAKS_ALLOW_MARKER) ||
					commentText.includes(GITLEAKS_ALLOW_MARKER) ||
					COVERAGE_RANGE_PATTERN.test(linePrefix) ||
					COVERAGE_RANGE_PATTERN.test(commentText),
				prefix: linePrefix.trim(),
			});
		}

		const sourcePrefix = text.slice(
			text.lastIndexOf('\n', comment.start - 1) + 1,
			comment.start
		);

		if (commentText.startsWith('//')) {
			if (isTrailing) {
				hasRewrittenLines ||=
					sourcePrefix.replaceAll(/\s/g, '') !==
					linePrefix.replaceAll(/\s/g, '');

				// Prettier can print the brace before the comment on one pass
				// and move the comment into the body on the next.
				hasRelocatedLineComment ||=
					linePrefix.trimEnd().endsWith('{') &&
					!sourcePrefix.trimEnd().endsWith('{');
			} else {
				// On its own line, a comment can reflow with a new group.
				hasRelocatedLineComment ||=
					sourcePrefix.trim() !== '' ||
					followsOpeningBrace(text, comment.start) !==
						followsOpeningBrace(markedCode, match.index);
			}
		}

		// A block comment can share a line with code on either side, so leave
		// it as written unless it occupies its own lines.
		if (
			text.startsWith('//', comment.start) ||
			(!isTrailing && isOnOwnLine(text, comment.start, comment.end))
		) {
			comments.set(comment.start, {
				...comment,
				indentation,
				isTrailing,
			});
		}
	}

	return {
		blockCommentRanges,
		comments: [...comments.values()].toSorted((a, b) => a.start - b.start),
		fallThroughOffsets,
		hasRelocatedLineComment,
		hasRewrittenLines,
		jsxElementRanges,
		jsxTextRanges,
		lineEndComments,
		textRanges,
	};
}

/**
 * Checks whether only whitespace separates the comment from an opening brace.
 */
function followsOpeningBrace(text: string, offset: number): boolean {
	let index = offset;

	while (index > 0 && /\s/.test(text[index - 1]!)) {
		index -= 1;
	}

	return text[index - 1] === '{';
}

/**
 * Formats code with Prettier and its plugins, with this plugin’s changes
 * disabled. Returns the formatted text and its cursor offset.
 */
export async function formatCode(
	text: string,
	name: ParserName,
	options: ParserOptions
): Promise<{ cursorOffset: number; text: string }> {
	const { cursorOffset, formatted } = await findingComments.run(
		true,
		async () =>
			formatWithCursor(text, {
				...(await getFormatOptions(options)),
				cursorOffset: options.cursorOffset as number,
				endOfLine: 'lf',
				parser: name,
				plugins: options.plugins,
			})
	);

	return { cursorOffset, text: formatted };
}

/**
 * Returns whether this plugin is formatting code to find its comments.
 */
export function isFindingComments(): boolean {
	return findingComments.getStore() === true;
}

/**
 * Returns a mark for the comment at an index, made of control characters.
 */
function createMark(index: number): string {
	const digits = String(index)
		.split('')
		.map((digit) => String.fromCodePoint(0x10 + Number(digit)));

	return `\u0001${digits.join('')}\u0002`;
}

/**
 * Collects clause starts and closing braces used to check fall-through comment
 * placement, and the ranges of JSX elements, JSX text, strings, template text,
 * and block comments.
 */
function collectNodes(
	ast: unknown,
	options: ParserOptions
): Omit<
	FoundComments,
	| 'comments'
	| 'hasRelocatedLineComment'
	| 'hasRewrittenLines'
	| 'lineEndComments'
> {
	const blockCommentRanges: TextRange[] = [];
	const fallThroughOffsets = new Set<number>();
	const jsxElementRanges: TextRange[] = [];
	const jsxTextRanges: TextRange[] = [];
	const textRanges: TextRange[] = [];
	const visited = new Set<unknown>();
	const nodes = [ast];

	while (nodes.length > 0) {
		const node = nodes.pop();

		if (typeof node !== 'object' || node === null || visited.has(node)) {
			continue;
		}

		visited.add(node);

		const { type, value } = node as { type?: unknown; value?: unknown };
		const isBlockComment = type === 'Block' || type === 'CommentBlock';

		if (type === 'SwitchStatement') {
			addFallThroughOffsets(
				node as SwitchStatement,
				fallThroughOffsets,
				options
			);
		}

		// Parsers can require their location functions to receive nodes, so the
		// walk measures only the nodes it records.
		if (type === 'JSXElement' || type === 'JSXFragment') {
			jsxElementRanges.push({
				end: options.locEnd(node),
				start: options.locStart(node),
			});
		} else if (type === 'JSXText') {
			jsxTextRanges.push({
				end: options.locEnd(node),
				start: options.locStart(node),
			});
		} else if (
			isBlockComment ||
			type === 'TemplateElement' ||
			(typeof value === 'string' && String(type).endsWith('Literal'))
		) {
			const range = {
				end: options.locEnd(node),
				start: options.locStart(node),
			};
			textRanges.push(range);

			if (isBlockComment) {
				blockCommentRanges.push(range);
			}
		}

		// Prettier links comments to the nodes around them, so the walk skips
		// nodes it has seen. Pushing values one at a time keeps a large array
		// from overflowing the call stack.
		for (const value of Object.values(node as Record<string, unknown>)) {
			nodes.push(value);
		}
	}

	return {
		blockCommentRanges,
		fallThroughOffsets,
		jsxElementRanges,
		jsxTextRanges,
		textRanges,
	};
}

/**
 * Adds offsets before later clauses and at the end of a block that forms the
 * whole body of a clause with a successor.
 */
function addFallThroughOffsets(
	{ cases }: SwitchStatement,
	offsets: Set<number>,
	options: ParserOptions
): void {
	for (const [index, clause] of cases.entries().drop(1)) {
		offsets.add(options.locStart(clause));
		const { consequent } = cases[index - 1]!;

		if (
			consequent.length === 1 &&
			consequent[0]!.type === 'BlockStatement'
		) {
			offsets.add(options.locEnd(consequent[0]) - 1);
		}
	}
}

/**
 * Returns whether nothing but whitespace surrounds a comment on its lines.
 */
function isOnOwnLine(text: string, start: number, end: number): boolean {
	const lineStart = text.lastIndexOf('\n', start - 1) + 1;
	const lineEnd = text.indexOf('\n', end);

	return (
		/^[ \t]*$/.test(text.slice(lineStart, start)) &&
		/^[ \t]*$/.test(text.slice(end, lineEnd === -1 ? undefined : lineEnd))
	);
}

/**
 * Returns the formatting options that Prettier and its plugins support, leaving
 * out those that Prettier handles outside the parser.
 */
async function getFormatOptions(options: ParserOptions): Promise<Options> {
	const { options: supportedOptions } = await getSupportInfo({
		plugins: options.plugins,
	});
	const supportedNames = new Set(supportedOptions.map(({ name }) => name));

	return Object.fromEntries(
		Object.entries(options).filter(
			([name]) => supportedNames.has(name) && !EXCLUDED_OPTIONS.has(name)
		)
	);
}
