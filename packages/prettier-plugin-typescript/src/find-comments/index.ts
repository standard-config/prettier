import type { Options, ParserOptions, Printer } from 'prettier';
import type { CommentContext } from '../inspect-comments/index.ts';
import type { ParserName, TextRange } from '../types/index.ts';
import {
	hasCSpellLineSuppression,
	hasCSpellNextLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import { AsyncLocalStorage } from 'node:async_hooks';
import { format, getSupportInfo } from 'prettier';
import { BLOCK_DIRECTIVE_PATTERN } from '../constants/index.ts';
import {
	canTargetSameLine,
	hasSameLineLintDirective,
	hasTypeScriptSuppression,
	isNextLineDirective,
	trimDirectiveWhitespace,
} from '../create-comment-syntax/index.ts';
import { isFlowFile } from '../create-oxc-parser/index.ts';
import inspectComments, { lineEnd } from '../inspect-comments/index.ts';
import { skipWhitespaceForward } from '../skip-whitespace/index.ts';

export type FoundComment = TextRange & { isTrailing: boolean };

export type FoundComments = Pick<
	CommentContext,
	'hosts' | 'protectedStarts'
> & {
	comments: FoundComment[];
	directiveTargets: string[];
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

// Position marks distinguish comments from slashes inside strings when
// comparing the code covered by a directive.
const MARKED_COMMENT_PATTERN = new RegExp(
	String.raw`${MARK_PATTERN.source}(?://[^\n]*|/\*.*?(?:\*/|$))`,
	'g'
);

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
	const found: FoundComments = {
		comments: [],
		directiveTargets: [],
		hosts: new Map(),
		protectedStarts: new Set(),
	};

	if (text.includes('\u0001')) {
		return found;
	}

	// Mark comments as Prettier prints them so it parses the original code.
	const markingPrinter: Printer = {
		...printer,
		preprocess(ast: unknown, printOptions) {
			if (printOptions.originalText === text) {
				const { hosts, protectedStarts } = inspectComments(
					ast,
					printOptions
				);
				Object.assign(found, {
					hosts,
					protectedStarts,
				});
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
		return found;
	}

	// Dropping a leading semicolon can expose a Flow pragma on the next pass.
	if ((name === 'babel' || name === 'oxc') && text.includes('@')) {
		const printed = markedCode.replaceAll(MARK_PATTERN, '');
		const { filepath } = options;

		if (isFlowFile(text, filepath) !== isFlowFile(printed, filepath)) {
			return found;
		}
	}

	// A single position mark can cover several touching block comments.
	const blockEnd = /\*\/(?!\/\*)/g;
	const comments = new Map<number, FoundComment>();
	const { directiveTargets } = found;
	const suppressedStarts = new Set<number>();
	const suppressedLines = new Set<number>();
	let followsMovedComment = false;
	let followsBlock = false;
	const directives: TextRange[] = [];
	let previous: TextRange | undefined;
	let previousStart = -1;
	let previousEnd = 0;
	let trailingStart: number | undefined;

	for (const match of markedCode.matchAll(MARK_PATTERN)) {
		const index = match[1]!
			.split('')
			.map((digit) => digit.codePointAt(0)! - 0x10)
			.join('');
		const comment = markedComments[Number(index)]!;

		// Reordered comments are unsafe to edit. A line comment can even print
		// inside a block, where converting it would close the block.
		if (match.index < previousEnd || comment.start <= previousStart) {
			return found;
		}

		const above = previous;
		previous = comment;
		previousStart = comment.start;
		const lineStart = markedCode.lastIndexOf('\n', match.index - 1) + 1;

		// A line can hold several comments, each with its own mark.
		const linePrefix = markedCode
			.slice(lineStart, match.index)
			.replaceAll(MARK_PATTERN, '');
		const isTrailing = linePrefix.trim() !== '';
		// Prettier prints `//` comments without trailing whitespace.
		const commentText = text.slice(comment.start, comment.end).trimEnd();
		// Prettier can also reindent or trim lines inside a block comment.
		const printedStart = match.index + match[0].length;
		blockEnd.lastIndex = printedStart + 2;
		const printedEnd = commentText.startsWith('/*')
			? blockEnd.exec(markedCode)!.index + 2
			: printedStart + commentText.length;

		previousEnd = printedEnd;

		// A conversion can leave a directive in place but split the line it
		// covers. Compare printed code without our position marks.
		const sameLine =
			hasSameLineLintDirective(commentText) ||
			hasCSpellLineSuppression(commentText);

		if (sameLine) {
			// A comma or a block comment can separate the end of the suppressed
			// code from the directive.
			suppressedLines.add(lineEnd(text, comment.start));
			const prefix = markedCode.slice(lineStart, match.index);
			const suffix = markedCode.slice(printedEnd).split('\n', 1)[0]!;
			directiveTargets.push(
				`${prefix.replaceAll(MARKED_COMMENT_PATTERN, '').trim()}\n${suffix.replaceAll(MARKED_COMMENT_PATTERN, '').trim()}`
			);
		}

		// TypeScript also skips intervening line comments.
		if (
			suppressedStarts.has(comment.start) &&
			commentText.startsWith('//')
		) {
			suppressedStarts.add(skipWhitespaceForward(text, comment.end));
		}

		const isTypeScript = hasTypeScriptSuppression(commentText);

		if (
			isTypeScript ||
			hasCSpellNextLineSuppression(commentText) ||
			isNextLineDirective(commentText)
		) {
			suppressedStarts.add(skipWhitespaceForward(text, comment.end));
			// Prettier terminates every printed script with a line break.
			let start = markedCode.indexOf('\n', printedEnd) + 1;

			if (canTargetSameLine(commentText)) {
				const suffix = markedCode
					.slice(printedEnd, start - 1)
					.replaceAll(MARKED_COMMENT_PATTERN, '');

				if (/[^\s,;]/.test(suffix)) {
					start = printedEnd;
				}
			} else if (isTypeScript) {
				// TypeScript skips blank and `//` lines, including comments
				// that Prettier moved across tokens while printing.
				while (start < markedCode.length) {
					const end = markedCode.indexOf('\n', start);
					const line = markedCode
						.slice(start, end)
						.replaceAll(MARK_PATTERN, '')
						.trim();

					if (line && !line.startsWith('//')) {
						break;
					}

					start = end + 1;
				}
			}

			const next = markedCode.slice(start).split('\n', 1)[0]!;
			directiveTargets.push(
				next.replaceAll(MARKED_COMMENT_PATTERN, '').trim()
			);
		}

		if (above) {
			const gap = text.slice(above.end, comment.start);
			const adjacent = gap.trim() === '';

			// Prettier can move a suppression across intervening comments and a
			// detached semicolon onto the previous statement.
			if (!adjacent && !/^[\s;(]+$/.test(gap)) {
				trailingStart = undefined;
			} else if (
				text.startsWith('//', above.start) &&
				!isOnOwnLine(text, above.start, above.end)
			) {
				trailingStart = above.start;
			}

			if (
				sameLine &&
				trailingStart !== undefined &&
				(!options.semi || !adjacent)
			) {
				found.protectedStarts.add(trailingStart);
			}

			// If Prettier moves a comment onto code, converting a later comment
			// in the group can change what a suppression covers.
			followsMovedComment &&= adjacent;

			if (followsMovedComment) {
				found.protectedStarts.add(comment.start);
			}

			followsBlock =
				(followsBlock || text.startsWith('/*', above.start)) &&
				adjacent &&
				commentText.startsWith('//');

			if (
				followsBlock &&
				BLOCK_DIRECTIVE_PATTERN.test(
					trimDirectiveWhitespace(
						commentText.replace(/^\/\/[ \t]*/, '')
					)
				) &&
				isOnOwnLine(text, comment.start, comment.end)
			) {
				directives.push(comment);
			}
		}

		if (isTrailing && isOnOwnLine(text, comment.start, comment.end)) {
			followsMovedComment = true;
		}

		// A block comment can share a line with code on either side, so leave
		// it as written unless it occupies its own lines.
		if (
			text.startsWith('//', comment.start) ||
			(!isTrailing &&
				isOnOwnLine(text, comment.start, comment.end) &&
				/^[ \t]*(?:\n|$)/.test(markedCode.slice(printedEnd)))
		) {
			comments.set(comment.start, {
				...comment,
				isTrailing,
			});
		}
	}

	found.comments = [...comments.values()].toSorted(
		(a, b) => a.start - b.start
	);

	// A block can move across one token per pass. Converting a line comment
	// beside it can then join or split a suppressed line.
	if (
		directives.length > 0 &&
		(suppressedStarts.size > 0 || suppressedLines.size > 0)
	) {
		for (const [end, start] of found.hosts) {
			if (
				suppressedStarts.has(start) ||
				suppressedLines.has(lineEnd(text, end))
			) {
				for (const directive of directives) {
					if (directive.start > start && directive.end < end) {
						found.protectedStarts.add(directive.start);
					}
				}
			}
		}
	}

	return found;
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
 * Returns whether nothing but whitespace surrounds a comment on its lines.
 */
export function isOnOwnLine(text: string, start: number, end: number): boolean {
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
